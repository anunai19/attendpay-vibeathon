import React, { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Users,
  CalendarCheck,
  CalendarOff,
  Wallet,
  Receipt,
  Sparkles,
  LogOut,
  Menu,
  ShieldCheck,
} from 'lucide-react';
import { apiRequest, getStoredToken, setStoredToken } from './api.js';
import LoginView from './components/LoginView.jsx';
import DashboardView from './components/DashboardView.jsx';
import EmployeesView from './components/EmployeesView.jsx';
import AttendanceView from './components/AttendanceView.jsx';
import LeavesView from './components/LeavesView.jsx';
import SalaryView from './components/SalaryView.jsx';
import PayrollView from './components/PayrollView.jsx';
import AiAssistantView from './components/AiAssistantView.jsx';

const NAV_ITEMS = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'employees', label: 'Employees', icon: Users },
  { id: 'attendance', label: 'Attendance', icon: CalendarCheck },
  { id: 'leaves', label: 'Leave Requests', icon: CalendarOff },
  { id: 'salary', label: 'Salary Setup', icon: Wallet },
  { id: 'payroll', label: 'Payroll Preview', icon: Receipt },
  { id: 'ai', label: 'AI Assistant', icon: Sparkles },
];

export default function App() {
  const [user, setUser] = useState(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setCheckingAuth(false);
      return;
    }
    apiRequest('/auth/me')
      .then((res) => setUser(res.user))
      .catch(() => setStoredToken(null))
      .finally(() => setCheckingAuth(false));
  }, []);

  function handleLogout() {
    setStoredToken(null);
    setUser(null);
    setActiveTab('dashboard');
  }

  function handleNavigate(tab) {
    setActiveTab(tab);
    setDrawerOpen(false);
  }

  if (checkingAuth) {
    return <div className="auth-screen"><div className="card loading-state">Loading AttendPay...</div></div>;
  }

  if (!user) {
    return <LoginView onLogin={(u) => setUser(u)} />;
  }

  const currentNav = NAV_ITEMS.find((i) => i.id === activeTab) || NAV_ITEMS[0];
  const initials = (user.full_name || 'U')
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="app-shell">
      <div className={`sidebar-overlay ${drawerOpen ? 'open' : ''}`} onClick={() => setDrawerOpen(false)} />

      <aside className={`sidebar ${drawerOpen ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <span className="brand-icon"><ShieldCheck size={20} /></span>
          AttendPay
        </div>

        <nav className="nav-list" aria-label="Main navigation">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              className={`nav-item ${activeTab === id ? 'active' : ''}`}
              onClick={() => handleNavigate(id)}
            >
              <Icon size={18} />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="user-chip">
            <span className="avatar">{initials}</span>
            <div className="user-chip-info">
              <strong>{user.full_name}</strong>
              <span>{user.role}</span>
            </div>
          </div>
          <button className="nav-item" onClick={handleLogout}>
            <LogOut size={17} />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button className="menu-btn" onClick={() => setDrawerOpen(true)} aria-label="Open menu">
              <Menu size={20} />
            </button>
            <div>
              <h1 className="page-title">{currentNav.label}</h1>
              <p className="page-subtitle">
                Signed in as {user.full_name} ({user.role.toUpperCase()})
                {user.employee_code ? ` • ${user.employee_code}` : ''}
              </p>
            </div>
          </div>
          <span className="badge badge-info">{user.department_name || 'AttendPay'}</span>
        </header>

        <main className="content">
          {activeTab === 'dashboard' && <DashboardView user={user} onNavigate={handleNavigate} />}
          {activeTab === 'employees' && <EmployeesView user={user} />}
          {activeTab === 'attendance' && <AttendanceView user={user} />}
          {activeTab === 'leaves' && <LeavesView user={user} />}
          {activeTab === 'salary' && <SalaryView user={user} />}
          {activeTab === 'payroll' && <PayrollView user={user} />}
          {activeTab === 'ai' && <AiAssistantView user={user} />}
        </main>
      </div>
    </div>
  );
}
