import { db } from './db.js';

export const DEMO_DISCLAIMER =
  'DEMO PREVIEW ONLY — Calculated from sample attendance and salary rules; not statutory payroll, tax, PF, or legal advice.';

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export function getMonthBounds(periodMonth) {
  const [yStr, mStr] = periodMonth.split('-');
  const year = Number(yStr);
  const month = Number(mStr); // 1-12
  if (!year || !month || month < 1 || month > 12) {
    throw new Error('Invalid period_month format. Expected YYYY-MM.');
  }
  const start = `${year}-${String(month).padStart(2, '0')}-01`;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const end = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

  // Count weekday working days in the month (Mon-Fri)
  let workingDays = 0;
  for (let d = 1; d <= lastDay; d++) {
    const dow = new Date(Date.UTC(year, month - 1, d)).getUTCDay();
    if (dow !== 0 && dow !== 6) workingDays++;
  }
  return { start, end, workingDays: Math.max(workingDays, 1) };
}

export function getActiveSalaryStructure(employeeId, asOfDate) {
  return db
    .prepare(
      `SELECT * FROM salary_structures
       WHERE employee_id = ? AND effective_date <= ?
       ORDER BY effective_date DESC, id DESC
       LIMIT 1`
    )
    .get(employeeId, asOfDate);
}

