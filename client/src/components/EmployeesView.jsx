import React, { useEffect, useState } from 'react';
import { Plus, Search, Pencil, Trash2, X } from 'lucide-react';
import { apiRequest, formatINR } from '../api.js';

const EMPTY_FORM = {
  employee_code: '',
  full_name: '',
  email: '',
  phone: '',
  department_id: '',
  designation: '',
  status: 'active',
  join_date: new Date().toISOString().slice(0, 10),
  initial_role: 'employee',
};

export default function EmployeesView({ user }) {
  const isHr = user.role === 'hr';
  const [employees, setEmployees] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (deptFilter) qs.set('department_id', deptFilter);
      const [empRes, deptRes] = await Promise.all([
        apiRequest(`/employees?${qs.toString()}`),
        apiRequest('/employees/departments'),
      ]);
      setEmployees(empRes.employees || []);
      setDepartments(deptRes.departments || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [deptFilter]);

  function openAdd() {
    setEditing(null);
    setForm({ ...EMPTY_FORM, department_id: departments[0]?.id || '' });
    setModalOpen(true);
    setError('');
    setSuccess('');
  }

  function openEdit(emp) {
    setEditing(emp);
    setForm({
      employee_code: emp.employee_code,
      full_name: emp.full_name,
      email: emp.email,
      phone: emp.phone || '',
      department_id: emp.department_id || '',
      designation: emp.designation,
      status: emp.status,
      join_date: emp.join_date,
      initial_role: 'employee',
    });
    setModalOpen(true);
    setError('');
    setSuccess('');
  }

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      if (editing) {
        await apiRequest(`/employees/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(form),
        });
        setSuccess(`Updated ${form.full_name} successfully.`);
      } else {
        await apiRequest('/employees', {
          method: 'POST',
          body: JSON.stringify(form),
        });
        setSuccess(`Added ${form.full_name} (${form.employee_code}) successfully.`);
      }
      setModalOpen(false);
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(emp) {
    if (!window.confirm(`Delete employee ${emp.full_name} (${emp.employee_code})? This will also remove their attendance and leave records.`)) {
      return;
    }
    setError('');
    try {
      await apiRequest(`/employees/${emp.id}`, { method: 'DELETE' });
      setSuccess(`Deleted ${emp.full_name}.`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  const badgeClass = (status) => {
    if (status === 'active') return 'badge badge-success';
    if (status === 'on_leave') return 'badge badge-warning';
    return 'badge badge-danger';
  };

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h3 className="card-title">{user.role === 'employee' ? 'My Profile' : 'Employee Directory'}</h3>
          <p className="page-subtitle">
            {isHr ? 'Add, update, and manage company employee records.' : 'View authorized employee profiles and department info.'}
          </p>
        </div>
        <div className="toolbar">
          {user.role !== 'employee' && (
            <>
              <div style={{ position: 'relative' }}>
                <input
                  className="input"
                  placeholder="Search name, ID, email..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && loadAll()}
                  style={{ width: 210, paddingLeft: '2rem' }}
                />
                <Search size={15} style={{ position: 'absolute', left: 10, top: 11, color: '#64748b' }} />
              </div>
              <select className="select" value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)} style={{ width: 160 }}>
                <option value="">All Departments</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
              <button className="btn btn-secondary btn-sm" onClick={loadAll}>Filter</button>
            </>
          )}
          {isHr && (
            <button className="btn btn-primary" onClick={openAdd}>
              <Plus size={16} /> Add Employee
            </button>
          )}
        </div>
      </div>

      {error && <div className="banner banner-error" style={{ marginBottom: '0.9rem' }}>{error}</div>}
      {success && <div className="banner banner-success" style={{ marginBottom: '0.9rem' }}>{success}</div>}

      {loading ? (
        <div className="loading-state">Loading employees...</div>
      ) : employees.length === 0 ? (
        <div className="empty-state">No employee records match your filter.</div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Employee ID</th>
                <th>Name &amp; Contact</th>
                <th>Department</th>
                <th>Designation</th>
                <th>Status</th>
                <th>Gross Pay</th>
                {isHr && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {employees.map((emp) => (
                <tr key={emp.id}>
                  <td><strong>{emp.employee_code}</strong></td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{emp.full_name}</div>
                    <div style={{ fontSize: '0.78rem', color: '#64748b' }}>{emp.email} {emp.phone ? `• ${emp.phone}` : ''}</div>
                  </td>
                  <td>{emp.department_name || 'Unassigned'}</td>
                  <td>{emp.designation}</td>
                  <td><span className={badgeClass(emp.status)}>{emp.status.replace('_', ' ')}</span></td>
                  <td>{emp.current_gross_salary ? formatINR(emp.current_gross_salary) : <span style={{ color: '#94a3b8' }}>Not set</span>}</td>
                  {isHr && (
                    <td>
                      <div className="toolbar">
                        <button className="btn btn-secondary btn-sm" onClick={() => openEdit(emp)} title="Edit employee">
                          <Pencil size={14} /> Edit
                        </button>
                        {emp.id !== user.employee_id && (
                          <button className="btn btn-danger btn-sm" onClick={() => handleDelete(emp)} title="Delete employee">
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {modalOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal">
            <div className="modal-header">
              <h3 className="card-title">{editing ? `Edit ${editing.employee_code}` : 'Add New Employee'}</h3>
              <button className="btn btn-secondary btn-sm" onClick={() => setModalOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleSave} className="form-grid">
              <div className="field">
                <label>Employee Code *</label>
                <input
                  className="input"
                  required
                  disabled={Boolean(editing)}
                  placeholder="EMP-1009"
                  value={form.employee_code}
                  onChange={(e) => setForm({ ...form, employee_code: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Full Name *</label>
                <input
                  className="input"
                  required
                  value={form.full_name}
                  onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Email *</label>
                <input
                  className="input"
                  type="email"
                  required
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Phone</label>
                <input
                  className="input"
                  placeholder="+91-98001-10009"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Department</label>
                <select
                  className="select"
                  value={form.department_id}
                  onChange={(e) => setForm({ ...form, department_id: e.target.value })}
                >
                  <option value="">Select department</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label>Designation *</label>
                <input
                  className="input"
                  required
                  placeholder="Software Engineer"
                  value={form.designation}
                  onChange={(e) => setForm({ ...form, designation: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Status</label>
                <select className="select" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                  <option value="active">Active</option>
                  <option value="on_leave">On Leave</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
              <div className="field">
                <label>Join Date</label>
                <input
                  className="input"
                  type="date"
                  value={form.join_date}
                  onChange={(e) => setForm({ ...form, join_date: e.target.value })}
                />
              </div>
              {!editing && (
                <div className="field span-2">
                  <label>Login Role (creates account with default demo password)</label>
                  <select
                    className="select"
                    value={form.initial_role}
                    onChange={(e) => setForm({ ...form, initial_role: e.target.value })}
                  >
                    <option value="employee">Employee</option>
                    <option value="manager">Manager</option>
                    <option value="payroll">Payroll Officer</option>
                    <option value="hr">HR Admin</option>
                  </select>
                </div>
              )}
              <div className="span-2 toolbar" style={{ justifyContent: 'flex-end', marginTop: '0.5rem' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={saving}>
                  {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Employee'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
