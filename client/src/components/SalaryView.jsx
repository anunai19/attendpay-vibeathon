import React, { useEffect, useState } from 'react';
import { Lock, Plus, X } from 'lucide-react';
import { apiRequest, formatINR } from '../api.js';

export default function SalaryView({ user }) {
  const [structures, setStructures] = useState([]);
  const [canEdit, setCanEdit] = useState(false);
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [modalOpen, setModalOpen] = useState(false);

  const [form, setForm] = useState({
    employee_id: '',
    basic_pay: 40000,
    hra_allowance: 16000,
    other_allowance: 6000,
    pf_deduction: 4800,
    tax_deduction: 2000,
    other_deduction: 500,
    effective_date: new Date().toISOString().slice(0, 10),
  });

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest('/salary');
      setStructures(res.salary_structures || []);
      setCanEdit(Boolean(res.can_edit));
      if (res.can_edit) {
        const empRes = await apiRequest('/employees');
        setEmployees(empRes.employees || []);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  function openSetup(existing = null) {
    if (existing) {
      setForm({
        employee_id: existing.employee_id,
        basic_pay: existing.basic_pay,
        hra_allowance: existing.hra_allowance,
        other_allowance: existing.other_allowance,
        pf_deduction: existing.pf_deduction,
        tax_deduction: existing.tax_deduction,
        other_deduction: existing.other_deduction,
        effective_date: new Date().toISOString().slice(0, 10),
      });
    } else {
      setForm({
        employee_id: employees[0]?.id || '',
        basic_pay: 40000,
        hra_allowance: 16000,
        other_allowance: 6000,
        pf_deduction: 4800,
        tax_deduction: 2000,
        other_deduction: 500,
        effective_date: new Date().toISOString().slice(0, 10),
      });
    }
    setModalOpen(true);
    setError('');
    setSuccess('');
  }

  async function handleSave(e) {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/salary', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setModalOpen(false);
      setSuccess('Salary structure saved with effective date.');
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h3 className="card-title">Salary Setup</h3>
          <p className="page-subtitle">
            Basic pay, allowances, deductions, and effective date. Demo values in INR.
          </p>
        </div>
        {canEdit ? (
          <button className="btn btn-primary" onClick={() => openSetup(null)}>
            <Plus size={16} /> Update Salary Setup
          </button>
        ) : (
          <span className="badge badge-neutral" style={{ gap: '0.35rem', padding: '0.45rem 0.75rem' }}>
            <Lock size={13} /> Read-Only ({user.role})
          </span>
        )}
      </div>

      {!canEdit && (
        <div className="banner banner-info" style={{ marginBottom: '0.9rem' }}>
          Only HR Admin and Payroll Officer roles can modify salary settings. Server-side RBAC enforces this restriction.
        </div>
      )}
      {error && <div className="banner banner-error" style={{ marginBottom: '0.9rem' }}>{error}</div>}
      {success && <div className="banner banner-success" style={{ marginBottom: '0.9rem' }}>{success}</div>}

      {loading ? (
        <div className="loading-state">Loading salary structures...</div>
      ) : structures.length === 0 ? (
        <div className="empty-state">No salary structures configured yet.</div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Employee</th>
                <th>Basic Pay</th>
                <th>Allowances (HRA + Other)</th>
                <th>Gross Pay</th>
                <th>Fixed Deductions</th>
                <th>Effective Date</th>
                {canEdit && <th>Action</th>}
              </tr>
            </thead>
            <tbody>
              {structures.map((s) => {
                const gross = Number(s.basic_pay) + Number(s.hra_allowance) + Number(s.other_allowance);
                const ded = Number(s.pf_deduction) + Number(s.tax_deduction) + Number(s.other_deduction);
                return (
                  <tr key={s.id}>
                    <td>
                      <strong>{s.full_name}</strong>
                      <div style={{ fontSize: '0.75rem', color: '#64748b' }}>{s.employee_code} • {s.designation}</div>
                    </td>
                    <td>{formatINR(s.basic_pay)}</td>
                    <td>{formatINR(Number(s.hra_allowance) + Number(s.other_allowance))}</td>
                    <td><strong>{formatINR(gross)}</strong></td>
                    <td>{formatINR(ded)}</td>
                    <td>{s.effective_date}</td>
                    {canEdit && (
                      <td>
                        <button className="btn btn-secondary btn-sm" onClick={() => openSetup(s)}>
                          Revise
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {modalOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal">
            <div className="modal-header">
              <h3 className="card-title">Configure Salary Structure</h3>
              <button className="btn btn-secondary btn-sm" onClick={() => setModalOpen(false)}><X size={16} /></button>
            </div>
            <form onSubmit={handleSave} className="form-grid">
              <div className="field span-2">
                <label>Employee *</label>
                <select
                  className="select"
                  required
                  value={form.employee_id}
                  onChange={(e) => setForm({ ...form, employee_id: e.target.value })}
                >
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>{emp.employee_code} — {emp.full_name}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Basic Pay (₹) *</label>
                <input className="input" type="number" min="0" required value={form.basic_pay} onChange={(e) => setForm({ ...form, basic_pay: e.target.value })} />
              </div>
              <div className="field">
                <label>Effective Date *</label>
                <input className="input" type="date" required value={form.effective_date} onChange={(e) => setForm({ ...form, effective_date: e.target.value })} />
              </div>
              <div className="field">
                <label>HRA Allowance (₹)</label>
                <input className="input" type="number" min="0" value={form.hra_allowance} onChange={(e) => setForm({ ...form, hra_allowance: e.target.value })} />
              </div>
              <div className="field">
                <label>Other Allowance (₹)</label>
                <input className="input" type="number" min="0" value={form.other_allowance} onChange={(e) => setForm({ ...form, other_allowance: e.target.value })} />
              </div>
              <div className="field">
                <label>PF Deduction (₹)</label>
                <input className="input" type="number" min="0" value={form.pf_deduction} onChange={(e) => setForm({ ...form, pf_deduction: e.target.value })} />
              </div>
              <div className="field">
                <label>Tax Deduction (₹)</label>
                <input className="input" type="number" min="0" value={form.tax_deduction} onChange={(e) => setForm({ ...form, tax_deduction: e.target.value })} />
              </div>
              <div className="field span-2">
                <label>Other Deduction (₹)</label>
                <input className="input" type="number" min="0" value={form.other_deduction} onChange={(e) => setForm({ ...form, other_deduction: e.target.value })} />
              </div>
              <div className="span-2 toolbar" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save Salary Structure</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
