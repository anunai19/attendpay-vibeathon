import express from 'express';
import { db } from '../db.js';
import { requireAuth } from '../auth.js';
import { buildMonthlyPayrollPreview, DEMO_DISCLAIMER } from '../payroll.js';

const router = express.Router();

router.get('/summary', requireAuth, (req, res) => {
  const today = new Date().toISOString().slice(0, 10);
  const periodMonth = (req.query.month || today.slice(0, 7)).toString();

  const headcount = db.prepare("SELECT COUNT(*) AS cnt FROM employees WHERE status != 'inactive'").get().cnt;
  const activeCount = db.prepare("SELECT COUNT(*) AS cnt FROM employees WHERE status = 'active'").get().cnt;
  const onLeaveStatusCount = db.prepare("SELECT COUNT(*) AS cnt FROM employees WHERE status = 'on_leave'").get().cnt;

  const todayRows = db
    .prepare(
      `SELECT status, COUNT(*) AS cnt
       FROM attendance
       WHERE work_date = ?
       GROUP BY status`
    )
    .all(today);
  const todayMap = Object.fromEntries(todayRows.map((r) => [r.status, r.cnt]));
  const presentToday = (todayMap.present || 0) + (todayMap.late || 0);

  const pendingLeaves = db.prepare("SELECT COUNT(*) AS cnt FROM leave_requests WHERE status = 'pending'").get().cnt;

  // Attendance trend across last 7 recorded dates
  const trend = db
    .prepare(
      `SELECT work_date,
              SUM(CASE WHEN status IN ('present','late') THEN 1 ELSE 0 END) AS present,
              SUM(CASE WHEN status = 'on_leave' THEN 1 ELSE 0 END) AS on_leave,
              SUM(CASE WHEN status IN ('absent','half_day') THEN 1 ELSE 0 END) AS absent
       FROM attendance
       GROUP BY work_date
       ORDER BY work_date DESC
       LIMIT 7`
    )
    .all()
    .reverse();

  // Headcount by department
  const departments = db
    .prepare(
      `SELECT d.name AS name, COUNT(e.id) AS count
       FROM departments d
       LEFT JOIN employees e ON e.department_id = d.id AND e.status != 'inactive'
       GROUP BY d.id
       ORDER BY count DESC`
    )
    .all();

  // Leave status distribution
  const leaveBreakdown = db
    .prepare(
      `SELECT status AS name, COUNT(*) AS value
       FROM leave_requests
       GROUP BY status`
    )
    .all();

  // Payroll estimate (employees only see their own estimate)
  let payrollEstimate = 0;
  let payrollLabel = 'Monthly Estimate (DEMO)';
  if (['hr', 'payroll', 'manager'].includes(req.user.role)) {
    const preview = buildMonthlyPayrollPreview(periodMonth);
    payrollEstimate = preview.totals.total_net;
  } else if (req.user.employee_id) {
    const preview = buildMonthlyPayrollPreview(periodMonth);
    const mine = preview.items.find((i) => i.employee_id === req.user.employee_id);
    payrollEstimate = mine ? mine.net_pay : 0;
    payrollLabel = 'My Net Estimate (DEMO)';
  }

  // Pending leave list snippet for quick action
  const pendingList = ['hr', 'manager'].includes(req.user.role)
    ? db
        .prepare(
          `SELECT lr.id, lr.start_date, lr.end_date, lr.total_days, lr.reason,
                  e.full_name, e.employee_code, lt.name AS leave_type
           FROM leave_requests lr
           JOIN employees e ON e.id = lr.employee_id
           JOIN leave_types lt ON lt.id = lr.leave_type_id
           WHERE lr.status = 'pending'
           ORDER BY lr.created_at ASC
           LIMIT 5`
        )
        .all()
    : [];

  res.json({
    today,
    period_month: periodMonth,
    disclaimer: DEMO_DISCLAIMER,
    kpis: {
      headcount,
      active_employees: activeCount,
      on_leave_employees: onLeaveStatusCount,
      present_today: presentToday,
      late_today: todayMap.late || 0,
      pending_leaves: pendingLeaves,
      payroll_estimate: payrollEstimate,
      payroll_label: payrollLabel,
    },
    charts: {
      attendance_trend: trend,
      departments,
      leave_breakdown: leaveBreakdown,
    },
    pending_list: pendingList,
  });
});

export default router;
