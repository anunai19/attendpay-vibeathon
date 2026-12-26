# AttendPay REST API Contract (For Person 1 / Lovable UI Integration)

Base URL: `/api` (proxied to `http://localhost:4000` in dev, same origin in production).
All protected endpoints require header: `Authorization: Bearer <JWT_TOKEN>`.

## Authentication
| Method | Path | Body | Response |
| --- | --- | --- | --- |
| `GET` | `/api/health` | — | `{ status, service, timestamp, ai_mode }` |
| `GET` | `/api/auth/demo-roles` | — | `{ roles: [{ role, label, email, description }] }` |
| `POST` | `/api/auth/login` | `{ email, password }` | `{ token, user }` |
| `GET` | `/api/auth/me` | — | `{ user }` |

## Dashboard
| Method | Path | Query | Response |
| --- | --- | --- | --- |
| `GET` | `/api/dashboard/summary` | `?month=YYYY-MM` | `{ today, period_month, disclaimer, kpis, charts: { attendance_trend, departments, leave_breakdown }, pending_list }` |

## Employees
| Method | Path | Role | Body / Query |
| --- | --- | --- | --- |
| `GET` | `/api/employees/departments` | Any | Returns `{ departments: [{ id, name, code }] }` |
| `GET` | `/api/employees` | Any (employee sees self) | `?search=&department_id=&status=` |
| `GET` | `/api/employees/:id` | Any (employee sees self) | Returns `{ employee }` |
| `POST` | `/api/employees` | `hr` only | `{ employee_code, full_name, email, phone?, department_id?, designation, status?, join_date?, initial_role? }` |
| `PUT` | `/api/employees/:id` | `hr` only | Same updatable fields |
| `DELETE` | `/api/employees/:id` | `hr` only | Returns `{ deleted: true, id }` |

## Attendance
| Method | Path | Role | Body / Query |
| --- | --- | --- | --- |
| `GET` | `/api/attendance` | Any (employee sees self) | `?month=YYYY-MM&date=YYYY-MM-DD&employee_id=` → `{ records, my_today, today }` |
| `POST` | `/api/attendance/check-in` | Any linked employee | `{ notes? }` → `{ record }` |
| `POST` | `/api/attendance/check-out` | Any linked employee | — → `{ record }` |
| `POST` | `/api/attendance/manual` | `hr`, `manager` | `{ employee_id, work_date, check_in?, check_out?, status, notes? }` |

## Leaves
| Method | Path | Role | Body / Query |
| --- | --- | --- | --- |
| `GET` | `/api/leaves/types` | Any | `{ leave_types }` |
| `GET` | `/api/leaves` | Any (employee sees self) | `?status=pending|approved|rejected` |
| `POST` | `/api/leaves` | Any linked employee | `{ leave_type_id, start_date, end_date, reason }` |
| `PATCH` | `/api/leaves/:id/decision` | `manager`, `hr` | `{ status: 'approved' | 'rejected', approver_comment? }` *(approved automatically syncs to `attendance`)* |

## Salary Setup (Strict RBAC)
| Method | Path | Role | Body |
| --- | --- | --- | --- |
| `GET` | `/api/salary` | Any (employee sees self, `can_edit: false`) | `{ salary_structures, can_edit }` |
| `POST` | `/api/salary` | `hr`, `payroll` ONLY (`403` for employee/manager) | `{ employee_id, basic_pay, hra_allowance, other_allowance, pf_deduction, tax_deduction, other_deduction, effective_date }` |

## Payroll Preview & Export
| Method | Path | Role | Query / Body |
| --- | --- | --- | --- |
| `GET` | `/api/payroll/preview` | Any (employee sees self) | `?month=YYYY-MM` → `{ period_month, disclaimer, totals, items }` |
| `POST` | `/api/payroll/runs` | `hr`, `payroll` | `{ period_month }` → saves demo snapshot & payslips |
| `GET` | `/api/payroll/export-csv` | `hr`, `payroll`, `manager` | `?month=YYYY-MM` → downloads CSV |
| `GET` | `/api/payroll/runs` | Any | Last 12 saved demo runs |

## AI Assistant
| Method | Path | Role | Body |
| --- | --- | --- | --- |
| `POST` | `/api/ai/assistant` | Any | `{ question }` → `{ mode, provider_label, answer }` |
