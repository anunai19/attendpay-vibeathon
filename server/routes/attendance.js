import express from 'express';
import { db } from '../db.js';
import { requireAuth, requireRoles } from '../auth.js';

const router = express.Router();

function computeHoursWorked(checkIn, checkOut) {
  if (!checkIn || !checkOut) return null;
  const [ih, im] = String(checkIn).split(':').map(Number);
  const [oh, om] = String(checkOut).split(':').map(Number);
  if ([ih, im, oh, om].some((n) => Number.isNaN(n))) return null;
  let diffMin = (oh * 60 + om) - (ih * 60 + im);
  if (diffMin < 0) diffMin += 24 * 60;
  return Math.round((diffMin / 60) * 100) / 100;
}



const MAX_SNAPSHOT_CHARS = 220_000; // ~165KB base64 JPEG thumbnail max

function validateSnapshot(raw) {
  if (!raw) return { ok: true, value: null };
  const s = String(raw);
  if (!/^data:image\/(jpeg|jpg|png|webp);base64,/i.test(s)) {
    return { ok: false, error: 'Snapshot must be a valid base64 JPEG, PNG, or WebP image data URL.' };
  }
  if (s.length > MAX_SNAPSHOT_CHARS) {
    return { ok: false, error: 'Camera snapshot is too large. Please capture a compressed thumbnail.' };
  }
  return { ok: true, value: s };
}

function validateLocation(raw) {
  if (!raw || typeof raw !== 'object') return { ok: true, value: null };
  const lat = Number(raw.lat);
  const lng = Number(raw.lng);
  const accuracy = raw.accuracy !== undefined && raw.accuracy !== null ? Number(raw.accuracy) : null;

  if (Number.isNaN(lat) || lat < -90 || lat > 90 || Number.isNaN(lng) || lng < -180 || lng > 180) {
    return { ok: false, error: 'Invalid geolocation coordinates. Latitude must be -90..90 and longitude -180..180.' };
  }
  if (accuracy !== null && (Number.isNaN(accuracy) || accuracy < 0)) {
    return { ok: false, error: 'Location accuracy must be a non-negative number (meters).' };
  }
  return {
    ok: true,
    value: {
      lat: Math.round(lat * 1e6) / 1e6,
      lng: Math.round(lng * 1e6) / 1e6,
      accuracy: accuracy !== null ? Math.round(accuracy * 10) / 10 : null,
    },
  };
}