export function calculateEmployeePayrollPreview(employee, periodMonth) {
  const { start, end, workingDays } = getMonthBounds(periodMonth);
  const salary =
    getActiveSalaryStructure(employee.id, end) ||
    db
      .prepare('SELECT * FROM salary_structures WHERE employee_id = ? ORDER BY effective_date DESC LIMIT 1')
      .get(employee.id);

  if (!salary) {
    return {
      employee_id: employee.id,
      employee_code: employee.employee_code,
      full_name: employee.full_name,
      department_name: employee.department_name || 'Unassigned',
      designation: employee.designation,
      period_month: periodMonth,
      working_days: workingDays,
      present_days: 0,
      paid_leave_days: 0,
      unpaid_leave_days: 0,
      absent_days: 0,
      basic_pay: 0,
      hra_allowance: 0,
      other_allowance: 0,
      allowances: 0,
      gross_pay: 0,
      pf_deduction: 0,
      tax_deduction: 0,
      other_deduction: 0,
      deductions: 0,
      attendance_lop_deduction: 0,
      deduction_reasons: [],
      net_pay: 0,
      has_salary_setup: false,
      is_demo: true,
    };
  }

  // Gather detailed attendance rows in the period for both counts and itemized reasons
  const detailedAtt = db
    .prepare(
      `SELECT work_date, check_in, check_out, status, notes
       FROM attendance
       WHERE employee_id = ? AND work_date BETWEEN ? AND ?
       ORDER BY work_date ASC`
    )
    .all(employee.id, start, end);

  const counts = {};
  for (const row of detailedAtt) {
    counts[row.status] = (counts[row.status] || 0) + 1;
  }
  const presentDays = (counts.present || 0) + (counts.late || 0) + (counts.half_day || 0) * 0.5;
  const halfDayAbsence = (counts.half_day || 0) * 0.5;
  const recordedAbsentDays = (counts.absent || 0) + halfDayAbsence;

  // Gather approved leave overlapping this month
  const approvedLeaves = db
    .prepare(
      `SELECT lr.start_date, lr.end_date, lr.total_days, lr.reason, lt.is_paid, lt.name AS leave_type_name
       FROM leave_requests lr
       JOIN leave_types lt ON lt.id = lr.leave_type_id
       WHERE lr.employee_id = ?
         AND lr.status = 'approved'
         AND lr.start_date <= ?
         AND lr.end_date >= ?`
    )
    .all(employee.id, end, start);

  let paidLeaveDays = 0;
  let unpaidLeaveDays = 0;
  for (const lr of approvedLeaves) {
    if (lr.is_paid) {
      paidLeaveDays += Number(lr.total_days);
    } else {
      unpaidLeaveDays += Number(lr.total_days);
    }
  }

  const basicPay = round2(salary.basic_pay);
  const hra = round2(salary.hra_allowance);
  const otherAllowance = round2(salary.other_allowance);
  const allowances = round2(hra + otherAllowance);
  const grossPay = round2(basicPay + allowances);

  const pf = round2(salary.pf_deduction);
  const tax = round2(salary.tax_deduction);
  const otherDed = round2(salary.other_deduction);
  const fixedDeductions = round2(pf + tax + otherDed);

  // Consistent LOP deduction formula: daily rate * (unpaid approved leave + recorded absences)
  const dailyRate = grossPay / workingDays;
  const lopDays = round2(unpaidLeaveDays + recordedAbsentDays);
  const attendanceLopDeduction = round2(Math.min(grossPay, dailyRate * lopDays));
  const totalDeductions = round2(fixedDeductions + attendanceLopDeduction);
  const netPay = round2(Math.max(0, grossPay - totalDeductions));

  // Itemized LOP deduction reasons by date
  const deductionReasons = [];
  for (const row of detailedAtt) {
    if (row.status === 'absent') {
      deductionReasons.push({
        date: row.work_date,
        type: 'absent',
        days: 1,
        amount: round2(dailyRate * 1),
        reason: row.notes || 'Unplanned absence (1.0 day LOP)',
      });
    } else if (row.status === 'half_day') {
      deductionReasons.push({
        date: row.work_date,
        type: 'half_day',
        days: 0.5,
        amount: round2(dailyRate * 0.5),
        reason: row.notes || 'Half-day shift (< 4h worked, 0.5 day LOP)',
      });
    }
  }
  for (const lr of approvedLeaves) {
    if (!lr.is_paid) {
      deductionReasons.push({
        date: lr.start_date === lr.end_date ? lr.start_date : `${lr.start_date} → ${lr.end_date}`,
        type: 'unpaid_leave',
        days: Number(lr.total_days),
        amount: round2(dailyRate * Number(lr.total_days)),
        reason: `Approved ${lr.leave_type_name}${lr.reason ? `: ${lr.reason}` : ''}`,
      });
    }
  }

  return {
    employee_id: employee.id,
    employee_code: employee.employee_code,
    full_name: employee.full_name,
    department_name: employee.department_name || 'Unassigned',
    designation: employee.designation,
    effective_date: salary.effective_date,
    period_month: periodMonth,
    working_days: workingDays,
    present_days: round2(presentDays),
    paid_leave_days: round2(paidLeaveDays),
    unpaid_leave_days: round2(unpaidLeaveDays),
    absent_days: round2(recordedAbsentDays),
    basic_pay: basicPay,
    hra_allowance: hra,
    other_allowance: otherAllowance,
    allowances,
    gross_pay: grossPay,
    pf_deduction: pf,
    tax_deduction: tax,
    other_deduction: otherDed,
    fixed_deductions: fixedDeductions,
    attendance_lop_deduction: attendanceLopDeduction,
    deduction_reasons: deductionReasons,
    deductions: totalDeductions,
    net_pay: netPay,
    has_salary_setup: true,
    is_demo: true,
  };
}

export function buildMonthlyPayrollPreview(periodMonth) {
  const employees = db
    .prepare(
      `SELECT e.*, d.name AS department_name
       FROM employees e
       LEFT JOIN departments d ON d.id = e.department_id
       WHERE e.status != 'inactive'
       ORDER BY e.employee_code ASC`
    )
    .all();

  const items = employees.map((emp) => calculateEmployeePayrollPreview(emp, periodMonth));
  const totals = items.reduce(
    (acc, item) => {
      acc.total_employees += 1;
      acc.total_gross = round2(acc.total_gross + item.gross_pay);
      acc.total_deductions = round2(acc.total_deductions + item.deductions);
      acc.total_lop = round2(acc.total_lop + item.attendance_lop_deduction);
      acc.total_net = round2(acc.total_net + item.net_pay);
      return acc;
    },
    { total_employees: 0, total_gross: 0, total_deductions: 0, total_lop: 0, total_net: 0 }
  );

  return {
    period_month: periodMonth,
    disclaimer: DEMO_DISCLAIMER,
    totals,
    items,
  };
}
