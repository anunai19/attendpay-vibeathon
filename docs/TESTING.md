# Testing & Quality Checklist

## Automated Acceptance Tests (`npm test`)

| # | Acceptance Criterion | Verification | Status |
| --- | --- | --- | --- |
| 1 | Employee can view own details but cannot edit payroll settings | `GET /api/employees` returns only own row; `POST /api/salary` returns `403` for employee token | PASS |
| 2 | Leave moves through pending / approved / rejected states | `POST /api/leaves` creates `pending`; `PATCH .../decision` moves to `approved` & `rejected` | PASS |
| 3 | Approved leave is reflected as configured | Approving a leave inserts/updates `attendance` rows with `status = 'on_leave'` and `source = 'leave_sync'` | PASS |
| 4 | Salary totals calculate consistently | `totals.total_gross` & `totals.total_net` match rounded sum of individual items; `net = gross - deductions` | PASS |
| 5 | Payroll preview is labelled demo, not statutory payroll advice | API response, dashboard banner, payroll header, CSV export, and downloaded payslip all carry explicit DEMO disclaimer | PASS |

## Security & UX Checklist
- [x] Passwords hashed with `bcryptjs` (no plaintext stored)
- [x] `.env.example` committed; `.env` and `*.db` gitignored
- [x] Parameterized SQL queries only
- [x] Server-side RBAC on every mutating endpoint
- [x] Loading, empty, success, and error states implemented in every view
- [x] Confirmation dialog before destructive employee deletion
- [x] Responsive mobile drawer navigation & horizontal table scroll
- [x] Synthetic/fictional demo data only
