import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

// Use an isolated temporary SQLite database for automated tests
const tmpDb = path.join(os.tmpdir(), `attendpay-test-${Date.now()}.db`);
process.env.DATABASE_PATH = tmpDb;
process.env.NODE_ENV = 'test';
process.env.SEED_DEMO_DATA = 'true';

const { app } = await import('../index.js');

const server = await new Promise((resolve) => {
  const s = app.listen(0, () => resolve(s));
});
const port = server.address().port;
const base = `http://127.0.0.1:${port}/api`;

async function req(method, urlPath, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${base}${urlPath}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function login(email, password) {
  const res = await req('POST', '/auth/login', { email, password });
  assert.equal(res.status, 200, `Login failed for ${email}`);
  return res.data;
}

const results = [];
async function test(name, fn) {
  await fn();
  results.push(`PASS: ${name}`);
  console.log(`PASS: ${name}`);
}

try {
  const hr = await login('ananya.rao@attendpay.demo', 'DemoHR@2026');
  const mgr = await login('vikram.mehta@attendpay.demo', 'DemoMgr@2026');
  const pay = await login('priya.sharma@attendpay.demo', 'DemoPay@2026');
  const emp = await login('rohan.kulkarni@attendpay.demo', 'DemoEmp@2026');

  // Acceptance Criterion 1: Employee can view own details but cannot edit payroll settings
  await test('AC1: Employee views own details & salary, blocked from editing salary setup', async () => {
    const ownProfile = await req('GET', '/employees', null, emp.token);
    assert.equal(ownProfile.status, 200);
    assert.equal(ownProfile.data.employees.length, 1);
    assert.equal(ownProfile.data.employees[0].email, 'rohan.kulkarni@attendpay.demo');

    const ownSalary = await req('GET', '/salary', null, emp.token);
    assert.equal(ownSalary.status, 200);
    assert.equal(ownSalary.data.can_edit, false);

    const editAttempt = await req(
      'POST',
      '/salary',
      { employee_id: emp.user.employee_id, basic_pay: 999999, effective_date: '2026-12-01' },
      emp.token
    );
    assert.equal(editAttempt.status, 403, 'Employee must receive 403 when editing salary');
  });

  // Acceptance Criterion 2: Leave moves through pending/approved/rejected states
  await test('AC2: Leave transitions pending -> approved and pending -> rejected', async () => {
    const types = await req('GET', '/leaves/types', null, emp.token);
    const clType = types.data.leave_types.find((t) => t.code === 'CL');
    const lopType = types.data.leave_types.find((t) => t.code === 'LOP');

    const pendingReq1 = await req(
      'POST',
      '/leaves',
      { leave_type_id: clType.id, start_date: '2026-12-28', end_date: '2026-12-29', reason: 'Year-end travel' },
      emp.token
    );
    assert.equal(pendingReq1.status, 201);
    assert.equal(pendingReq1.data.leave_request.status, 'pending');

    const approvedRes = await req(
      'PATCH',
      `/leaves/${pendingReq1.data.leave_request.id}/decision`,
      { status: 'approved', approver_comment: 'Approved by manager' },
      mgr.token
    );
    assert.equal(approvedRes.status, 200);
    assert.equal(approvedRes.data.leave_request.status, 'approved');

    const pendingReq2 = await req(
      'POST',
      '/leaves',
      { leave_type_id: lopType.id, start_date: '2026-12-30', end_date: '2026-12-30', reason: 'Test reject' },
      emp.token
    );
    const rejectedRes = await req(
      'PATCH',
      `/leaves/${pendingReq2.data.leave_request.id}/decision`,
      { status: 'rejected', approver_comment: 'Release freeze' },
      hr.token
    );
    assert.equal(rejectedRes.status, 200);
    assert.equal(rejectedRes.data.leave_request.status, 'rejected');
  });

  // Acceptance Criterion 3: Approved leave is reflected in attendance
  await test('AC3: Approved leave automatically syncs to attendance table', async () => {
    const attRes = await req('GET', '/attendance?month=2026-12', null, emp.token);
    assert.equal(attRes.status, 200);
    const synced = attRes.data.records.find((r) => r.work_date === '2026-12-28' && r.source === 'leave_sync');
    assert.ok(synced, 'Approved leave date 2026-12-28 should exist in attendance as leave_sync');
    assert.equal(synced.status, 'on_leave');
  });

  // Acceptance Criterion 4: Salary totals calculate consistently
  await test('AC4: Payroll totals match sum of individual employee calculations', async () => {
    const preview = await req('GET', '/payroll/preview?month=2026-12', null, pay.token);
    assert.equal(preview.status, 200);
    const sumGross = Math.round(preview.data.items.reduce((s, i) => s + i.gross_pay, 0) * 100) / 100;
    const sumNet = Math.round(preview.data.items.reduce((s, i) => s + i.net_pay, 0) * 100) / 100;
    assert.equal(preview.data.totals.total_gross, sumGross);
    assert.equal(preview.data.totals.total_net, sumNet);
    for (const item of preview.data.items) {
      const expectedNet = Math.max(0, Math.round((item.gross_pay - item.deductions) * 100) / 100);
      assert.equal(item.net_pay, expectedNet, `Net pay mismatch for ${item.employee_code}`);
    }
  });

  // Acceptance Criterion 5: Payroll preview is labelled demo, not statutory advice
  await test('AC5: Payroll preview clearly carries DEMO disclaimer', async () => {
    const preview = await req('GET', '/payroll/preview?month=2026-12', null, hr.token);
    assert.match(preview.data.disclaimer, /DEMO/i);
    assert.match(preview.data.disclaimer, /not statutory/i);
  });

  // Bonus: AI assistant works in rule-based demo fallback mode
  await test('AI Assistant returns live-grounded rule-based demo summary', async () => {
    const aiRes = await req('POST', '/ai/assistant', { question: 'What is our estimated payroll cost?' }, hr.token);
    assert.equal(aiRes.status, 200);
    assert.match(aiRes.data.provider_label, /Rule-Based Demo/i);
    assert.match(aiRes.data.answer, /Payroll Estimate/i);
  });

  console.log(`\nALL ${results.length} ACCEPTANCE TESTS PASSED.`);
} finally {
  server.close();
  for (const suffix of ['', '-shm', '-wal']) {
    if (fs.existsSync(tmpDb + suffix)) fs.unlinkSync(tmpDb + suffix);
  }
}
