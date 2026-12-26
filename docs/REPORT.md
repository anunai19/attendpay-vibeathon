# AttendPay — Vibeathon E2E 2026 Short Report

## 1. Business Problem
Small companies often track employee profiles, daily attendance, leave requests, and salary estimates in disconnected spreadsheets, leading to missed approvals, inconsistent deductions, and poor visibility for employees.

## 2. Target Users
- **HR Admin**: Maintains employee profiles, corrects attendance, oversees leave and payroll previews.
- **Manager**: Monitors team attendance and approves or rejects leave requests.
- **Payroll Officer**: Configures salary structures and generates monthly payroll previews/snapshots.
- **Employee**: Checks in/out daily, applies for leave, and views own profile and sample payslip.

## 3. Core Architecture
```
[Browser / Mobile Web (React + Vite + Recharts)]
                  │ HTTPS REST API (JWT Bearer)
                  ▼
[Node.js + Express Backend (RBAC, Validation, Payroll Engine)]
         ├── SQLite (better-sqlite3) — parameterized queries
         └── AI Service — Gemini API (optional) / Rule-Based Demo Assistant
```

## 4. Relational Data Model (10 Entities)
1. `roles` (`hr`, `manager`, `payroll`, `employee`)
2. `departments`
3. `employees`
4. `users` (linked to `roles` & `employees`, bcrypt `password_hash`)
5. `attendance` (`UNIQUE(employee_id, work_date)`, tracks `source`: `self`, `hr_manual`, `leave_sync`, `seed`)
6. `leave_types` (`CL`, `SL`, `EL`, `LOP` with `is_paid` flag)
7. `leave_requests` (`pending` / `approved` / `rejected`)
8. `salary_structures` (basic, HRA, other allowance, PF, tax, other deduction, `effective_date`)
9. `payroll_runs` (period totals + disclaimer)
10. `payslips` (per-employee monthly snapshot)

## 5. Security Controls
- Passwords hashed with `bcryptjs` (salt rounds: 10); never stored in plaintext.
- JWT signed with environment-configured `JWT_SECRET`.
- Server-side RBAC enforced on every route (`requireAuth`, `requireRoles`).
- Parameterized SQL queries via `better-sqlite3` prevent SQL injection.
- Secrets excluded from Git (`.env` in `.gitignore`; only `.env.example` committed).

## 6. Known Limitations
- Demo payroll formula uses simplified weekday count and flat fixed deductions; it is **not** statutory Indian payroll compliance (PF caps, PT slabs, TDS regimes, ESI, etc.).
- Local SQLite is ideal for rapid single-instance deployment; production multi-instance deployments should migrate to PostgreSQL using `docs/schema-postgres.sql`.
