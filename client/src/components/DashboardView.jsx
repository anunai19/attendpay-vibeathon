import React, { useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';
import { Users, CalendarCheck, Clock, IndianRupee, AlertTriangle } from 'lucide-react';
import { apiRequest, formatINR, getCurrentMonth } from '../api.js';

const PIE_COLORS = ['#059669', '#d97706', '#dc2626', '#4f46e5'];

export default function DashboardView({ user, onNavigate }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function loadDashboard() {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest(`/dashboard/summary?month=${getCurrentMonth()}`);
      setData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDashboard();
  }, []);

  if (loading) return <div className="card loading-state">Loading dashboard metrics...</div>;
  if (error) return <div className="banner banner-error">{error}</div>;
  if (!data) return null;

  const { kpis, charts, pending_list } = data;

  return (
    <>
      <div className="banner banner-demo">
        <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <AlertTriangle size={16} />
          {data.disclaimer}
        </span>
      </div>

      <div className="kpi-grid">
        <div className="kpi-card">
          <div>
            <div className="kpi-label">Active Headcount</div>
            <div className="kpi-value">{kpis.headcount}</div>
            <div className="kpi-meta">{kpis.on_leave_employees} marked on leave</div>
          </div>
          <span className="kpi-icon" style={{ background: '#eef2ff', color: '#4f46e5' }}>
            <Users size={20} />
          </span>
        </div>

        <div className="kpi-card">
          <div>
            <div className="kpi-label">Present Today</div>
            <div className="kpi-value">{kpis.present_today}</div>
            <div className="kpi-meta">{kpis.late_today} late check-in(s)</div>
          </div>
          <span className="kpi-icon" style={{ background: '#ecfdf5', color: '#059669' }}>
            <CalendarCheck size={20} />
          </span>
        </div>

        <div className="kpi-card">
          <div>
            <div className="kpi-label">Pending Leave</div>
            <div className="kpi-value">{kpis.pending_leaves}</div>
            <div className="kpi-meta">Awaiting manager / HR review</div>
          </div>
          <span className="kpi-icon" style={{ background: '#fffbeb', color: '#d97706' }}>
            <Clock size={20} />
          </span>
        </div>

        <div className="kpi-card">
          <div>
            <div className="kpi-label">{kpis.payroll_label}</div>
            <div className="kpi-value">{formatINR(kpis.payroll_estimate)}</div>
            <div className="kpi-meta">Period: {data.period_month}</div>
          </div>
          <span className="kpi-icon" style={{ background: '#f0f9ff', color: '#0284c7' }}>
            <IndianRupee size={20} />
          </span>
        </div>
      </div>

      <div className="charts-grid">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Attendance Trend (Last 7 Working Days)</h3>
          </div>
          <div style={{ width: '100%', height: 270 }}>
            <ResponsiveContainer>
              <BarChart data={charts.attendance_trend}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="work_date" tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Legend />
                <Bar dataKey="present" name="Present / Late" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                <Bar dataKey="on_leave" name="On Leave" fill="#d97706" radius={[4, 4, 0, 0]} />
                <Bar dataKey="absent" name="Absent / Half" fill="#dc2626" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Headcount by Department</h3>
          </div>
          <div style={{ width: '100%', height: 270 }}>
            <ResponsiveContainer>
              <PieChart>
                <Pie
                  data={charts.departments}
                  dataKey="count"
                  nameKey="name"
                  cx="50%"
                  cy="45%"
                  outerRadius={82}
                  label
                >
                  {charts.departments.map((entry, idx) => (
                    <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {['hr', 'manager'].includes(user.role) && (
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Pending Leave Approvals</h3>
            <button className="btn btn-secondary btn-sm" onClick={() => onNavigate('leaves')}>
              Review All Leaves
            </button>
          </div>
          {pending_list.length === 0 ? (
            <div className="empty-state">All leave requests are up to date.</div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Type</th>
                    <th>Dates</th>
                    <th>Days</th>
                    <th>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {pending_list.map((lr) => (
                    <tr key={lr.id}>
                      <td>
                        <strong>{lr.full_name}</strong>
                        <div style={{ fontSize: '0.76rem', color: '#64748b' }}>{lr.employee_code}</div>
                      </td>
                      <td><span className="badge badge-info">{lr.leave_type}</span></td>
                      <td>{lr.start_date} → {lr.end_date}</td>
                      <td>{lr.total_days}</td>
                      <td>{lr.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </>
  );
}
