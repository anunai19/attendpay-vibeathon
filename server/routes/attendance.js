import express from 'express';
import { db } from '../db.js';
import { requireAuth, requireRoles } from '../auth.js';

const router = express.Router();

router.get('/', requireAuth, (req, res) => {
  const { date, month, employee_id } = req.query;
  const conditions = [];
  const params = [];

  if (req.user.role === 'employee') {
    conditions.push('a.employee_id = ?');
    params.push(req.user.employee_id || -1);
  } else if (employee_id) {
    conditions.push('a.employee_id = ?');
    params.push(Number(employee_id));
  }

  if (date) {
    conditions.push('a.work_date = ?');
    params.push(String(date));
  } else if (month) {
    conditions.push('a.work_date LIKE ?');
    params.push(`${String(month)}%`);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT a.*, e.employee_code, e.full_name, d.name AS department_name
       FROM attendance a
       JOIN employees e ON e.id = a.employee_id
       LEFT JOIN departments d ON d.id = e.department_id
       ${where}
       ORDER BY a.work_date DESC, e.employee_code ASC
       LIMIT 200`
    )
    .all(...params);

  const today = new Date().toISOString().slice(0, 10);
  const myToday = req.user.employee_id
    ? db
        .prepare('SELECT * FROM attendance WHERE employee_id = ? AND work_date = ?')
        .get(req.user.employee_id, today)
    : null;

  res.json({ records: rows, my_today: myToday, today });
});

router.post('/check-in', requireAuth, (req, res) => {
  if (!req.user.employee_id) {
    return res.status(400).json({ error: 'No employee profile linked to this account.' });
  }
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const timeStr = now.toTimeString().slice(0, 5);
  const isLate = now.getHours() > 9 || (now.getHours() === 9 && now.getMinutes() > 30);
  const status = isLate ? 'late' : 'present';

  const existing = db
    .prepare('SELECT * FROM attendance WHERE employee_id = ? AND work_date = ?')
    .get(req.user.employee_id, today);

  if (existing && existing.check_in) {
    return res.status(409).json({ error: `Already checked in today at ${existing.check_in}.` });
  }

  if (existing) {
    db.prepare(
      "UPDATE attendance SET check_in = ?, status = ?, source = 'self', notes = ? WHERE id = ?"
    ).run(timeStr, status, req.body?.notes || 'Self check-in', existing.id);
  } else {
    db.prepare(
      `INSERT INTO attendance (employee_id, work_date, check_in, status, notes, source)
       VALUES (?, ?, ?, ?, ?, 'self')`
    ).run(req.user.employee_id, today, timeStr, status, req.body?.notes || 'Self check-in');
  }

  const updated = db
    .prepare('SELECT * FROM attendance WHERE employee_id = ? AND work_date = ?')
    .get(req.user.employee_id, today);
  return res.status(201).json({ record: updated });
});

router.post('/check-out', requireAuth, (req, res) => {
  if (!req.user.employee_id) {
    return res.status(400).json({ error: 'No employee profile linked to this account.' });
  }
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const timeStr = now.toTimeString().slice(0, 5);

  const existing = db
    .prepare('SELECT * FROM attendance WHERE employee_id = ? AND work_date = ?')
    .get(req.user.employee_id, today);

  if (!existing || !existing.check_in) {
    return res.status(400).json({ error: 'Please check in first before checking out.' });
  }

  db.prepare('UPDATE attendance SET check_out = ? WHERE id = ?').run(timeStr, existing.id);
  const updated = db.prepare('SELECT * FROM attendance WHERE id = ?').get(existing.id);
  return res.json({ record: updated });
});

// HR / Manager can add or correct attendance entry
router.post('/manual', requireAuth, requireRoles('hr', 'manager'), (req, res) => {
  const { employee_id, work_date, check_in, check_out, status, notes } = req.body || {};
  if (!employee_id || !work_date || !status) {
    return res.status(400).json({ error: 'Employee, work date, and status are required.' });
  }
  if (!['present', 'late', 'half_day', 'absent', 'on_leave'].includes(status)) {
    return res.status(400).json({ error: 'Invalid attendance status.' });
  }

  db.prepare(
    `INSERT INTO attendance (employee_id, work_date, check_in, check_out, status, notes, source)
     VALUES (?, ?, ?, ?, ?, ?, 'hr_manual')
     ON CONFLICT(employee_id, work_date) DO UPDATE SET
       check_in = excluded.check_in,
       check_out = excluded.check_out,
       status = excluded.status,
       notes = excluded.notes,
       source = 'hr_manual'`
  ).run(
    Number(employee_id),
    String(work_date),
    check_in || null,
    check_out || null,
    status,
    notes ? String(notes).trim() : 'Manual entry'
  );

  const saved = db
    .prepare(
      `SELECT a.*, e.employee_code, e.full_name
       FROM attendance a
       JOIN employees e ON e.id = a.employee_id
       WHERE a.employee_id = ? AND a.work_date = ?`
    )
    .get(Number(employee_id), String(work_date));

  res.status(201).json({ record: saved });
});

export default router;
