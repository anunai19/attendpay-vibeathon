import { db } from './db.js';
import { buildMonthlyPayrollPreview } from './payroll.js';

function getSnapshotContext() {
  const today = new Date().toISOString().slice(0, 10);
  const currentMonth = today.slice(0, 7);

  const totalEmployees = db.prepare("SELECT COUNT(*) AS cnt FROM employees WHERE status != 'inactive'").get().cnt;
  const todayAtt = db
    .prepare(
      `SELECT status, COUNT(*) AS cnt
       FROM attendance
       WHERE work_date = ?
       GROUP BY status`
    )
    .all(today);
  const pendingLeaves = db.prepare("SELECT COUNT(*) AS cnt FROM leave_requests WHERE status = 'pending'").get().cnt;
  const absentEmployees = db
    .prepare(
      `SELECT e.full_name, e.employee_code, COUNT(*) AS absent_days
       FROM attendance a
       JOIN employees e ON e.id = a.employee_id
       WHERE a.status = 'absent' AND a.work_date LIKE ?
       GROUP BY a.employee_id
       ORDER BY absent_days DESC
       LIMIT 5`
    )
    .all(`${currentMonth}%`);

  const deptBreakdown = db
    .prepare(
      `SELECT d.name AS department, COUNT(e.id) AS headcount
       FROM departments d
       LEFT JOIN employees e ON e.department_id = d.id AND e.status != 'inactive'
       GROUP BY d.id`
    )
    .all();

  const payroll = buildMonthlyPayrollPreview(currentMonth);

  return {
    today,
    currentMonth,
    totalEmployees,
    todayAtt,
    pendingLeaves,
    absentEmployees,
    deptBreakdown,
    payrollTotals: payroll.totals,
    missingSalary: payroll.items.filter((i) => !i.has_salary_setup).map((i) => i.full_name),
  };
}

function formatINR(val) {
  return `₹${Number(val || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
}

function runRuleBasedAssistant(question, ctx) {
  const q = question.toLowerCase();
  const attMap = Object.fromEntries(ctx.todayAtt.map((r) => [r.status, r.cnt]));
  const presentToday = (attMap.present || 0) + (attMap.late || 0);

  if (q.includes('payroll') || q.includes('salary') || q.includes('cost') || q.includes('budget')) {
    const missingLine = ctx.missingSalary.length
      ? `\n- Action needed: Missing salary setup for ${ctx.missingSalary.join(', ')}.`
      : `\n- All ${ctx.totalEmployees} active employees have active salary structures configured.`;
    return {
      mode: 'rule_based_demo',
      provider_label: 'Rule-Based Demo Assistant (set GEMINI_API_KEY for live LLM)',
      answer:
        `Payroll Estimate for ${ctx.currentMonth} (DEMO ONLY, not statutory advice):\n` +
        `- Active employees included: ${ctx.payrollTotals.total_employees}\n` +
        `- Estimated Gross Pay: ${formatINR(ctx.payrollTotals.total_gross)}\n` +
        `- Total Deductions (incl. LOP ${formatINR(ctx.payrollTotals.total_lop)}): ${formatINR(ctx.payrollTotals.total_deductions)}\n` +
        `- Estimated Net Payout: ${formatINR(ctx.payrollTotals.total_net)}` +
        missingLine,
    };
  }

  if (q.includes('leave') || q.includes('pending') || q.includes('approval')) {
    return {
      mode: 'rule_based_demo',
      provider_label: 'Rule-Based Demo Assistant (set GEMINI_API_KEY for live LLM)',
      answer:
        `Leave Queue Summary:\n` +
        `- There are currently ${ctx.pendingLeaves} pending leave request(s) awaiting manager/HR review.\n` +
        `- Approved paid leaves remain paid in payroll preview; approved LOP (unpaid) leaves automatically reduce net pay via the daily-rate LOP formula.\n` +
        `- Tip: Review requests in the Leave module so payroll previews stay accurate before finalizing.`,
    };
  }

  if (q.includes('absent') || q.includes('attendance') || q.includes('late') || q.includes('today')) {
    const absentLine = ctx.absentEmployees.length
      ? ctx.absentEmployees.map((e) => `${e.full_name} (${e.employee_code}): ${e.absent_days} absent day(s)`).join('; ')
      : 'No unplanned absences recorded this month.';
    return {
      mode: 'rule_based_demo',
      provider_label: 'Rule-Based Demo Assistant (set GEMINI_API_KEY for live LLM)',
      answer:
        `Attendance Insights (${ctx.today}):\n` +
        `- Checked-in / Present + Late today: ${presentToday} of ${ctx.totalEmployees} active employees.\n` +
        `- On Approved Leave today: ${attMap.on_leave || 0}\n` +
        `- Monthly absence watch: ${absentLine}\n` +
        `- Recommendation: Follow up with any employee showing repeated absences before running the monthly payroll preview.`,
    };
  }

  if (q.includes('department') || q.includes('headcount') || q.includes('team')) {
    const deptText = ctx.deptBreakdown.map((d) => `${d.department}: ${d.headcount}`).join(', ');
    return {
      mode: 'rule_based_demo',
      provider_label: 'Rule-Based Demo Assistant (set GEMINI_API_KEY for live LLM)',
      answer:
        `Headcount Snapshot:\n` +
        `- Total active employees: ${ctx.totalEmployees}\n` +
        `- By department: ${deptText}.`,
    };
  }

  return {
    mode: 'rule_based_demo',
    provider_label: 'Rule-Based Demo Assistant (set GEMINI_API_KEY for live LLM)',
    answer:
      `Here is a quick HR & Payroll briefing for ${ctx.today}:\n` +
      `- Active headcount: ${ctx.totalEmployees} employees (${presentToday} present/late today, ${attMap.on_leave || 0} on leave).\n` +
      `- Pending leave approvals: ${ctx.pendingLeaves}.\n` +
      `- Estimated ${ctx.currentMonth} Net Payroll (demo): ${formatINR(ctx.payrollTotals.total_net)}.\n\n` +
      `Ask me about "payroll estimate", "pending leaves", "attendance anomalies", or "department headcount".`,
  };
}

export async function askHrAssistant(question, userRole) {
  const ctx = getSnapshotContext();
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const model = process.env.GEMINI_MODEL || 'gemini-2.0-flash';

  if (!apiKey) {
    return runRuleBasedAssistant(question, ctx);
  }

  const systemPrompt = [
    'You are the AttendPay HR & Payroll Insights Assistant for a small company.',
    'Always clearly remind users that payroll estimates are DEMO previews, not statutory tax/legal advice.',
    'Answer concisely using bullet points and only the provided synthetic demo snapshot metrics.',
    `User role: ${userRole}.`,
    `Data snapshot: ${JSON.stringify(ctx)}`,
  ].join('\n');

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [{ text: `${systemPrompt}\n\nUser question: ${question}` }],
          },
        ],
        generationConfig: { temperature: 0.3, maxOutputTokens: 400 },
      }),
    });

    if (!response.ok) {
      throw new Error(`Gemini API HTTP ${response.status}`);
    }
    const data = await response.json();
    const answer = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!answer) throw new Error('Empty AI response');

    return {
      mode: 'gemini_live',
      provider_label: `Gemini API (${model})`,
      answer,
    };
  } catch (err) {
    const fallback = runRuleBasedAssistant(question, ctx);
    return {
      ...fallback,
      provider_label: 'Rule-Based Demo Fallback (Live AI unavailable)',
      warning: err.message,
    };
  }
}
