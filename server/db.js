import initSqlJs from 'sql.js';
import bcrypt from 'bcryptjs';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = process.env.DATABASE_PATH
  ? path.resolve(process.cwd(), process.env.DATABASE_PATH)
  : path.join(__dirname, 'attendpay.db');

const SQL = await initSqlJs();
const existingBuffer = fs.existsSync(dbPath) ? fs.readFileSync(dbPath) : null;
const rawDb = existingBuffer ? new SQL.Database(existingBuffer) : new SQL.Database();
rawDb.run('PRAGMA foreign_keys = ON;');

let inTransaction = false;

function persist() {
  if (inTransaction) return;
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const data = rawDb.export();
  fs.writeFileSync(dbPath, Buffer.from(data));
}

function normalizeParams(params) {
  return params.map((p) => (p === undefined ? null : p));
}

// Synchronous adapter matching the better-sqlite3 API on top of pure-WASM sql.js
// (zero C++ build tools required; works on Node 18-26 across Windows/macOS/Linux)
export const db = {
  pragma(stmt) {
    if (String(stmt).toLowerCase().includes('foreign_keys')) {
      rawDb.run(`PRAGMA ${stmt};`);
    }
  },

  exec(sql) {
    rawDb.run(sql);
    persist();
  },

  prepare(sql) {
    return {
      run(...params) {
        const stmt = rawDb.prepare(sql);
        try {
          stmt.bind(normalizeParams(params));
          stmt.step();
          const changes = rawDb.getRowsModified();
          const row = rawDb.exec('SELECT last_insert_rowid() AS id');
          const lastInsertRowid = row?.[0]?.values?.[0]?.[0] ?? 0;
          return { changes, lastInsertRowid };
        } finally {
          stmt.free();
          persist();
        }
      },

      get(...params) {
        const stmt = rawDb.prepare(sql);
        try {
          stmt.bind(normalizeParams(params));
          if (stmt.step()) {
            return stmt.getAsObject();
          }
          return undefined;
        } finally {
          stmt.free();
        }
      },

      all(...params) {
        const stmt = rawDb.prepare(sql);
        const rows = [];
        try {
          stmt.bind(normalizeParams(params));
          while (stmt.step()) {
            rows.push(stmt.getAsObject());
          }
          return rows;
        } finally {
          stmt.free();
        }
      },
    };
  },

  transaction(fn) {
    return (...args) => {
      if (inTransaction) return fn(...args);
      inTransaction = true;
      rawDb.run('BEGIN TRANSACTION;');
      try {
        const result = fn(...args);
        rawDb.run('COMMIT;');
        inTransaction = false;
        persist();
        return result;
      } catch (err) {
        try {
          rawDb.run('ROLLBACK;');
        } catch {
          // ignore rollback error
        }
        inTransaction = false;
        throw err;
      }
    };
  },
};

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE CHECK(name IN ('hr', 'manager', 'payroll', 'employee')),
      description TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS departments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      code TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS employees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_code TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT,
      department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL,
      designation TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'on_leave', 'inactive')),
      join_date TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role_id INTEGER NOT NULL REFERENCES roles(id),
      employee_id INTEGER UNIQUE REFERENCES employees(id) ON DELETE SET NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      work_date TEXT NOT NULL,
      check_in TEXT,
      check_out TEXT,
      status TEXT NOT NULL DEFAULT 'present' CHECK(status IN ('present', 'late', 'half_day', 'absent', 'on_leave')),
      notes TEXT,
      source TEXT NOT NULL DEFAULT 'self' CHECK(source IN ('self', 'hr_manual', 'leave_sync', 'seed')),
      verification_mode TEXT NOT NULL DEFAULT 'standard' CHECK(verification_mode IN ('standard', 'camera_snapshot')),
      check_in_snapshot TEXT,
      check_out_snapshot TEXT,
      check_in_lat REAL,
      check_in_lng REAL,
      check_in_accuracy REAL,
      check_out_lat REAL,
      check_out_lng REAL,
      check_out_accuracy REAL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(employee_id, work_date)
    );

    CREATE TABLE IF NOT EXISTS leave_types (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      annual_quota INTEGER NOT NULL DEFAULT 12,
      is_paid INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS leave_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      leave_type_id INTEGER NOT NULL REFERENCES leave_types(id),
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      total_days REAL NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
      approver_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      approver_comment TEXT,
      decided_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS salary_structures (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      basic_pay REAL NOT NULL CHECK(basic_pay >= 0),
      hra_allowance REAL NOT NULL DEFAULT 0 CHECK(hra_allowance >= 0),
      other_allowance REAL NOT NULL DEFAULT 0 CHECK(other_allowance >= 0),
      pf_deduction REAL NOT NULL DEFAULT 0 CHECK(pf_deduction >= 0),
      tax_deduction REAL NOT NULL DEFAULT 0 CHECK(tax_deduction >= 0),
      other_deduction REAL NOT NULL DEFAULT 0 CHECK(other_deduction >= 0),
      effective_date TEXT NOT NULL,
      updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payroll_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      period_month TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'preview' CHECK(status IN ('preview', 'finalized_demo')),
      total_employees INTEGER NOT NULL DEFAULT 0,
      total_gross REAL NOT NULL DEFAULT 0,
      total_deductions REAL NOT NULL DEFAULT 0,
      total_net REAL NOT NULL DEFAULT 0,
      disclaimer TEXT NOT NULL DEFAULT 'DEMO PREVIEW ONLY — Not statutory payroll, tax, or legal advice.',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payslips (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payroll_run_id INTEGER NOT NULL REFERENCES payroll_runs(id) ON DELETE CASCADE,
      employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
      period_month TEXT NOT NULL,
      working_days INTEGER NOT NULL,
      present_days REAL NOT NULL,
      paid_leave_days REAL NOT NULL,
      unpaid_leave_days REAL NOT NULL,
      absent_days REAL NOT NULL,
      basic_pay REAL NOT NULL,
      allowances REAL NOT NULL,
      gross_pay REAL NOT NULL,
      deductions REAL NOT NULL,
      attendance_lop_deduction REAL NOT NULL,
      net_pay REAL NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 1,
      generated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(payroll_run_id, employee_id)
    );

    CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance(work_date);
    CREATE INDEX IF NOT EXISTS idx_attendance_emp ON attendance(employee_id);
    CREATE INDEX IF NOT EXISTS idx_leaves_status ON leave_requests(status);
    CREATE INDEX IF NOT EXISTS idx_leaves_emp ON leave_requests(employee_id);
    CREATE INDEX IF NOT EXISTS idx_salary_emp_date ON salary_structures(employee_id, effective_date);
  `);

  // Safe migration for existing SQLite databases created before camera check-in was added
  const migrations = [
    "ALTER TABLE attendance ADD COLUMN verification_mode TEXT NOT NULL DEFAULT 'standard'",
    "ALTER TABLE attendance ADD COLUMN check_in_snapshot TEXT",
    "ALTER TABLE attendance ADD COLUMN check_out_snapshot TEXT",
    "ALTER TABLE attendance ADD COLUMN check_in_lat REAL",
    "ALTER TABLE attendance ADD COLUMN check_in_lng REAL",
    "ALTER TABLE attendance ADD COLUMN check_in_accuracy REAL",
    "ALTER TABLE attendance ADD COLUMN check_out_lat REAL",
    "ALTER TABLE attendance ADD COLUMN check_out_lng REAL",
    "ALTER TABLE attendance ADD COLUMN check_out_accuracy REAL",
  ];
  for (const sql of migrations) {
    try {
      rawDb.run(sql);
    } catch {
      // column already exists
    }
  }
  persist();
}

function getLocalDateOffset(daysOffset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  return d.toISOString().slice(0, 10);
}

export function seedDemoData({ force = false } = {}) {
  const existingUsers = db.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
  if (existingUsers > 0 && !force) return false;

  const tx = db.transaction(() => {
    if (force) {
      rawDb.run(`
        DELETE FROM payslips;
        DELETE FROM payroll_runs;
        DELETE FROM salary_structures;
        DELETE FROM leave_requests;
        DELETE FROM attendance;
        DELETE FROM users;
        DELETE FROM employees;
        DELETE FROM departments;
        DELETE FROM leave_types;
        DELETE FROM roles;
      `);
    }

    const insertRole = db.prepare('INSERT OR IGNORE INTO roles (name, description) VALUES (?, ?)');
    insertRole.run('hr', 'HR Admin: manages employees, attendance, leave overrides, and payroll previews');
    insertRole.run('manager', 'Manager: reviews team attendance and approves or rejects leave requests');
    insertRole.run('payroll', 'Payroll Officer: manages salary structures, payroll previews, and payslips');
    insertRole.run('employee', 'Employee: self-service attendance, leave requests, and own payslip view');

    const roleId = (name) => db.prepare('SELECT id FROM roles WHERE name = ?').get(name).id;

    const insertDept = db.prepare('INSERT OR IGNORE INTO departments (name, code) VALUES (?, ?)');
    insertDept.run('Engineering', 'ENG');
    insertDept.run('People & HR', 'HR');
    insertDept.run('Finance & Payroll', 'FIN');
    insertDept.run('Design & Product', 'PRD');
    insertDept.run('Operations', 'OPS');

    const deptId = (code) => db.prepare('SELECT id FROM departments WHERE code = ?').get(code).id;

    const insertLeaveType = db.prepare(
      'INSERT OR IGNORE INTO leave_types (code, name, annual_quota, is_paid) VALUES (?, ?, ?, ?)'
    );
    insertLeaveType.run('CL', 'Casual Leave', 12, 1);
    insertLeaveType.run('SL', 'Sick Leave', 10, 1);
    insertLeaveType.run('EL', 'Earned Leave', 15, 1);
    insertLeaveType.run('LOP', 'Loss of Pay (Unpaid)', 30, 0);

    const leaveTypeId = (code) => db.prepare('SELECT id FROM leave_types WHERE code = ?').get(code).id;

    const employeesSeed = [
      ['EMP-1001', 'Ananya Rao', 'ananya.rao@attendpay.demo', '+91-98001-10001', 'HR', 'HR Administrator', 'active', '2024-02-10'],
      ['EMP-1002', 'Vikram Mehta', 'vikram.mehta@attendpay.demo', '+91-98001-10002', 'ENG', 'Engineering Manager', 'active', '2023-08-15'],
      ['EMP-1003', 'Priya Sharma', 'priya.sharma@attendpay.demo', '+91-98001-10003', 'FIN', 'Payroll Officer', 'active', '2024-01-05'],
      ['EMP-1004', 'Rohan Kulkarni', 'rohan.kulkarni@attendpay.demo', '+91-98001-10004', 'ENG', 'Software Engineer', 'active', '2024-06-01'],
      ['EMP-1005', 'Meera Nair', 'meera.nair@attendpay.demo', '+91-98001-10005', 'PRD', 'Product Designer', 'active', '2024-09-12'],
      ['EMP-1006', 'Arjun Verma', 'arjun.verma@attendpay.demo', '+91-98001-10006', 'OPS', 'Operations Associate', 'active', '2025-01-20'],
      ['EMP-1007', 'Sneha Patel', 'sneha.patel@attendpay.demo', '+91-98001-10007', 'ENG', 'QA Engineer', 'active', '2025-03-03'],
      ['EMP-1008', 'Karthik Iyer', 'karthik.iyer@attendpay.demo', '+91-98001-10008', 'FIN', 'Accounts Analyst', 'on_leave', '2024-11-18'],
    ];

    const insertEmp = db.prepare(`
      INSERT OR IGNORE INTO employees (employee_code, full_name, email, phone, department_id, designation, status, join_date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const [code, name, email, phone, deptCode, designation, status, joinDate] of employeesSeed) {
      insertEmp.run(code, name, email, phone, deptId(deptCode), designation, status, joinDate);
    }

    const empByCode = (code) => db.prepare('SELECT id FROM employees WHERE employee_code = ?').get(code).id;

    // Hash demo passwords securely with bcrypt (never store plaintext)
    const demoAccounts = [
      ['ananya.rao@attendpay.demo', 'DemoHR@2026', 'Ananya Rao', 'hr', 'EMP-1001'],
      ['vikram.mehta@attendpay.demo', 'DemoMgr@2026', 'Vikram Mehta', 'manager', 'EMP-1002'],
      ['priya.sharma@attendpay.demo', 'DemoPay@2026', 'Priya Sharma', 'payroll', 'EMP-1003'],
      ['rohan.kulkarni@attendpay.demo', 'DemoEmp@2026', 'Rohan Kulkarni', 'employee', 'EMP-1004'],
      ['meera.nair@attendpay.demo', 'DemoEmp@2026', 'Meera Nair', 'employee', 'EMP-1005'],
      ['arjun.verma@attendpay.demo', 'DemoEmp@2026', 'Arjun Verma', 'employee', 'EMP-1006'],
      ['sneha.patel@attendpay.demo', 'DemoEmp@2026', 'Sneha Patel', 'employee', 'EMP-1007'],
      ['karthik.iyer@attendpay.demo', 'DemoEmp@2026', 'Karthik Iyer', 'employee', 'EMP-1008'],
    ];

    const insertUser = db.prepare(`
      INSERT OR IGNORE INTO users (email, password_hash, full_name, role_id, employee_id)
      VALUES (?, ?, ?, ?, ?)
    `);

    for (const [email, password, fullName, role, empCode] of demoAccounts) {
      const hash = bcrypt.hashSync(password, 10);
      insertUser.run(email, hash, fullName, roleId(role), empByCode(empCode));
    }

    const hrUserId = db.prepare('SELECT id FROM users WHERE email = ?').get('ananya.rao@attendpay.demo').id;
    const mgrUserId = db.prepare('SELECT id FROM users WHERE email = ?').get('vikram.mehta@attendpay.demo').id;
    const payUserId = db.prepare('SELECT id FROM users WHERE email = ?').get('priya.sharma@attendpay.demo').id;

    // Seed salary structures (in INR for synthetic demo)
    const salaries = [
      ['EMP-1001', 55000, 22000, 10000, 6600, 4500, 500, '2026-04-01'],
      ['EMP-1002', 75000, 30000, 15000, 9000, 8200, 500, '2026-04-01'],
      ['EMP-1003', 52000, 20800, 9000, 6240, 4000, 500, '2026-04-01'],
      ['EMP-1004', 48000, 19200, 8000, 5760, 3200, 500, '2026-04-01'],
      ['EMP-1005', 45000, 18000, 7500, 5400, 2800, 500, '2026-04-01'],
      ['EMP-1006', 32000, 12800, 5000, 3840, 1000, 400, '2026-04-01'],
      ['EMP-1007', 40000, 16000, 6500, 4800, 2200, 400, '2026-04-01'],
      ['EMP-1008', 38000, 15200, 6000, 4560, 1800, 400, '2026-04-01'],
    ];

    const insertSalary = db.prepare(`
      INSERT INTO salary_structures
        (employee_id, basic_pay, hra_allowance, other_allowance, pf_deduction, tax_deduction, other_deduction, effective_date, updated_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const [code, basic, hra, otherA, pf, tax, otherD, effDate] of salaries) {
      insertSalary.run(empByCode(code), basic, hra, otherA, pf, tax, otherD, effDate, payUserId);
    }

    // Seed last 10 days of realistic attendance
    const insertAtt = db.prepare(`
      INSERT OR IGNORE INTO attendance (employee_id, work_date, check_in, check_out, status, notes, source)
      VALUES (?, ?, ?, ?, ?, ?, 'seed')
    `);

    const allEmps = db.prepare('SELECT id, employee_code FROM employees').all();
    for (let offset = -9; offset <= 0; offset++) {
      const dateStr = getLocalDateOffset(offset);
      const dayOfWeek = new Date(dateStr + 'T12:00:00Z').getUTCDay();
      if (dayOfWeek === 0 || dayOfWeek === 6) continue;

      allEmps.forEach((emp, idx) => {
        if (offset === 0 && emp.employee_code === 'EMP-1004') return;
        if (emp.employee_code === 'EMP-1008' && offset >= -1) {
          insertAtt.run(emp.id, dateStr, null, null, 'on_leave', 'Approved Casual Leave');
          return;
        }
        if (emp.employee_code === 'EMP-1006' && offset === -3) {
          insertAtt.run(emp.id, dateStr, null, null, 'absent', 'Unplanned absence');
          return;
        }
        if (idx % 4 === 1 && offset % 2 === 0) {
          insertAtt.run(emp.id, dateStr, '09:42', '18:30', 'late', 'Traffic delay');
        } else if (emp.employee_code === 'EMP-1007' && offset === -5) {
          insertAtt.run(emp.id, dateStr, '09:05', '13:15', 'half_day', 'Personal appointment');
        } else {
          insertAtt.run(emp.id, dateStr, '09:08', offset === 0 ? null : '18:10', 'present', 'Regular shift');
        }
      });
    }

    const insertLeave = db.prepare(`
      INSERT INTO leave_requests
        (employee_id, leave_type_id, start_date, end_date, total_days, reason, status, approver_id, approver_comment, decided_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertLeave.run(
      empByCode('EMP-1008'),
      leaveTypeId('CL'),
      getLocalDateOffset(-1),
      getLocalDateOffset(0),
      2,
      'Family function in hometown',
      'approved',
      mgrUserId,
      'Approved. Handover completed.',
      new Date().toISOString()
    );
    insertLeave.run(
      empByCode('EMP-1004'),
      leaveTypeId('EL'),
      getLocalDateOffset(3),
      getLocalDateOffset(4),
      2,
      'Planned weekend extension trip',
      'pending',
      null,
      null,
      null
    );
    insertLeave.run(
      empByCode('EMP-1005'),
      leaveTypeId('SL'),
      getLocalDateOffset(1),
      getLocalDateOffset(1),
      1,
      'Dental checkup and rest',
      'pending',
      null,
      null,
      null
    );
    insertLeave.run(
      empByCode('EMP-1006'),
      leaveTypeId('LOP'),
      getLocalDateOffset(-6),
      getLocalDateOffset(-6),
      1,
      'Urgent personal errand',
      'rejected',
      hrUserId,
      'Insufficient advance notice; recorded as absent.',
      new Date().toISOString()
    );
  });

  tx();
  return true;
}
