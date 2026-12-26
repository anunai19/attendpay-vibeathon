import React, { useEffect, useState } from 'react';
import { LogIn, LogOut, Plus, X } from 'lucide-react';
import { apiRequest, getCurrentMonth } from '../api.js';

export default function AttendanceView({ user }) {
  const canManual = ['hr', 'manager'].includes(user.role);
  const [records, setRecords] = useState([]);
  const [myToday, setMyToday] = useState(null);
  const [today, setToday] = useState('');
  const [month, setMonth] = useState(getCurrentMonth());
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [manualOpen, setManualOpen] = useState(false);
  const [manualForm, setManualForm] = useState({
    employee_id: '',
    work_date: new Date().toISOString().slice(0, 10),
    check_in: '09:10',
    check_out: '18:05',
    status: 'present',
    notes: '',
  });

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest(`/attendance?month=${month}`);
      setRecords(res.records || []);
      setMyToday(res.my_today || null);
      setToday(res.today || '');
      if (canManual) {
        const empRes = await apiRequest('/employees');
        setEmployees(empRes.employees || []);
        if (!manualForm.employee_id && empRes.employees?.length) {
          setManualForm((prev) => ({ ...prev, employee_id: empRes.employees[0].id }));
        }
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, [month]);

  async function handleCheckIn() {
    setError('');
    setSuccess('');
    try {
      const res = await apiRequest('/attendance/check-in', { method: 'POST', body: JSON.stringify({}) });
      setSuccess(`Checked in at ${res.record.check_in} (${res.record.status}).`);
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleCheckOut() {
    setError('');
    setSuccess('');
    try {
      const res = await apiRequest('/attendance/check-out', { method: 'POST' });
      setSuccess(`Checked out at ${res.record.check_out}.`);
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleManualSave(e) {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/attendance/manual', {
        method: 'POST',
        body: JSON.stringify(manualForm),
      });
      setManualOpen(false);
      setSuccess('Attendance record saved.');
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  const badgeClass = (status) => {
    if (status === 'present') return 'badge badge-success';
    if (status === 'late' || status === 'half_day') return 'badge badge-warning';
    if (status === 'on_leave') return 'badge badge-info';
    return 'badge badge-danger';
  };

  return (
    <>
      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Daily Check-In / Check-Out</h3>
            <p className="page-subtitle">Today: {today || new Date().toISOString().slice(0, 10)}</p>
          </div>
          <div className="toolbar">
            {!myToday?.check_in ? (
              <button className="btn btn-success" onClick={handleCheckIn}>
                <LogIn size={16} /> Check In Now
              </button>
            ) : !myToday?.check_out ? (
              <button className="btn btn-primary" onClick={handleCheckOut}>
                <LogOut size={16} /> Check Out ({myToday.check_in})
              </button>
            ) : (
              <span className="badge badge-success" style={{ padding: '0.5rem 0.9rem', fontSize: '0.82rem' }}>
                Shift Completed: {myToday.check_in} – {myToday.check_out}
              </span>
            )}
            {canManual && (
              <button className="btn btn-secondary" onClick={() => setManualOpen(true)}>
                <Plus size={16} /> Add / Edit Entry
              </button>
            )}
          </div>
        </div>
        {error && <div className="banner banner-error">{error}</div>}
        {success && <div className="banner banner-success">{success}</div>}
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Attendance Logs</h3>
          <div className="toolbar">
            <label htmlFor="att-month" style={{ fontSize: '0.82rem', fontWeight: 600, color: '#475569' }}>Month:</label>
            <input
              id="att-month"
              className="input"
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              style={{ width: 170 }}
            />
          </div>
        </div>

        {loading ? (
          <div className="loading-state">Loading attendance records...</div>
        ) : records.length === 0 ? (
          <div className="empty-state">No attendance entries found for {month}.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Employee</th>
                  <th>Check In</th>
                  <th>Check Out</th>
                  <th>Status</th>
                  <th>Source</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {records.map((r) => (
                  <tr key={r.id}>
                    <td><strong>{r.work_date}</strong></td>
                    <td>
                      <div>{r.full_name}</div>
                      <div style={{ fontSize: '0.75rem', color: '#64748b' }}>{r.employee_code}</div>
                    </td>
                    <td>{r.check_in || '—'}</td>
                    <td>{r.check_out || '—'}</td>
                    <td><span className={badgeClass(r.status)}>{r.status.replace('_', ' ')}</span></td>
                    <td><span className="badge badge-neutral">{r.source.replace('_', ' ')}</span></td>
                    <td>{r.notes || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {manualOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal">
            <div className="modal-header">
              <h3 className="card-title">Manual Attendance Entry</h3>
              <button className="btn btn-secondary btn-sm" onClick={() => setManualOpen(false)}><X size={16} /></button>
            </div>
            <form onSubmit={handleManualSave} className="form-grid">
              <div className="field span-2">
                <label>Employee *</label>
                <select
                  className="select"
                  required
                  value={manualForm.employee_id}
                  onChange={(e) => setManualForm({ ...manualForm, employee_id: e.target.value })}
                >
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>{emp.employee_code} — {emp.full_name}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Work Date *</label>
                <input
                  className="input"
                  type="date"
                  required
                  value={manualForm.work_date}
                  onChange={(e) => setManualForm({ ...manualForm, work_date: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Status *</label>
                <select
                  className="select"
                  value={manualForm.status}
                  onChange={(e) => setManualForm({ ...manualForm, status: e.target.value })}
                >
                  <option value="present">Present</option>
                  <option value="late">Late</option>
                  <option value="half_day">Half Day</option>
                  <option value="absent">Absent</option>
                  <option value="on_leave">On Leave</option>
                </select>
              </div>
              <div className="field">
                <label>Check In</label>
                <input
                  className="input"
                  type="time"
                  value={manualForm.check_in}
                  onChange={(e) => setManualForm({ ...manualForm, check_in: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Check Out</label>
                <input
                  className="input"
                  type="time"
                  value={manualForm.check_out}
                  onChange={(e) => setManualForm({ ...manualForm, check_out: e.target.value })}
                />
              </div>
              <div className="field span-2">
                <label>Notes</label>
                <input
                  className="input"
                  placeholder="Optional remark"
                  value={manualForm.notes}
                  onChange={(e) => setManualForm({ ...manualForm, notes: e.target.value })}
                />
              </div>
              <div className="span-2 toolbar" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setManualOpen(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save Attendance</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
