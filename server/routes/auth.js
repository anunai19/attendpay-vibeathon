import express from 'express';
import { db } from '../db.js';
import { verifyPassword, signToken, getUserWithRoleById, requireAuth } from '../auth.js';

const router = express.Router();

router.post('/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  const user = db
    .prepare(
      `SELECT u.*, r.name AS role
       FROM users u
       JOIN roles r ON r.id = u.role_id
       WHERE lower(u.email) = lower(?) AND u.is_active = 1`
    )
    .get(String(email).trim());

  if (!user || !verifyPassword(String(password), user.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  const profile = getUserWithRoleById(user.id);
  const token = signToken(profile);
  return res.json({ token, user: profile });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

// Returns non-sensitive demo role descriptions for the login screen
router.get('/demo-roles', (_req, res) => {
  res.json({
    roles: [
      { role: 'hr', label: 'HR Admin', email: 'ananya.rao@attendpay.demo', description: 'Manage employees, attendance, leave overrides & payroll preview' },
      { role: 'manager', label: 'Manager', email: 'vikram.mehta@attendpay.demo', description: 'Review team attendance & approve/reject leave requests' },
      { role: 'payroll', label: 'Payroll Officer', email: 'priya.sharma@attendpay.demo', description: 'Configure salary structures & run monthly payroll preview' },
      { role: 'employee', label: 'Employee', email: 'rohan.kulkarni@attendpay.demo', description: 'Self-service check-in/out, leave requests & own payslip view' },
    ],
  });
});

export default router;
