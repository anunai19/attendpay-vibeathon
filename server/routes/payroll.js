import express from 'express';
import { db } from '../db.js';
import { requireAuth, requireRoles } from '../auth.js';
import { buildMonthlyPayrollPreview, DEMO_DISCLAIMER } from '../payroll.js';

const router = express.Router();

router.get('/preview', requireAuth, (req, res) => {
  const periodMonth = (req.query.month || new Date().toISOString().slice(0, 7)).toString();
  try {
    const preview = buildMonthlyPayrollPreview(periodMonth);
    if (req.user.role === 'employee') {
      const ownItems = preview.items.filter((i) => i.employee_id === req.user.employee_id);
      const mine = ownItems[0];
      return res.json({
        period_month: periodMonth,
        disclaimer: DEMO_DISCLAIMER,
        totals: {
          total_employees: ownItems.length,
          total_gross: mine ? mine.gross_pay : 0,
          total_deductions: mine ? mine.deductions : 0,
          total_lop: mine ? mine.attendance_lop_deduction : 0,
          total_net: mine ? mine.net_pay : 0,
        },
        items: ownItems,
      });
    }
    return res.json(preview);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

// Save a demo payroll snapshot & generate payslip records in DB
router.post('/runs', requireAuth, requireRoles('hr', 'payroll'), (req, res) => {
  const periodMonth = (req.body?.period_month || new Date().toISOString().slice(0, 7)).toString();
  try {
    const preview = buildMonthlyPayrollPreview(periodMonth);

    const runId = db.transaction(() => {
      db.prepare(
        `INSERT INTO payroll_runs
          (period_month, status, total_employees, total_gross, total_deductions, total_net, disclaimer, created_by)
         VALUES (?, 'finalized_demo', ?, ?, ?, ?, ?, ?)
         ON CONFLICT(period_month) DO UPDATE SET
           total_employees = excluded.total_employees,
           total_gross = excluded.total_gross,
           total_deductions = excluded.total_deductions,
           total_net = excluded.total_net,
           created_by = excluded.created_by,
           created_at = datetime('now')`
      ).run(
        periodMonth,
        preview.totals.total_employees,
        preview.totals.total_gross,
        preview.totals.total_deductions,
        preview.totals.total_net,
        DEMO_DISCLAIMER,
        req.user.id
      );

      const run = db.prepare('SELECT id FROM payroll_runs WHERE period_month = ?').get(periodMonth);
      db.prepare('DELETE FROM payslips WHERE payroll_run_id = ?').run(run.id);

      const insertSlip = db.prepare(`
        INSERT INTO payslips
          (payroll_run_id, employee_id, period_month, working_days, present_days, paid_leave_days, unpaid_leave_days,
           absent_days, basic_pay, allowances, gross_pay, deductions, attendance_lop_deduction, net_pay, is_demo)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
      `);
      for (const item of preview.items) {
        insertSlip.run(
          run.id,
          item.employee_id,
          periodMonth,
          item.working_days,
          item.present_days,
          item.paid_leave_days,
          item.unpaid_leave_days,
          item.absent_days,
          item.basic_pay,
          item.allowances,
          item.gross_pay,
          item.deductions,
          item.attendance_lop_deduction,
          item.net_pay
        );
      }
      return run.id;
    })();

    return res.status(201).json({ run_id: runId, ...preview });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

// Download monthly payroll preview as CSV
router.get('/export-csv', requireAuth, requireRoles('hr', 'payroll', 'manager'), (req, res) => {
  const periodMonth = (req.query.month || new Date().toISOString().slice(0, 7)).toString();
  try {
    const preview = buildMonthlyPayrollPreview(periodMonth);
    const headers = [
      'Employee Code',
      'Name',
      'Department',
      'Designation',
      'Working Days',
      'Present Days',
      'Paid Leave',
      'Unpaid Leave (LOP)',
      'Absent Days',
      'Basic Pay',
      'Allowances',
      'Gross Pay',
      'Fixed Deductions',
      'Attendance LOP Deduction',
      'Total Deductions',
      'Net Pay (DEMO)',
    ];
    const escape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = preview.items.map((i) =>
      [
        i.employee_code,
        i.full_name,
        i.department_name,
        i.designation,
        i.working_days,
        i.present_days,
        i.paid_leave_days,
        i.unpaid_leave_days,
        i.absent_days,
        i.basic_pay,
        i.allowances,
        i.gross_pay,
        i.fixed_deductions,
        i.attendance_lop_deduction,
        i.deductions,
        i.net_pay,
      ]
        .map(escape)
        .join(',')
    );
    const csv = [`# ${DEMO_DISCLAIMER}`, headers.join(','), ...rows].join('\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="attendpay-payroll-demo-${periodMonth}.csv"`);
    res.send(csv);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/runs', requireAuth, (_req, res) => {
  const runs = db.prepare('SELECT * FROM payroll_runs ORDER BY period_month DESC LIMIT 12').all();
  res.json({ runs });
});

export default router;
