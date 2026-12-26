import express from 'express';
import { db } from '../db.js';
import { requireAuth, requireRoles } from '../auth.js';

const router = express.Router();

// HR/Payroll see all salary structures; employees see ONLY their own (read-only)
router.get('/', requireAuth, (req, res) => {
  if (req.user.role === 'employee') {
    const mine = req.user.employee_id
      ? db
          .prepare(
            `SELECT s.*, e.employee_code, e.full_name, e.designation, d.name AS department_name
             FROM salary_structures s
             JOIN employees e ON e.id = s.employee_id
             LEFT JOIN departments d ON d.id = e.department_id
             WHERE s.employee_id = ?
             ORDER BY s.effective_date DESC, s.id DESC`
          )
          .all(req.user.employee_id)
      : [];
    return res.json({ salary_structures: mine, can_edit: false });
  }

  // Return latest effective salary per employee + full history if requested
  const rows = db
    .prepare(
      `SELECT s.*, e.employee_code, e.full_name, e.designation, d.name AS department_name,
              (s.basic_pay + s.hra_allowance + s.other_allowance) AS gross_pay,
              (s.pf_deduction + s.tax_deduction + s.other_deduction) AS total_deductions
       FROM salary_structures s
       JOIN employees e ON e.id = s.employee_id
       LEFT JOIN departments d ON d.id = e.department_id
       WHERE s.id IN (
         SELECT id FROM salary_structures s2
         WHERE s2.employee_id = s.employee_id
         ORDER BY s2.effective_date DESC, s2.id DESC
         LIMIT 1
       )
       ORDER BY e.employee_code ASC`
    )
    .all();

  const canEdit = ['hr', 'payroll'].includes(req.user.role);
  res.json({ salary_structures: rows, can_edit: canEdit });
});

// Strict RBAC: Employee and Manager CANNOT create/edit salary structures!
router.post('/', requireAuth, requireRoles('hr', 'payroll'), (req, res) => {
  const {
    employee_id,
    basic_pay,
    hra_allowance = 0,
    other_allowance = 0,
    pf_deduction = 0,
    tax_deduction = 0,
    other_deduction = 0,
    effective_date,
  } = req.body || {};

  if (!employee_id || basic_pay === undefined || !effective_date) {
    return res.status(400).json({ error: 'Employee, basic pay, and effective date are required.' });
  }

  const nums = [basic_pay, hra_allowance, other_allowance, pf_deduction, tax_deduction, other_deduction].map(Number);
  if (nums.some((n) => Number.isNaN(n) || n < 0)) {
    return res.status(400).json({ error: 'All salary and deduction amounts must be non-negative numbers.' });
  }

  const emp = db.prepare('SELECT id FROM employees WHERE id = ?').get(Number(employee_id));
  if (!emp) return res.status(404).json({ error: 'Employee not found.' });

  const info = db
    .prepare(
      `INSERT INTO salary_structures
        (employee_id, basic_pay, hra_allowance, other_allowance, pf_deduction, tax_deduction, other_deduction, effective_date, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(Number(employee_id), ...nums, String(effective_date), req.user.id);

  const created = db
    .prepare(
      `SELECT s.*, e.employee_code, e.full_name, e.designation, d.name AS department_name,
              (s.basic_pay + s.hra_allowance + s.other_allowance) AS gross_pay,
              (s.pf_deduction + s.tax_deduction + s.other_deduction) AS total_deductions
       FROM salary_structures s
       JOIN employees e ON e.id = s.employee_id
       LEFT JOIN departments d ON d.id = e.department_id
       WHERE s.id = ?`
    )
    .get(info.lastInsertRowid);

  res.status(201).json({ salary_structure: created });
});

export default router;
