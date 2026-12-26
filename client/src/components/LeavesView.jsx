import React, { useEffect, useState } from 'react';
import { Plus, Check, X } from 'lucide-react';
import { apiRequest } from '../api.js';

export default function LeavesView({ user }) {
  const canApprove = ['manager', 'hr'].includes(user.role);
  const [requests, setRequests] = useState([]);
  const [types, setTypes] = useState([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [applyOpen, setApplyOpen] = useState(false);

  const today = new Date().toISOString().slice(0, 10);
  const [form, setForm] = useState({
    leave_type_id: '',
    start_date: today,
    end_date: today,
    reason: '',
  });

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      const qs = statusFilter ? `?status=${statusFilter}` : '';
      const [reqRes, typeRes] = await Promise.all([
        apiRequest(`/leaves${qs}`),
        apiRequest('/leaves/types'),
      ]);
      setRequests(reqRes.leave_requests || []);
      setTypes(typeRes.leave_types || []);
      if (!form.leave_type_id && typeRes.leave_types?.length) {
        setForm((prev) => ({ ...prev, leave_type_id: typeRes.leave_types[0].id }));
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [statusFilter]);

  async function handleApply(e) {
    e.preventDefault();
    setError('');
    setSuccess('');
    try {
      await apiRequest('/leaves', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setApplyOpen(false);
      setForm((prev) => ({ ...prev, reason: '' }));
      setSuccess('Leave request submitted with status: pending.');
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDecision(lr, status) {
    const comment = window.prompt(
      `${status === 'approved' ? 'Approve' : 'Reject'} leave for ${lr.full_name} (${lr.start_date} to ${lr.end_date})?\nOptional comment:`,
      status === 'approved' ? 'Approved.' : 'Unable to approve for requested dates.'
    );
    if (comment === null) return;
    setError('');
    setSuccess('');
    try {
      await apiRequest(`/leaves/${lr.id}/decision`, {
        method: 'PATCH',
        body: JSON.stringify({ status, approver_comment: comment }),
      });
      setSuccess(
        status === 'approved'
          ? `Approved leave for ${lr.full_name}. Attendance synced automatically.`
          : `Rejected leave request for ${lr.full_name}.`
      );
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  const badgeClass = (status) => {
    if (status === 'approved') return 'badge badge-success';
    if (status === 'pending') return 'badge badge-warning';
    return 'badge badge-danger';
  };

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h3 className="card-title">Leave Requests &amp; Approvals</h3>
          <p className="page-subtitle">
            Approved leaves automatically sync to attendance logs and reflect in monthly payroll previews.
          </p>
        </div>
        <div className="toolbar">
          <select className="select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={{ width: 150 }}>
            <option value="">All Statuses</option>
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
          </select>
          <button className="btn btn-primary" onClick={() => setApplyOpen(true)}>
            <Plus size={16} /> Apply Leave
          </button>
        </div>
      </div>

      {error && <div className="banner banner-error" style={{ marginBottom: '0.9rem' }}>{error}</div>}
      {success && <div className="banner banner-success" style={{ marginBottom: '0.9rem' }}>{success}</div>}

      {loading ? (
        <div className="loading-state">Loading leave requests...</div>
      ) : requests.length === 0 ? (
        <div className="empty-state">No leave requests found.</div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Employee</th>
                <th>Leave Type</th>
                <th>Date Range</th>
                <th>Days</th>
                <th>Reason</th>
                <th>Status</th>
                <th>Decision Note</th>
                {canApprove && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {requests.map((lr) => (
                <tr key={lr.id}>
                  <td>
                    <strong>{lr.full_name}</strong>
                    <div style={{ fontSize: '0.75rem', color: '#64748b' }}>{lr.employee_code}</div>
                  </td>
                  <td>
                    <span className="badge badge-info">{lr.leave_type_code}</span>{' '}
                    <span style={{ fontSize: '0.8rem', color: '#475569' }}>{lr.is_paid ? 'Paid' : 'Unpaid (LOP)'}</span>
                  </td>
                  <td>{lr.start_date} → {lr.end_date}</td>
                  <td>{lr.total_days}</td>
                  <td>{lr.reason}</td>
                  <td><span className={badgeClass(lr.status)}>{lr.status}</span></td>
                  <td>
                    {lr.approver_comment ? (
                      <div>
                        <div style={{ fontSize: '0.82rem' }}>{lr.approver_comment}</div>
                        {lr.approver_name && <div style={{ fontSize: '0.72rem', color: '#64748b' }}>by {lr.approver_name}</div>}
                      </div>
                    ) : '—'}
                  </td>
                  {canApprove && (
                    <td>
                      {lr.status === 'pending' ? (
                        <div className="toolbar">
                          <button className="btn btn-success btn-sm" onClick={() => handleDecision(lr, 'approved')}>
                            <Check size={14} /> Approve
                          </button>
                          <button className="btn btn-danger btn-sm" onClick={() => handleDecision(lr, 'rejected')}>
                            <X size={14} /> Reject
                          </button>
                        </div>
                      ) : (
                        <span style={{ fontSize: '0.78rem', color: '#94a3b8' }}>Completed</span>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {applyOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal">
            <div className="modal-header">
              <h3 className="card-title">Submit Leave Request</h3>
              <button className="btn btn-secondary btn-sm" onClick={() => setApplyOpen(false)}><X size={16} /></button>
            </div>
            <form onSubmit={handleApply} className="form-grid">
              <div className="field span-2">
                <label>Leave Type *</label>
                <select
                  className="select"
                  required
                  value={form.leave_type_id}
                  onChange={(e) => setForm({ ...form, leave_type_id: e.target.value })}
                >
                  {types.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.is_paid ? 'Paid' : 'Unpaid / LOP'} • Quota: {t.annual_quota}/yr)
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Start Date *</label>
                <input
                  className="input"
                  type="date"
                  required
                  value={form.start_date}
                  onChange={(e) => setForm({ ...form, start_date: e.target.value })}
                />
              </div>
              <div className="field">
                <label>End Date *</label>
                <input
                  className="input"
                  type="date"
                  required
                  value={form.end_date}
                  onChange={(e) => setForm({ ...form, end_date: e.target.value })}
                />
              </div>
              <div className="field span-2">
                <label>Reason *</label>
                <textarea
                  className="textarea"
                  rows={3}
                  required
                  placeholder="Briefly explain the reason for leave..."
                  value={form.reason}
                  onChange={(e) => setForm({ ...form, reason: e.target.value })}
                />
              </div>
              <div className="span-2 toolbar" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setApplyOpen(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Submit Request</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
