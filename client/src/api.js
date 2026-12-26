const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api';

export function getStoredToken() {
  return localStorage.getItem('attendpay_token');
}

export function setStoredToken(token) {
  if (token) localStorage.setItem('attendpay_token', token);
  else localStorage.removeItem('attendpay_token');
}

export async function apiRequest(path, options = {}) {
  const token = getStoredToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let errMsg = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) errMsg = data.error;
    } catch {
      // ignore non-json error body
    }
    const err = new Error(errMsg);
    err.status = res.status;
    throw err;
  }

  return res.json();
}

export function formatINR(value) {
  return `₹${Number(value || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}

export function getCurrentMonth() {
  return new Date().toISOString().slice(0, 7);
}

export async function downloadPayrollCsv(month) {
  const token = getStoredToken();
  const res = await fetch(`${API_BASE}/payroll/export-csv?month=${encodeURIComponent(month)}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || 'Could not download CSV');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `attendpay-payroll-demo-${month}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
