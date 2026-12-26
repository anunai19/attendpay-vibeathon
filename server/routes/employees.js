import express from 'express';
import { db } from '../db.js';
import { requireAuth, requireRoles, hashPassword } from '../auth.js';

const router = express.Router();

router.get('/departments', requireAuth, (_req, res) => {
  const rows = db.prepare('SELECT id, name, code FROM departments ORDER BY name ASC').all();
  res.json({ departments: rows });
});

router.get('/', requireAuth, (req, res) => {
  const search = (req.query.search || '').toString().trim().toLowerCase();
  const departmentId = req.query.department_id ? Number(req.query.department_id) : null;
  const status = (req.query.status || '').toString().trim();

  // Employees can view only their own profile; HR/Manager/Payroll see directory
  const conditions = [];
  const params = [];

  if (req.user.role === 'employee') {
    conditions.push('e.id = ?');
    params.push(req.user.employee_id || -1);
  }
  if (search) {
    conditions.push('(lower(e.full_name) LIKE ? OR lower(e.employee_code) LIKE ? OR lower(e.email) LIKE ? OR lower(e.designation) LIKE ?)');
    const like = `%${search}%`;
    params.push(like, like, like, like);
  }
  if (departmentId) {
    conditions.push('e.department_id = ?');
    params.push(departmentId);
  }
  if (status && ['active', 'on_leave', 'inactive'].includes(status)) {
    conditions.push('e.status = ?');
    params.push(status);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT e.*, d.name AS department_name, d.code AS department_code,
              (SELECT s.basic_pay + s.hra_allowance + s.other_allowance
               FROM salary_structures s
               WHERE s.employee_id = e.id
               ORDER BY s.effective_date DESC, s.id DESC LIMIT 1) AS current_gross_salary
       FROM employees e
       LEFT JOIN departments d ON d.id = e.department_id
       ${where}
       ORDER BY e.employee_code ASC`
    )
    .all(...params);

  res.json({ employees: rows });
});

router.get('/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  if (req.user.role === 'employee' && req.user.employee_id !== id) {
    return res.status(403).json({ error: 'Employees can only view their own record.' });
  }
  const emp = db
    .prepare(
      `SELECT e.*, d.name AS department_name, d.code AS department_code
       FROM employees e
       LEFT JOIN departments d ON d.id = e.department_id
       WHERE e.id = ?`
    )
    .get(id);
  if (!emp) return res.status(404).json({ error: 'Employee not found.' });
  res.json({ employee: emp });
});

router.post('/', requireAuth, requireRoles('hr'), (req, res) => {
  const { employee_code, full_name, email, phone, department_id, designation, status, join_date, create_login, initial_role } =
    req.body || {};

  if (!employee_code || !full_name || !email || !designation) {
    return res.status(400).json({ error: 'Employee code, full name, email, and designation are required.' });
  }

  const validStatus = ['active', 'on_leave', 'inactive'].includes(status) ? status : 'active';
  const safeJoinDate = join_date || new Date().toISOString().slice(0, 10);

  try {
    const result = db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO employees (employee_code, full_name, email, phone, department_id, designation, status, join_date)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          String(employee_code).trim().toUpperCase(),
          String(full_name).trim(),
          String(email).trim().toLowerCase(),
          phone ? String(phone).trim() : null,
          department_id ? Number(department_id) : null,
          String(designation).trim(),
          validStatus,
          safeJoinDate
        );

      const newEmpId = info.lastInsertRowid;

      if (create_login !== false) {
        const roleName = ['hr', 'manager', 'payroll', 'employee'].includes(initial_role) ? initial_role : 'employee';
        const roleRow = db.prepare('SELECT id FROM roles WHERE name = ?').get(roleName);
        if (roleRow) {
          db.prepare(
            `INSERT OR IGNORE INTO users (email, password_hash, full_name, role_id, employee_id)
             VALUES (?, ?, ?, ?, ?)`
          ).run(String(email).trim().toLowerCase(), hashPassword('DemoEmp@2026'), String(full_name).trim(), roleRow.id, newEmpId);
        }
      }

      return db
        .prepare(
          `SELECT e.*, d.name AS department_name
           FROM employees e
           LEFT JOIN departments d ON d.id = e.department_id
           WHERE e.id = ?`
        )
        .get(newEmpId);
    })();

    return res.status(201).json({ employee: result });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Employee code or email already exists.' });
    }
    return res.status(500).json({ error: 'Could not create employee record.' });
  }
});

router.put('/:id', requireAuth, requireRoles('hr'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM employees WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Employee not found.' });

  const { full_name, email, phone, department_id, designation, status, join_date } = req.body || {};
  const validStatus = status && ['active', 'on_leave', 'inactive'].includes(status) ? status : existing.status;

  try {
    db.prepare(
      `UPDATE employees
       SET full_name = ?, email = ?, phone = ?, department_id = ?, designation = ?, status = ?, join_date = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      full_name !== undefined ? String(full_name).trim() : existing.full_name,
      email !== undefined ? String(email).trim().toLowerCase() : existing.email,
      phone !== undefined ? String(phone).trim() : existing.phone,
      department_id !== undefined ? (department_id ? Number(department_id) : null) : existing.department_id,
      designation !== undefined ? String(designation).trim() : existing.designation,
      validStatus,
      join_date || existing.join_date,
      id
    );

    const updated = db
      .prepare(
        `SELECT e.*, d.name AS department_name
         FROM employees e
         LEFT JOIN departments d ON d.id = e.department_id
         WHERE e.id = ?`
      )
      .get(id);
    return res.json({ employee: updated });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) {
      return res.status(409).json({ error: 'Email already belongs to another employee.' });
    }
    return res.status(500).json({ error: 'Could not update employee.' });
  }
});

router.delete('/:id', requireAuth, requireRoles('hr'), (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM employees WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'Employee not found.' });
  if (req.user.employee_id === id) {
    return res.status(400).json({ error: 'You cannot delete your own active HR profile.' });
  }
  db.prepare('DELETE FROM employees WHERE id = ?').run(id);
  res.json({ deleted: true, id });
});

export default router;
