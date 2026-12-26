import React, { useEffect, useState } from 'react';
import { Download, FileText, AlertTriangle, Printer, X, CheckCircle2 } from 'lucide-react';
import { apiRequest, formatINR, getCurrentMonth, downloadPayrollCsv } from '../api.js';

export default function PayrollView({ user }) {
  const canRun = ['hr', 'payroll'].includes(user.role);
  const canExport = ['hr', 'payroll', 'manager'].includes(user.role);
  const [month, setMonth] = useState(getCurrentMonth());
  const [preview, setPreview] = useState(null);
  const [selectedSlip, setSelectedSlip] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  async function loadPreview() {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest(`/payroll/preview?month=${month}`);
      setPreview(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadPreview();
  }, [month]);

  async function handleSaveSnapshot() {
    setError('');
    setSuccess('');
    try {
      await apiRequest('/payroll/runs', {
        method: 'POST',
        body: JSON.stringify({ period_month: month }),
      });
      setSuccess(`Saved demo payroll snapshot for ${month}.`);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleExportCsv() {
    setError('');
    try {
      await downloadPayrollCsv(month);
    } catch (err) {
      setError(err.message);
    }
  }

  function downloadHtmlPayslip(slip) {
    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>DEMO Payslip — ${slip.employee_code} — ${slip.period_month}</title>
  <style>
    body { font-family: Arial, sans-serif; color: #0f172a; max-width: 720px; margin: 32px auto; padding: 24px; border: 1px solid #cbd5e1; border-radius: 10px; }
    .banner { background: #fffbeb; color: #92400e; border: 1px solid #fde68a; padding: 10px 14px; border-radius: 6px; font-size: 13px; margin-bottom: 18px; }
    .row { display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 1px dashed #cbd5e1; }
    .total { display: flex; justify-content: space-between; padding-top: 14px; font-size: 18px; font-weight: bold; color: #4338ca; }
  </style>
</head>
<body>
  <h2>AttendPay — Sample Payslip (${slip.period_month})</h2>
  <div class="banner"><strong>DEMO ONLY:</strong> ${preview?.disclaimer || 'Not statutory payroll, tax, or legal advice.'}</div>
  <p><strong>Employee:</strong> ${slip.full_name} (${slip.employee_code})<br/>
     <strong>Department:</strong> ${slip.department_name} • <strong>Designation:</strong> ${slip.designation}<br/>
     <strong>Working Days:</strong> ${slip.working_days} | <strong>Present:</strong> ${slip.present_days} | <strong>Paid Leave:</strong> ${slip.paid_leave_days} | <strong>Unpaid Leave (LOP):</strong> ${slip.unpaid_leave_days} | <strong>Absent:</strong> ${slip.absent_days}</p>
  <h3>Earnings</h3>
  <div class="row"><span>Basic Pay</span><span>₹${slip.basic_pay}</span></div>
  <div class="row"><span>HRA Allowance</span><span>₹${slip.hra_allowance}</span></div>
  <div class="row"><span>Other Allowance</span><span>₹${slip.other_allowance}</span></div>
  <div class="row"><strong>Gross Pay</strong><strong>₹${slip.gross_pay}</strong></div>
  <h3>Deductions</h3>
  <div class="row"><span>PF Deduction</span><span>₹${slip.pf_deduction}</span></div>
  <div class="row"><span>Tax Deduction</span><span>₹${slip.tax_deduction}</span></div>
  <div class="row"><span>Other Deduction</span><span>₹${slip.other_deduction}</span></div>
  <div class="row"><span>Attendance / Unpaid Leave LOP</span><span>₹${slip.attendance_lop_deduction}</span></div>
  <div class="row"><strong>Total Deductions</strong><strong>₹${slip.deductions}</strong></div>
  ${(slip.deduction_reasons && slip.deduction_reasons.length > 0)
    ? `<h3>Itemized LOP Deduction Reasons</h3>` +
      slip.deduction_reasons.map((r) => `<div class="row"><span><strong>${r.date}</strong> — ${r.reason} (${r.days}d)</span><span>-₹${r.amount}</span></div>`).join('')
    : `<p style="font-size:12px;color:#475569;margin-top:12px;">No attendance or unpaid leave LOP deductions for this month.</p>`}
  <div class="total"><span>Estimated Net Pay (DEMO)</span><span>₹${slip.net_pay}</span></div>
</body>
</html>`;
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `payslip-demo-${slip.employee_code}-${slip.period_month}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <>
      <div className="banner banner-demo">
        <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <AlertTriangle size={16} />
          <strong>DEMO PAYROLL PREVIEW:</strong>{' '}
          {preview?.disclaimer || 'Not statutory payroll, tax, or legal advice.'}
        </span>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Monthly Payroll Preview ({month})</h3>
            <p className="page-subtitle">Automatically factors in active salary setup, absences, and approved paid/unpaid leave.</p>
          </div>
          <div className="toolbar">
            <input
              className="input"
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              style={{ width: 165 }}
            />
            {canExport && (
              <button className="btn btn-secondary" onClick={handleExportCsv}>
                <Download size={16} /> Export CSV
              </button>
            )}
            {canRun && (
              <button className="btn btn-primary" onClick={handleSaveSnapshot}>
                <CheckCircle2 size={16} /> Save Demo Snapshot
              </button>
            )}
          </div>
        </div>

        {error && <div className="banner banner-error" style={{ marginBottom: '0.9rem' }}>{error}</div>}
        {success && <div className="banner banner-success" style={{ marginBottom: '0.9rem' }}>{success}</div>}

        {preview && (
          <div className="kpi-grid" style={{ marginBottom: '1.15rem' }}>
            <div className="kpi-card" style={{ boxShadow: 'none', background: '#f8fafc' }}>
              <div>
                <div className="kpi-label">Employees Included</div>
                <div className="kpi-value">{preview.totals.total_employees}</div>
              </div>
            </div>
            <div className="kpi-card" style={{ boxShadow: 'none', background: '#f8fafc' }}>
              <div>
                <div className="kpi-label">Total Gross Pay</div>
                <div className="kpi-value">{formatINR(preview.totals.total_gross)}</div>
              </div>
            </div>
            <div className="kpi-card" style={{ boxShadow: 'none', background: '#f8fafc' }}>
              <div>
                <div className="kpi-label">Total Deductions (incl. LOP)</div>
                <div className="kpi-value">{formatINR(preview.totals.total_deductions)}</div>
                <div className="kpi-meta">LOP share: {formatINR(preview.totals.total_lop)}</div>
              </div>
            </div>
            <div className="kpi-card" style={{ boxShadow: 'none', background: '#eef2ff', borderColor: '#c7d2fe' }}>
              <div>
                <div className="kpi-label">Estimated Net Pay (DEMO)</div>
                <div className="kpi-value" style={{ color: '#4338ca' }}>{formatINR(preview.totals.total_net)}</div>
              </div>
            </div>
          </div>
        )}

        {loading ? (
          <div className="loading-state">Calculating payroll preview...</div>
        ) : !preview?.items?.length ? (
          <div className="empty-state">No payroll preview records available.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Attendance / Leave</th>
                  <th>Gross Pay</th>
                  <th>Fixed Ded.</th>
                  <th>LOP Ded.</th>
                  <th>Net Pay (DEMO)</th>
                  <th>Payslip</th>
                </tr>
              </thead>
              <tbody>
                {preview.items.map((item) => (
                  <tr key={item.employee_id}>
                    <td>
                      <strong>{item.full_name}</strong>
                      <div style={{ fontSize: '0.75rem', color: '#64748b' }}>{item.employee_code} • {item.department_name}</div>
                    </td>
                    <td style={{ fontSize: '0.82rem' }}>
                      Present: {item.present_days}/{item.working_days}
                      <div style={{ color: '#64748b', fontSize: '0.74rem' }}>
                        Paid Leave: {item.paid_leave_days} • LOP: {item.unpaid_leave_days} • Absent: {item.absent_days}
                      </div>
                    </td>
                    <td>{formatINR(item.gross_pay)}</td>
                    <td>{formatINR(item.fixed_deductions)}</td>
                    <td>
                      <div>{formatINR(item.attendance_lop_deduction)}</div>
                      {item.deduction_reasons?.length > 0 && (
                        <div style={{ fontSize: '0.72rem', color: '#b45309', fontWeight: 600 }}>
                          {item.deduction_reasons.length} reason(s)
                        </div>
                      )}
                    </td>
                    <td><strong style={{ color: '#4338ca' }}>{formatINR(item.net_pay)}</strong></td>
                    <td>
                      <button className="btn btn-secondary btn-sm" onClick={() => setSelectedSlip(item)}>
                        <FileText size={14} /> View Slip
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selectedSlip && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal">
            <div className="modal-header">
              <h3 className="card-title">Sample Payslip (DEMO) — {selectedSlip.period_month}</h3>
              <button className="btn btn-secondary btn-sm" onClick={() => setSelectedSlip(null)}><X size={16} /></button>
            </div>
            <div className="payslip-box">
              <div className="banner banner-demo" style={{ marginBottom: '0.9rem', fontSize: '0.78rem' }}>
                DEMO PAYSLIP ONLY — Not statutory tax or payroll advice.
              </div>
              <div style={{ marginBottom: '0.9rem' }}>
                <strong>{selectedSlip.full_name}</strong> ({selectedSlip.employee_code})
                <div style={{ fontSize: '0.82rem', color: '#475569' }}>
                  {selectedSlip.department_name} • {selectedSlip.designation}
                </div>
                <div style={{ fontSize: '0.8rem', color: '#64748b', marginTop: '0.25rem' }}>
                  Working Days: {selectedSlip.working_days} | Present: {selectedSlip.present_days} | Paid Leave: {selectedSlip.paid_leave_days} | Unpaid Leave (LOP): {selectedSlip.unpaid_leave_days} | Absent: {selectedSlip.absent_days}
                </div>
              </div>
              <div className="payslip-row"><span>Basic Pay</span><span>{formatINR(selectedSlip.basic_pay)}</span></div>
              <div className="payslip-row"><span>HRA Allowance</span><span>{formatINR(selectedSlip.hra_allowance)}</span></div>
              <div className="payslip-row"><span>Other Allowance</span><span>{formatINR(selectedSlip.other_allowance)}</span></div>
              <div className="payslip-row"><strong>Gross Pay</strong><strong>{formatINR(selectedSlip.gross_pay)}</strong></div>
              <div className="payslip-row"><span>PF Deduction</span><span>-{formatINR(selectedSlip.pf_deduction)}</span></div>
              <div className="payslip-row"><span>Tax Deduction</span><span>-{formatINR(selectedSlip.tax_deduction)}</span></div>
              <div className="payslip-row"><span>Other Deduction</span><span>-{formatINR(selectedSlip.other_deduction)}</span></div>
              <div className="payslip-row"><span>Attendance / Unpaid Leave LOP</span><span>-{formatINR(selectedSlip.attendance_lop_deduction)}</span></div>
              <div className="payslip-total">
                <span>Estimated Net Pay (DEMO)</span>
                <span>{formatINR(selectedSlip.net_pay)}</span>
              </div>
              <div style={{ marginTop: '1rem', borderTop: '1px solid #e2e8f0', paddingTop: '0.75rem' }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginBottom: '0.4rem' }}>
                  Itemized LOP Deduction Reasons (by date)
                </div>
                {selectedSlip.deduction_reasons?.length > 0 ? (
                  selectedSlip.deduction_reasons.map((r, idx) => (
                    <div key={`${r.date}-${idx}`} className="payslip-row" style={{ fontSize: '0.8rem', gap: '0.75rem' }}>
                      <span>
                        <strong>{r.date}</strong> — {r.reason} <span style={{ color: '#64748b' }}>({r.days} day)</span>
                      </span>
                      <span style={{ color: '#dc2626', fontWeight: 600 }}>-{formatINR(r.amount)}</span>
                    </div>
                  ))
                ) : (
                  <div style={{ fontSize: '0.8rem', color: '#64748b' }}>
                    No attendance or unpaid leave LOP deductions for this month.
                  </div>
                )}
              </div>
            </div>
            <div className="toolbar" style={{ justifyContent: 'flex-end', marginTop: '1rem' }}>
              <button className="btn btn-secondary" onClick={() => window.print()}>
                <Printer size={16} /> Print
              </button>
              <button className="btn btn-primary" onClick={() => downloadHtmlPayslip(selectedSlip)}>
                <Download size={16} /> Download Sample Payslip
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