router.get('/', requireAuth, (req, res) => {
  const { date, month, employee_id } = req.query;
  const conditions = [];
  const params = [];

  if (req.user.role === 'employee') {
    conditions.push('a.employee_id = ?');
    params.push(req.user.employee_id || -1);
  } else if (employee_id) {
    conditions.push('a.employee_id = ?');
    params.push(Number(employee_id));
  }

  if (date) {
    conditions.push('a.work_date = ?');
    params.push(String(date));
  } else if (month) {
    conditions.push('a.work_date LIKE ?');
    params.push(`${String(month)}%`);
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT a.*, e.employee_code, e.full_name, d.name AS department_name
       FROM attendance a
       JOIN employees e ON e.id = a.employee_id
       LEFT JOIN departments d ON d.id = e.department_id
       ${where}
       ORDER BY a.work_date DESC, e.employee_code ASC
       LIMIT 200`
    )
    .all(...params);

  const today = new Date().toISOString().slice(0, 10);
  const myToday = req.user.employee_id
    ? db
        .prepare('SELECT * FROM attendance WHERE employee_id = ? AND work_date = ?')
        .get(req.user.employee_id, today)
    : null;

  res.json({ records: rows, my_today: myToday, today });
});

router.post('/check-in', requireAuth, (req, res) => {
  if (!req.user.employee_id) {
    return res.status(400).json({ error: 'No employee profile linked to this account.' });
  }

  const snapCheck = validateSnapshot(req.body?.snapshot_data_url);
  if (!snapCheck.ok) return res.status(400).json({ error: snapCheck.error });

  const locCheck = validateLocation(req.body?.location);
  if (!locCheck.ok) return res.status(400).json({ error: locCheck.error });

  const verificationMode = snapCheck.value ? 'camera_snapshot' : 'standard';
  const loc = locCheck.value;
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const timeStr = now.toTimeString().slice(0, 5);
  const isLate = now.getHours() > 9 || (now.getHours() === 9 && now.getMinutes() > 30);
  const status = isLate ? 'late' : 'present';
  const defaultNote = snapCheck.value ? 'Camera snapshot check-in (demo)' : 'Self check-in';

  const existing = db
    .prepare('SELECT * FROM attendance WHERE employee_id = ? AND work_date = ?')
    .get(req.user.employee_id, today);

  if (existing && existing.check_in) {
    return res.status(409).json({ error: `Already checked in today at ${existing.check_in}.` });
  }

  if (existing) {
    db.prepare(
      `UPDATE attendance
       SET check_in = ?, status = ?, source = 'self', notes = ?,
           verification_mode = ?, check_in_snapshot = ?,
           check_in_lat = ?, check_in_lng = ?, check_in_accuracy = ?
       WHERE id = ?`
    ).run(
      timeStr,
      status,
      req.body?.notes || defaultNote,
      verificationMode,
      snapCheck.value,
      loc?.lat ?? null,
      loc?.lng ?? null,
      loc?.accuracy ?? null,
      existing.id
    );
  } else {
    db.prepare(
      `INSERT INTO attendance
         (employee_id, work_date, check_in, status, notes, source, verification_mode, check_in_snapshot,
          check_in_lat, check_in_lng, check_in_accuracy)
       VALUES (?, ?, ?, ?, ?, 'self', ?, ?, ?, ?, ?)`
    ).run(
      req.user.employee_id,
      today,
      timeStr,
      status,
      req.body?.notes || defaultNote,
      verificationMode,
      snapCheck.value,
      loc?.lat ?? null,
      loc?.lng ?? null,
      loc?.accuracy ?? null
    );
  }

  const updated = db
    .prepare('SELECT * FROM attendance WHERE employee_id = ? AND work_date = ?')
    .get(req.user.employee_id, today);
  return res.status(201).json({ record: updated });
});

router.post('/check-out', requireAuth, (req, res) => {
  if (!req.user.employee_id) {
    return res.status(400).json({ error: 'No employee profile linked to this account.' });
  }

  const snapCheck = validateSnapshot(req.body?.snapshot_data_url);
  if (!snapCheck.ok) return res.status(400).json({ error: snapCheck.error });

  const locCheck = validateLocation(req.body?.location);
  if (!locCheck.ok) return res.status(400).json({ error: locCheck.error });

  const loc = locCheck.value;
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const timeStr = now.toTimeString().slice(0, 5);

  const existing = db
    .prepare('SELECT * FROM attendance WHERE employee_id = ? AND work_date = ?')
    .get(req.user.employee_id, today);

  if (!existing || !existing.check_in) {
    return res.status(400).json({ error: 'Please check in first before checking out.' });
  }

  const hoursWorked = computeHoursWorked(existing.check_in, timeStr);
  let nextStatus = existing.status;
  let durationNote = existing.notes || '';
  if (hoursWorked !== null) {
    let shiftLabel;
    if (hoursWorked < 4) {
      nextStatus = 'half_day';
      shiftLabel = `Short shift: ${hoursWorked.toFixed(2)}h worked (< 4h) — Half-day LOP`;
    } else if (hoursWorked < 7.5) {
      shiftLabel = `Short day: ${hoursWorked.toFixed(2)}h worked (4h–7.5h) — No LOP`;
    } else {
      shiftLabel = `Full shift: ${hoursWorked.toFixed(2)}h worked`;
    }
    durationNote = existing.notes ? `${existing.notes} | ${shiftLabel}` : shiftLabel;
  }

  if (snapCheck.value) {
    db.prepare(
      `UPDATE attendance
       SET check_out = ?, status = ?, notes = ?,
           verification_mode = 'camera_snapshot', check_out_snapshot = ?,
           check_out_lat = COALESCE(?, check_out_lat),
           check_out_lng = COALESCE(?, check_out_lng),
           check_out_accuracy = COALESCE(?, check_out_accuracy)
       WHERE id = ?`
    ).run(timeStr, nextStatus, durationNote, snapCheck.value, loc?.lat ?? null, loc?.lng ?? null, loc?.accuracy ?? null, existing.id);
  } else {
    db.prepare(
      `UPDATE attendance
       SET check_out = ?, status = ?, notes = ?,
           check_out_lat = COALESCE(?, check_out_lat),
           check_out_lng = COALESCE(?, check_out_lng),
           check_out_accuracy = COALESCE(?, check_out_accuracy)
       WHERE id = ?`
    ).run(timeStr, nextStatus, durationNote, loc?.lat ?? null, loc?.lng ?? null, loc?.accuracy ?? null, existing.id);
  }

  const updated = db.prepare('SELECT * FROM attendance WHERE id = ?').get(existing.id);
  return res.json({ record: updated, hours_worked: hoursWorked });
});

// HR / Manager can add or correct attendance entry
router.post('/manual', requireAuth, requireRoles('hr', 'manager'), (req, res) => {
  const { employee_id, work_date, check_in, check_out, status, notes } = req.body || {};
  if (!employee_id || !work_date || !status) {
    return res.status(400).json({ error: 'Employee, work date, and status are required.' });
  }
  if (!['present', 'late', 'half_day', 'absent', 'on_leave'].includes(status)) {
    return res.status(400).json({ error: 'Invalid attendance status.' });
  }

  db.prepare(
    `INSERT INTO attendance (employee_id, work_date, check_in, check_out, status, notes, source)
     VALUES (?, ?, ?, ?, ?, ?, 'hr_manual')
     ON CONFLICT(employee_id, work_date) DO UPDATE SET
       check_in = excluded.check_in,
       check_out = excluded.check_out,
       status = excluded.status,
       notes = excluded.notes,
       source = 'hr_manual'`
  ).run(
    Number(employee_id),
    String(work_date),
    check_in || null,
    check_out || null,
    status,
    notes ? String(notes).trim() : 'Manual entry'
  );

  const saved = db
    .prepare(
      `SELECT a.*, e.employee_code, e.full_name
       FROM attendance a
       JOIN employees e ON e.id = a.employee_id
       WHERE a.employee_id = ? AND a.work_date = ?`
    )
    .get(Number(employee_id), String(work_date));

  res.status(201).json({ record: saved });
});

export default router;
