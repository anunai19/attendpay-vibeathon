import React, { useState, useEffect } from 'react';
import { ShieldCheck, Lock, LogIn } from 'lucide-react';
import { apiRequest, setStoredToken } from '../api.js';

export default function LoginView({ onLogin }) {
  const [email, setEmail] = useState('ananya.rao@attendpay.demo');
  const [password, setPassword] = useState('');
  const [roles, setRoles] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    apiRequest('/auth/demo-roles')
      .then((res) => setRoles(res.roles || []))
      .catch(() => {});
  }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await apiRequest('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setStoredToken(data.token);
      onLogin(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-screen">
      <div className="auth-card">
        <div className="auth-brand">
          <div>
            <div className="brand-mark">
              <span className="brand-icon"><ShieldCheck size={22} /></span>
              AttendPay
            </div>
            <h1 style={{ marginTop: '2rem' }}>Employee Attendance &amp; Salary Management</h1>
            <p>
              Streamlined employee records, daily attendance check-in/out, leave approvals,
              monthly payroll previews, and AI HR insights — built for small teams.
            </p>
          </div>

          <div>
            <div className="auth-pills" style={{ marginBottom: '0.9rem' }}>
              <span className="auth-pill">RBAC Security</span>
              <span className="auth-pill">Live Payroll Preview</span>
              <span className="auth-pill">Mobile Ready</span>
              <span className="auth-pill">AI Assistant</span>
            </div>
            <p style={{ fontSize: '0.78rem', opacity: 0.78 }}>
              Vibeathon E2E 2026 • Synthetic demo data only. Payroll preview is not statutory advice.
            </p>
          </div>
        </div>

        <div className="auth-form-panel">
          <div>
            <h2 style={{ fontSize: '1.35rem', fontWeight: 800 }}>Sign in to your workspace</h2>
            <p className="page-subtitle" style={{ marginTop: '0.2rem' }}>
              Select a demo role email below or enter your credentials.
            </p>
          </div>

          {roles.length > 0 && (
            <div className="role-grid">
              {roles.map((r) => (
                <button
                  key={r.role}
                  type="button"
                  className={`role-card-btn ${email === r.email ? 'active' : ''}`}
                  onClick={() => {
                    setEmail(r.email);
                    setError('');
                  }}
                >
                  <strong>{r.label}</strong>
                  <span>{r.email}</span>
                </button>
              ))}
            </div>
          )}

          {error && <div className="banner banner-error">{error}</div>}

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            <div className="field">
              <label htmlFor="login-email">Work Email</label>
              <input
                id="login-email"
                className="input"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@attendpay.demo"
              />
            </div>

            <div className="field">
              <label htmlFor="login-password">Password</label>
              <input
                id="login-password"
                className="input"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password (see README for demo credentials)"
              />
            </div>

            <button className="btn btn-primary" type="submit" disabled={loading} style={{ width: '100%', padding: '0.72rem' }}>
              {loading ? 'Signing in...' : <><LogIn size={17} /> Sign In</>}
            </button>
          </form>

          <div className="banner banner-info" style={{ fontSize: '0.78rem' }}>
            <Lock size={15} style={{ flexShrink: 0 }} />
            <span>Passwords are hashed with bcrypt on the server. Demo credentials are listed in README.md.</span>
          </div>
        </div>
      </div>
    </div>
  );
}
