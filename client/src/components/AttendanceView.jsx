import React, { useEffect, useRef, useState } from 'react';
import { Camera, MapPin, LogIn, LogOut, Plus, X, Eye, AlertTriangle } from 'lucide-react';
import { apiRequest, getCurrentMonth } from '../api.js';

function getOptionalBrowserLocation() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) {
      return resolve({ location: null, note: 'Geolocation not supported by browser' });
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          location: {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: pos.coords.accuracy,
          },
          note: `GPS attached: ${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)} (±${Math.round(pos.coords.accuracy)}m)`,
        }),
      (err) => {
        const reason =
          err?.code === 1
            ? 'Location permission denied in browser'
            : err?.code === 2
              ? 'Location unavailable (check Windows Location ON)'
              : 'Location lookup timed out';
        resolve({ location: null, note: reason });
      },
      { enableHighAccuracy: false, timeout: 12000, maximumAge: 120000 }
    );
  });
}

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
  const [includeLocation, setIncludeLocation] = useState(true);

  const [manualOpen, setManualOpen] = useState(false);
  const [manualForm, setManualForm] = useState({
    employee_id: '',
    work_date: new Date().toISOString().slice(0, 10),
    check_in: '09:10',
    check_out: '18:05',
    status: 'present',
    notes: '',
  });

  // Live WebRTC camera check-in/out state
  const [cameraModal, setCameraModal] = useState({ open: false, mode: 'check-in' });
  const [cameraError, setCameraError] = useState('');
  const [cameraReady, setCameraReady] = useState(false);
  const [submittingSnap, setSubmittingSnap] = useState(false);
  const [cameraDevices, setCameraDevices] = useState([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [liveLoc, setLiveLoc] = useState({ status: 'idle', location: null, note: '' });
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  // Snapshot / location proof preview modal
  const [previewRecord, setPreviewRecord] = useState(null);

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

  function stopCameraStream() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraReady(false);
  }

  useEffect(() => {
    return () => stopCameraStream();
  }, []);

  function pickPreferredCamera(devices) {
    const virtualRe = /phone link|virtual|obs|iriun|droidcam|manycam|epoccam|snap camera|ndi/i;
    const builtInRe = /integrated|built-in|facetime|webcam|hd camera|usb|chicony|realtek|bison|asus|hp|dell|lenovo/i;
    const real = devices.filter((d) => !virtualRe.test(d.label || ''));
    return real.find((d) => builtInRe.test(d.label || '')) || real[0] || devices[0];
  }

  async function startCameraStream(deviceId = '') {
    stopCameraStream();
    setCameraError('');
    setCameraReady(false);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Camera is not supported in this browser. Use the standard check-in button instead.');
      return;
    }

    try {
      const constraints = deviceId
        ? { video: { deviceId: { exact: deviceId }, width: { ideal: 640 }, height: { ideal: 480 } }, audio: false }
        : { video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false };

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        setCameraReady(true);
      }

      // Enumerate devices after permission is granted so labels are populated
      const allDevices = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = allDevices.filter((d) => d.kind === 'videoinput');
      setCameraDevices(videoInputs);

      const activeTrack = stream.getVideoTracks()[0];
      const activeSettingsId = activeTrack?.getSettings?.().deviceId || '';
      const activeLabel = activeTrack?.label || '';

      // If browser picked a Phone Link / virtual camera by default on first open, auto-switch to real webcam
      if (!deviceId && videoInputs.length > 1 && /phone link|virtual|obs|iriun|droidcam/i.test(activeLabel)) {
        const preferred = pickPreferredCamera(videoInputs);
        if (preferred && preferred.deviceId !== activeSettingsId) {
          setSelectedDeviceId(preferred.deviceId);
          return startCameraStream(preferred.deviceId);
        }
      }

      setSelectedDeviceId(deviceId || activeSettingsId || videoInputs[0]?.deviceId || '');
    } catch {
      setCameraError('Camera permission denied or no webcam found. You can still use the standard Check-In / Check-Out button.');
    }
  }

  async function refreshModalLocation() {
    if (!includeLocation) {
      setLiveLoc({ status: 'off', location: null, note: 'Location attachment turned off' });
      return;
    }
    setLiveLoc({ status: 'loading', location: null, note: 'Detecting live location...' });
    const res = await getOptionalBrowserLocation();
    if (res.location) {
      setLiveLoc({ status: 'ready', location: res.location, note: res.note });
    } else {
      setLiveLoc({ status: 'unavailable', location: null, note: res.note });
    }
  }

  async function openCamera(mode) {
    setCameraModal({ open: true, mode });
    refreshModalLocation();
    await startCameraStream('');
  }

  function closeCamera() {
    stopCameraStream();
    setCameraModal({ open: false, mode: 'check-in' });
    setCameraError('');
  }

  function captureCompressedThumbnail() {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return null;
    const targetWidth = 360;
    const targetHeight = Math.round((video.videoHeight / video.videoWidth) * targetWidth);
    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, targetWidth, targetHeight);

    const stamp = new Date().toLocaleString('en-IN');
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.fillRect(0, targetHeight - 24, targetWidth, 24);
    ctx.fillStyle = '#ffffff';
    ctx.font = '11px Arial, sans-serif';
    ctx.fillText(`DEMO SNAPSHOT • ${stamp}`, 8, targetHeight - 8);

    return canvas.toDataURL('image/jpeg', 0.65);
  }

  async function handleCaptureAndSubmit() {
    setSubmittingSnap(true);
    setCameraError('');
    setError('');
    setSuccess('');
    try {
      const dataUrl = captureCompressedThumbnail();
      if (!dataUrl) {
        setCameraError('Could not capture frame yet. Please wait a second and try again.');
        return;
      }
      const locRes = includeLocation
        ? (liveLoc.location ? { location: liveLoc.location, note: liveLoc.note } : await getOptionalBrowserLocation())
        : { location: null, note: 'Location off' };
      const endpoint = cameraModal.mode === 'check-in' ? '/attendance/check-in' : '/attendance/check-out';
      const res = await apiRequest(endpoint, {
        method: 'POST',
        body: JSON.stringify({
          snapshot_data_url: dataUrl,
          location: locRes.location,
        }),
      });
      closeCamera();
      setSuccess(
        cameraModal.mode === 'check-in'
          ? `Camera check-in recorded at ${res.record.check_in} (${res.record.status}) • ${locRes.note}.`
          : `Camera check-out recorded at ${res.record.check_out} • ${locRes.note}.`
      );
      await loadData();
    } catch (err) {
      setCameraError(err.message);
    } finally {
      setSubmittingSnap(false);
    }
  }

  async function handleCheckIn() {
    setError('');
    setSuccess('');
    try {
      const locRes = includeLocation ? await getOptionalBrowserLocation() : { location: null, note: 'Location off' };
      const res = await apiRequest('/attendance/check-in', {
        method: 'POST',
        body: JSON.stringify({ location: locRes.location }),
      });
      setSuccess(`Checked in at ${res.record.check_in} (${res.record.status}) • ${locRes.note}.`);
      await loadData();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleCheckOut() {
    setError('');
    setSuccess('');
    try {
      const locRes = includeLocation ? await getOptionalBrowserLocation() : { location: null, note: 'Location off' };
      const res = await apiRequest('/attendance/check-out', {
        method: 'POST',
        body: JSON.stringify({ location: locRes.location }),
      });
      setSuccess(`Checked out at ${res.record.check_out} • ${locRes.note}.`);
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
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                fontSize: '0.8rem',
                fontWeight: 600,
                color: '#475569',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={includeLocation}
                onChange={(e) => setIncludeLocation(e.target.checked)}
              />
              <MapPin size={14} color="#4f46e5" /> Attach Demo GPS
            </label>

            {!myToday?.check_in ? (
              <>
                <button className="btn btn-primary" onClick={() => openCamera('check-in')}>
                  <Camera size={16} /> Camera Check-In
                </button>
                <button className="btn btn-success" onClick={handleCheckIn}>
                  <LogIn size={16} /> Standard Check-In
                </button>
              </>
            ) : !myToday?.check_out ? (
              <>
                <button className="btn btn-primary" onClick={() => openCamera('check-out')}>
                  <Camera size={16} /> Camera Check-Out
                </button>
                <button className="btn btn-secondary" onClick={handleCheckOut}>
                  <LogOut size={16} /> Standard Check-Out ({myToday.check_in})
                </button>
              </>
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
        <div className="banner banner-info" style={{ marginBottom: '0.75rem', fontSize: '0.78rem' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <Camera size={14} />
            <strong>Demo Verification Proof:</strong> Camera stores a low-res snapshot (no biometric face matching). Optional GPS stores approximate browser latitude, longitude &amp; accuracy as demo location proof only.
          </span>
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
                  <th>Location</th>
                  <th>Verification</th>
                  <th>Source</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {records.map((r) => {
                  const hasSnap = Boolean(r.check_in_snapshot || r.check_out_snapshot);
                  const hasLoc =
                    (r.check_in_lat !== null && r.check_in_lat !== undefined) ||
                    (r.check_out_lat !== null && r.check_out_lat !== undefined);
                  return (
                    <tr key={r.id}>
                      <td><strong>{r.work_date}</strong></td>
                      <td>
                        <div>{r.full_name}</div>
                        <div style={{ fontSize: '0.75rem', color: '#64748b' }}>{r.employee_code}</div>
                      </td>
                      <td>{r.check_in || '—'}</td>
                      <td>{r.check_out || '—'}</td>
                      <td><span className={badgeClass(r.status)}>{r.status.replace('_', ' ')}</span></td>
                      <td style={{ fontSize: '0.78rem', minWidth: 135 }}>
                        {hasLoc ? (
                          <div>
                            <div style={{ fontWeight: 600, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                              <MapPin size={12} color="#059669" />
                              {(r.check_in_lat ?? r.check_out_lat).toFixed(4)}, {(r.check_in_lng ?? r.check_out_lng).toFixed(4)}
                            </div>
                            <a
                              href={`https://www.google.com/maps?q=${r.check_in_lat ?? r.check_out_lat},${r.check_in_lng ?? r.check_out_lng}`}
                              target="_blank"
                              rel="noreferrer"
                              style={{ color: '#4f46e5', fontWeight: 600, fontSize: '0.72rem' }}
                            >
                              View on Map
                              {(r.check_in_accuracy ?? r.check_out_accuracy) !== null
                                ? ` (±${Math.round(r.check_in_accuracy ?? r.check_out_accuracy)}m)`
                                : ''}
                            </a>
                          </div>
                        ) : (
                          <span style={{ color: '#94a3b8' }}>Not recorded</span>
                        )}
                      </td>
                      <td>
                        {hasSnap || hasLoc ? (
                          <button
                            className="btn btn-secondary btn-sm"
                            onClick={() => setPreviewRecord(r)}
                            title="Preview demo verification proof"
                          >
                            <Eye size={13} /> {hasSnap && hasLoc ? 'Photo + GPS' : hasSnap ? 'Camera' : 'GPS'}
                          </button>
                        ) : (
                          <span className="badge badge-neutral">Standard</span>
                        )}
                      </td>
                      <td><span className="badge badge-neutral">{r.source.replace('_', ' ')}</span></td>
                      <td>{r.notes || '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Live WebRTC Camera Modal */}
      {cameraModal.open && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal" style={{ maxWidth: 480 }}>
            <div className="modal-header">
              <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <Camera size={18} color="#4f46e5" />
                {cameraModal.mode === 'check-in' ? 'Camera Check-In' : 'Camera Check-Out'}
              </h3>
              <button className="btn btn-secondary btn-sm" onClick={closeCamera}><X size={16} /></button>
            </div>

            <div className="banner banner-demo" style={{ marginBottom: '0.7rem', fontSize: '0.78rem' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <AlertTriangle size={14} />
                Demo verification snapshot {includeLocation ? '+ optional GPS proof' : ''} only — no biometric face matching stored.
              </span>
            </div>

            <div
              className="payslip-box"
              style={{
                padding: '0.6rem 0.85rem',
                marginBottom: '0.7rem',
                background: '#f8fafc',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.6rem',
                flexWrap: 'wrap',
                fontSize: '0.8rem',
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontWeight: 600, color: '#0f172a' }}>
                <MapPin size={14} color={liveLoc.location ? '#059669' : '#4f46e5'} />
                {liveLoc.status === 'loading' && 'Detecting live location...'}
                {liveLoc.status === 'ready' && liveLoc.location && (
                  <>
                    {liveLoc.location.lat.toFixed(5)}, {liveLoc.location.lng.toFixed(5)}
                    <span style={{ color: '#64748b', fontWeight: 500 }}>
                      (±{Math.round(liveLoc.location.accuracy)}m)
                    </span>
                  </>
                )}
                {liveLoc.status === 'unavailable' && (
                  <span style={{ color: '#64748b' }}>{liveLoc.note} (optional)</span>
                )}
                {liveLoc.status === 'off' && (
                  <span style={{ color: '#64748b' }}>GPS proof disabled</span>
                )}
              </span>
              {liveLoc.location && (
                <a
                  href={`https://www.google.com/maps?q=${liveLoc.location.lat},${liveLoc.location.lng}`}
                  target="_blank"
                  rel="noreferrer"
                  style={{ color: '#4f46e5', fontWeight: 600, fontSize: '0.76rem' }}
                >
                  Open Map
                </a>
              )}
            </div>

            {cameraDevices.length > 1 && (
              <div className="field" style={{ marginBottom: '0.7rem' }}>
                <label htmlFor="camera-select">Select Camera Device</label>
                <select
                  id="camera-select"
                  className="select"
                  value={selectedDeviceId}
                  onChange={(e) => {
                    setSelectedDeviceId(e.target.value);
                    startCameraStream(e.target.value);
                  }}
                >
                  {cameraDevices.map((d, idx) => (
                    <option key={d.deviceId || idx} value={d.deviceId}>
                      {d.label || `Camera ${idx + 1}`}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div
              style={{
                position: 'relative',
                background: '#0f172a',
                borderRadius: 12,
                overflow: 'hidden',
                aspectRatio: '4 / 3',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: '0.9rem',
              }}
            >
              <video
                ref={videoRef}
                playsInline
                muted
                style={{ width: '100%', height: '100%', objectFit: 'cover', display: cameraReady ? 'block' : 'none' }}
              />
              {cameraReady && (
                <div
                  style={{
                    position: 'absolute',
                    inset: '12% 20%',
                    border: '2px dashed rgba(255,255,255,0.75)',
                    borderRadius: 16,
                    pointerEvents: 'none',
                  }}
                />
              )}
              {!cameraReady && !cameraError && (
                <span style={{ color: '#cbd5e1', fontSize: '0.88rem' }}>Requesting camera access...</span>
              )}
              {cameraError && (
                <span style={{ color: '#fca5a5', fontSize: '0.84rem', padding: '1rem', textAlign: 'center' }}>
                  {cameraError}
                </span>
              )}
            </div>

            <div className="toolbar" style={{ justifyContent: 'flex-end' }}>
              <button className="btn btn-secondary" onClick={closeCamera}>Cancel</button>
              {cameraError && (
                <button
                  className="btn btn-success"
                  onClick={() => {
                    const mode = cameraModal.mode;
                    closeCamera();
                    if (mode === 'check-in') handleCheckIn();
                    else handleCheckOut();
                  }}
                >
                  Use Standard {cameraModal.mode === 'check-in' ? 'Check-In' : 'Check-Out'}
                </button>
              )}
              <button
                className="btn btn-primary"
                disabled={!cameraReady || submittingSnap}
                onClick={handleCaptureAndSubmit}
              >
                <Camera size={16} />
                {submittingSnap
                  ? 'Saving...'
                  : cameraModal.mode === 'check-in'
                    ? 'Capture & Check In'
                    : 'Capture & Check Out'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Snapshot & Location Preview Modal */}
      {previewRecord && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal" style={{ maxWidth: 520 }}>
            <div className="modal-header">
              <h3 className="card-title">
                Verification Proof — {previewRecord.full_name} ({previewRecord.work_date})
              </h3>
              <button className="btn btn-secondary btn-sm" onClick={() => setPreviewRecord(null)}><X size={16} /></button>
            </div>
            <div className="banner banner-demo" style={{ marginBottom: '0.85rem', fontSize: '0.78rem' }}>
              DEMO PROOF ONLY — Timestamped snapshot &amp; approximate browser geolocation; no biometric matching or geofence enforcement.
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
              {previewRecord.check_in_lat !== null && previewRecord.check_in_lat !== undefined && (
                <div className="payslip-box" style={{ padding: '0.75rem 0.9rem' }}>
                  <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#475569', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                    <MapPin size={14} color="#4f46e5" /> Check-In Demo Location ({previewRecord.check_in || '—'})
                  </div>
                  <div style={{ fontSize: '0.84rem', marginTop: '0.25rem' }}>
                    Lat: <strong>{previewRecord.check_in_lat}</strong>, Lng: <strong>{previewRecord.check_in_lng}</strong>
                    {previewRecord.check_in_accuracy !== null ? ` • ±${previewRecord.check_in_accuracy}m` : ''}
                  </div>
                  <a
                    href={`https://www.google.com/maps?q=${previewRecord.check_in_lat},${previewRecord.check_in_lng}`}
                    target="_blank"
                    rel="noreferrer"
                    style={{ fontSize: '0.78rem', color: '#4f46e5', fontWeight: 600 }}
                  >
                    Open in Google Maps
                  </a>
                </div>
              )}

              {previewRecord.check_out_lat !== null && previewRecord.check_out_lat !== undefined && (
                <div className="payslip-box" style={{ padding: '0.75rem 0.9rem' }}>
                  <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#475569', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                    <MapPin size={14} color="#059669" /> Check-Out Demo Location ({previewRecord.check_out || '—'})
                  </div>
                  <div style={{ fontSize: '0.84rem', marginTop: '0.25rem' }}>
                    Lat: <strong>{previewRecord.check_out_lat}</strong>, Lng: <strong>{previewRecord.check_out_lng}</strong>
                    {previewRecord.check_out_accuracy !== null ? ` • ±${previewRecord.check_out_accuracy}m` : ''}
                  </div>
                  <a
                    href={`https://www.google.com/maps?q=${previewRecord.check_out_lat},${previewRecord.check_out_lng}`}
                    target="_blank"
                    rel="noreferrer"
                    style={{ fontSize: '0.78rem', color: '#059669', fontWeight: 600 }}
                  >
                    Open in Google Maps
                  </a>
                </div>
              )}

              {previewRecord.check_in_snapshot && (
                <div>
                  <div style={{ fontSize: '0.8rem', fontWeight: 700, marginBottom: '0.35rem', color: '#475569' }}>
                    Check-In Snapshot ({previewRecord.check_in || '—'})
                  </div>
                  <img
                    src={previewRecord.check_in_snapshot}
                    alt="Check-in verification snapshot"
                    style={{ width: '100%', borderRadius: 10, border: '1px solid #cbd5e1' }}
                  />
                </div>
              )}
              {previewRecord.check_out_snapshot && (
                <div>
                  <div style={{ fontSize: '0.8rem', fontWeight: 700, marginBottom: '0.35rem', color: '#475569' }}>
                    Check-Out Snapshot ({previewRecord.check_out || '—'})
                  </div>
                  <img
                    src={previewRecord.check_out_snapshot}
                    alt="Check-out verification snapshot"
                    style={{ width: '100%', borderRadius: 10, border: '1px solid #cbd5e1' }}
                  />
                </div>
              )}
            </div>
            <div className="toolbar" style={{ justifyContent: 'flex-end', marginTop: '1rem' }}>
              <button className="btn btn-secondary" onClick={() => setPreviewRecord(null)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {/* Manual Entry Modal */}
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
