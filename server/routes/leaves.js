import express from 'express';
import { db } from '../db.js';
import { requireAuth, requireRoles } from '../auth.js';

const router = express.Router();

function computeInclusiveDays(startDate, endDate) {
  const s = new Date(startDate + 'T00:00:00Z');
  const e = new Date(endDate + 'T00:00:00Z');
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e < s) return null;
  return Math.round((e - s) / (1000 * 60 * 60 * 24)) + 1;
}

function getDateRangeList(startDate, endDate) {
  const dates = [];
  const cur = new Date(startDate + 'T00:00:00Z');
  const end = new Date(endDate + 'T00:00:00Z');
  while (cur <= end) {
    dates.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return dates;
}

router.get('/types', requireAuth, (_req, res) => {
  const types = db.prepare('SELECT * FROM leave_types ORDER BY id ASC').all();
  res.json({ leave_types: types });
});

router.get('/', requireAuth, (req, res) => {
  const status = (req.query.status || '').toString().trim();
  const conditions = [];
  const params = [];

  if (req.user.role === 'employee') {
    conditions.push('lr.employee_id = ?');
    params.push(req.user.employee_id || -1);
  }
  if (status && ['pending', 'approved', 'rejected'].includes(status)) {
    conditions.push('lr.status = ?');
    params.push(status);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT lr.*, e.employee_code, e.full_name, d.name AS department_name,
              lt.code AS leave_type_code, lt.name AS leave_type_name, lt.is_paid,
              u.full_name AS approver_name
       FROM leave_requests lr
       JOIN employees e ON e.id = lr.employee_id
       LEFT JOIN departments d ON d.id = e.department_id
       JOIN leave_types lt ON lt.id = lr.leave_type_id
       LEFT JOIN users u ON u.id = lr.approver_id
       ${where}
       ORDER BY CASE lr.status WHEN 'pending' THEN 0 ELSE 1 END, lr.created_at DESC`
    )
    .all(...params);

  res.json({ leave_requests: rows });
});

router.post('/', requireAuth, (req, res) => {
  const { leave_type_id, start_date, end_date, reason, employee_id } = req.body || {};
  const targetEmployeeId =
    req.user.role === 'hr' && employee_id ? Number(employee_id) : req.user.employee_id;

  if (!targetEmployeeId) {
    return res.status(400).json({ error: 'No employee profile linked to this account.' });
  }
  if (!leave_type_id || !start_date || !end_date || !reason?.trim()) {
    return res.status(400).json({ error: 'Leave type, start date, end date, and reason are required.' });
  }

  const totalDays = computeInclusiveDays(String(start_date), String(end_date));
  if (!totalDays || totalDays > 60) {
    return res.status(400).json({ error: 'Invalid date range. End date must be on or after start date.' });
  }

  const type = db.prepare('SELECT * FROM leave_types WHERE id = ?').get(Number(leave_type_id));
  if (!type) return res.status(404).json({ error: 'Selected leave type does not exist.' });

  const info = db
    .prepare(
      `INSERT INTO leave_requests (employee_id, leave_type_id, start_date, end_date, total_days, reason, status)
       VALUES (?, ?, ?, ?, ?, ?, 'pending')`
    )
    .run(targetEmployeeId, type.id, String(start_date), String(end_date), totalDays, reason.trim());

  const created = db
    .prepare(
      `SELECT lr.*, e.employee_code, e.full_name, lt.name AS leave_type_name, lt.code AS leave_type_code, lt.is_paid
       FROM leave_requests lr
       JOIN employees e ON e.id = lr.employee_id
       JOIN leave_types lt ON lt.id = lr.leave_type_id
       WHERE lr.id = ?`
    )
    .get(info.lastInsertRowid);

  res.status(201).json({ leave_request: created });
});

// Manager / HR approve or reject leave request -> approved leave automatically reflects in attendance!
router.patch('/:id/decision', requireAuth, requireRoles('manager', 'hr'), (req, res) => {
  const id = Number(req.params.id);
  const { status, approver_comment } = req.body || {};
  if (!['approved', 'rejected'].includes(status)) {
    return res.status(400).json({ error: "Decision status must be 'approved' or 'rejected'." });
  }

  const lr = db
    .prepare(
      `SELECT lr.*, lt.name AS leave_type_name
       FROM leave_requests lr
       JOIN leave_types lt ON lt.id = lr.leave_type_id
       WHERE lr.id = ?`
    )
    .get(id);
  if (!lr) return res.status(404).json({ error: 'Leave request not found.' });
  if (lr.status !== 'pending') {
    return res.status(409).json({ error: `Leave request is already ${lr.status}.` });
  }

  const updated = db.transaction(() => {
    db.prepare(
      `UPDATE leave_requests
       SET status = ?, approver_id = ?, approver_comment = ?, decided_at = datetime('now')
       WHERE id = ?`
    ).run(status, req.user.id, approver_comment ? String(approver_comment).trim() : null, id);

    // Reflect approved leave directly in attendance table so payroll preview stays synced
    if (status === 'approved') {
      const dates = getDateRangeList(lr.start_date, lr.end_date);
      const syncAtt = db.prepare(
        `INSERT INTO attendance (employee_id, work_date, check_in, check_out, status, notes, source)
         VALUES (?, ?, NULL, NULL, 'on_leave', ?, 'leave_sync')
         ON CONFLICT(employee_id, work_date) DO UPDATE SET
           status = 'on_leave',
           notes = excluded.notes,
           source = 'leave_sync'`
      );
      for (const dateStr of dates) {
        syncAtt.run(lr.employee_id, dateStr, `Approved ${lr.leave_type_name}`);
      }
    }

    return db
      .prepare(
        `SELECT lr.*, e.employee_code, e.full_name, lt.name AS leave_type_name, lt.is_paid, u.full_name AS approver_name
         FROM leave_requests lr
         JOIN employees e ON e.id = lr.employee_id
         JOIN leave_types lt ON lt.id = lr.leave_type_id
         LEFT JOIN users u ON u.id = lr.approver_id
         WHERE lr.id = ?`
      )
      .get(id);
  })();

  res.json({ leave_request: updated });
});

export default router;
