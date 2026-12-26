# AttendPay — Employee Attendance & Salary Management

**Vibeathon E2E 2026** • Full-stack responsive web application for small teams to manage employee records, daily attendance, leave approvals, salary setup, monthly payroll previews, and AI HR insights.

> **Demo Disclaimer:** All data is synthetic/fictional. Payroll previews and sample payslips are **DEMO calculations only**, not statutory payroll, PF, tax, or legal advice.

---

## Features

- **Role-Based Access Control (RBAC)**: HR Admin, Manager, Payroll Officer, and Employee roles enforced server-side via JWT + bcrypt-hashed passwords.
- **Employee Directory**: Searchable, department-filterable records with HR create/edit/delete (with confirmation dialog).
- **Attendance Tracking**: Live daily check-in/out for employees + manual entry/correction for HR/Manager.
- **Leave Workflow**: Apply for CL/SL/EL/LOP leaves, approve/reject with comments; **approved leaves automatically sync to attendance logs**.
- **Salary Setup**: Basic pay, HRA, allowances, PF/tax/other deductions, and effective date (strictly locked to HR/Payroll roles).
- **Payroll Preview & Export**: Consistent monthly gross/deduction/LOP/net calculation, CSV export, and printable downloadable sample HTML payslip.
- **Dashboard & Analytics**: Headcount, present today, pending leaves, payroll estimate KPIs, and interactive Recharts visualizations.
- **AI HR & Payroll Assistant**: Uses **Gemini API** when `GEMINI_API_KEY` is configured on the backend; transparently falls back to a **rule-based demo assistant** querying live SQLite metrics when no key is set.
- **Responsive Mobile Web**: Collapsible mobile navigation drawer, scrollable tables, and clean touch targets.

---

## Demo Credentials

| Role | Email | Password | Permissions |
| --- | --- | --- | --- |
| **HR Admin** | `ananya.rao@attendpay.demo` | `DemoHR@2026` | Full employee CRUD, attendance overrides, leave approvals, salary setup, payroll preview |
| **Manager** | `vikram.mehta@attendpay.demo` | `DemoMgr@2026` | Team directory view, attendance overrides, leave approve/reject, payroll preview |
| **Payroll Officer** | `priya.sharma@attendpay.demo` | `DemoPay@2026` | Salary setup, monthly payroll preview, snapshot & CSV export |
| **Employee** | `rohan.kulkarni@attendpay.demo` | `DemoEmp@2026` | Self-service check-in/out, own profile, apply leave, view own demo payslip (read-only salary) |

*(Additional seeded employees `meera.nair`, `arjun.verma`, `sneha.patel`, `karthik.iyer` `@attendpay.demo` use `DemoEmp@2026`.)*

---

## Quick Start (Local Development)

```bash
# 1. Install dependencies
npm install

# 2. Configure environment (optional — works out of the box with local SQLite & rule-based AI)
cp .env.example .env

# 3. Build React frontend
npm run build

# 4. Run Express server (serves both API and built frontend on http://localhost:4000)
npm start
```

For hot-reload dev mode (two terminals):
```bash
npm run dev         # Express API on http://localhost:4000
npm run dev:client  # Vite React dev server on http://localhost:5173 (proxies /api -> 4000)
```

Reset synthetic demo data at any time:
```bash
node server/seed.js --force
```

---

## Running Acceptance Tests

```bash
npm test
```

Verifies all 5 Vibeathon acceptance criteria against an isolated temporary SQLite database:
1. Employee can view own details/salary but receives `403` when attempting to edit payroll settings.
2. Leave transitions cleanly across `pending` → `approved` / `rejected`.
3. Approved leave automatically syncs to the `attendance` table (`source = 'leave_sync'`).
4. Monthly payroll preview totals equal the exact sum of employee-level calculations.
5. Payroll preview explicitly carries the `DEMO / not statutory` disclaimer.

---

## REST API Overview

| Method | Endpoint | Auth / Role | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Health check & active AI mode |
| `POST` | `/api/auth/login` | Public | Returns JWT + user profile |
| `GET` | `/api/auth/me` | Any | Current authenticated session |
| `GET` | `/api/dashboard/summary` | Any | KPIs, Recharts series & pending leaves |
| `GET/POST/PUT/DELETE` | `/api/employees` | Self-view / HR write | Employee directory CRUD |
| `GET/POST` | `/api/attendance` | Self / HR manual | Logs, check-in, check-out, manual entry |
| `GET/POST/PATCH` | `/api/leaves` | Any / Mgr+HR decide | Leave workflow with attendance sync |
| `GET/POST` | `/api/salary` | Self read / HR+Payroll write | Salary structure setup |
| `GET/POST` | `/api/payroll/preview`, `/runs`, `/export-csv` | Any (own for emp) | Monthly calculation & CSV export |
| `POST` | `/api/ai/assistant` | Any | Gemini live or rule-based demo insights |

---

## Deployment Notes

- Single-service deploy (Render / Railway / Fly.io): build command `npm install && npm run build`, start command `npm start`.
- Set `JWT_SECRET`, `CORS_ORIGIN`, and optionally `GEMINI_API_KEY` in production environment variables.
- For managed PostgreSQL migration, use `docs/schema-postgres.sql`.
