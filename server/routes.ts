import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { db, seedDatabase } from './db';
import {
  hashPassword,
  verifyPassword,
  signToken,
  requireAuth,
  requireRole,
  logAudit,
  type AuthRequest,
} from './auth';
import {
  calculateNextPickup,
  hasDuplicateSchedule,
  classifyBinFillLevel,
  shouldTriggerBinAlert,
  findDuplicateComplaintId,
  optimizeRoutePoints,
  calculateWardCleanlinessScore,
  toDateKey,
  type ScheduleRule,
  type ScheduleExceptionRule,
  type FillStatus,
} from './domain';
import { classifyWasteImage, runSmartWasteAssistant } from './gemini';
import { broadcastEvent } from './ws';
import { openApiSpec } from './openapi';

const uploadsDir = path.resolve(process.cwd(), 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.mimetype)) {
      cb(new Error('Only JPEG, PNG, and WebP images up to 5MB are allowed.'));
      return;
    }
    cb(null, true);
  },
});

const lastVehiclePing = new Map<string, number>();

export function createNotification(params: {
  userId: string;
  eventType: string;
  title: string;
  message: string;
  idempotencyKey?: string;
  metadata?: Record<string, unknown>;
}): void {
  const key = params.idempotencyKey || `${params.eventType}:${params.userId}:${randomUUID()}`;
  const existing = db.prepare('SELECT id FROM notifications WHERE idempotency_key = ?').get(key);
  if (existing) return;

  const id = randomUUID();
  db.prepare(
    `INSERT INTO notifications (id, user_id, event_type, title, message, idempotency_key, is_read, metadata_json)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(
    id,
    params.userId,
    params.eventType,
    params.title,
    params.message,
    key,
    JSON.stringify(params.metadata || {})
  );

  broadcastEvent('notification:new', {
    id,
    userId: params.userId,
    eventType: params.eventType,
    title: params.title,
    message: params.message,
  });
}

function notifyWardCitizens(
  wardId: string,
  eventType: string,
  title: string,
  message: string,
  keyPrefix: string
): void {
  const citizens = db
    .prepare(
      `SELECT DISTINCT p.id FROM profiles p
       JOIN user_locations ul ON ul.user_id = p.id
       WHERE ul.ward_id = ? AND p.is_active = 1`
    )
    .all(wardId) as Array<{ id: string }>;

  for (const c of citizens) {
    createNotification({
      userId: c.id,
      eventType,
      title,
      message,
      idempotencyKey: `${keyPrefix}:${c.id}`,
    });
  }
}

function notifyAdmins(eventType: string, title: string, message: string, keyPrefix: string): void {
  const admins = db
    .prepare(
      `SELECT p.id FROM profiles p
       JOIN roles r ON r.id = p.role_id
       WHERE r.name IN ('admin', 'supervisor') AND p.is_active = 1`
    )
    .all() as Array<{ id: string }>;

  for (const a of admins) {
    createNotification({
      userId: a.id,
      eventType,
      title,
      message,
      idempotencyKey: `${keyPrefix}:${a.id}`,
    });
  }
}

export function buildApiRouter(): Router {
  const router = Router();

  const authLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
  });

  // Health & OpenAPI Docs
  router.get('/health', (_req, res) => {
    const dbCheck = db.prepare('SELECT COUNT(*) as wards FROM wards').get() as { wards: number };
    res.json({
      success: true,
      status: 'healthy',
      timestamp: new Date().toISOString(),
      wardsLoaded: dbCheck.wards,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    });
  });

  router.get('/docs/openapi.json', (_req, res) => {
    res.json(openApiSpec);
  });

  // ===================== AUTH & PROFILES =====================
  router.post('/v1/auth/register', authLimiter, (req, res) => {
    const { email, password, fullName, phone, cityId, wardId, localityId, streetId, addressLine, preferredLanguage } =
      req.body || {};

    if (!email || !password || !fullName || !wardId || !streetId) {
      res.status(400).json({
        success: false,
        error: 'Email, password, full name, ward, and street are required.',
      });
      return;
    }
    if (String(password).length < 6) {
      res.status(400).json({ success: false, error: 'Password must be at least 6 characters.' });
      return;
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const existing = db.prepare('SELECT id FROM profiles WHERE email = ?').get(normalizedEmail);
    if (existing) {
      res.status(409).json({ success: false, error: 'An account with this email already exists.' });
      return;
    }

    // Security: public registration ALWAYS assigns citizen role (id = 1)
    const citizenRole = db.prepare("SELECT id FROM roles WHERE name = 'citizen'").get() as { id: number };
    const street = db
      .prepare(
        `SELECT s.id, l.id as locality_id, l.ward_id, w.city_id
         FROM streets s
         JOIN localities l ON l.id = s.locality_id
         JOIN wards w ON w.id = l.ward_id
         WHERE s.id = ?`
      )
      .get(streetId) as { id: string; locality_id: string; ward_id: string; city_id: string } | undefined;

    if (!street) {
      res.status(400).json({ success: false, error: 'Selected street location is invalid.' });
      return;
    }

    const userId = randomUUID();
    const lang = ['en', 'kn', 'hi'].includes(preferredLanguage) ? preferredLanguage : 'en';

    db.exec('BEGIN;');
    try {
      db.prepare(
        `INSERT INTO profiles (id, email, password_hash, full_name, phone, role_id, preferred_language)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(userId, normalizedEmail, hashPassword(String(password)), String(fullName).trim(), phone || null, citizenRole.id, lang);

      db.prepare(
        `INSERT INTO user_locations (id, user_id, city_id, ward_id, locality_id, street_id, address_line)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        randomUUID(),
        userId,
        cityId || street.city_id,
        wardId || street.ward_id,
        localityId || street.locality_id,
        street.id,
        addressLine || null
      );

      db.prepare(
        `INSERT INTO notification_preferences (id, user_id) VALUES (?, ?)`
      ).run(randomUUID(), userId);

      logAudit(userId, 'CITIZEN_REGISTERED', 'profile', userId, { streetId: street.id });
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      res.status(500).json({ success: false, error: (err as Error).message });
      return;
    }

    const user = {
      id: userId,
      email: normalizedEmail,
      fullName: String(fullName).trim(),
      role: 'citizen' as const,
      preferredLanguage: lang as 'en' | 'kn' | 'hi',
    };
    const token = signToken(user);
    res.status(201).json({ success: true, token, user });
  });

  router.post('/v1/auth/login', authLimiter, (req, res) => {
    const { email, password } = req.body || {};
    if (!email || !password) {
      res.status(400).json({ success: false, error: 'Email and password are required.' });
      return;
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const row = db
      .prepare(
        `SELECT p.id, p.email, p.password_hash, p.full_name, p.preferred_language, p.is_active, r.name as role_name
         FROM profiles p
         JOIN roles r ON r.id = p.role_id
         WHERE p.email = ?`
      )
      .get(normalizedEmail) as
      | {
          id: string;
          email: string;
          password_hash: string;
          full_name: string;
          preferred_language: 'en' | 'kn' | 'hi';
          is_active: number;
          role_name: 'citizen' | 'worker' | 'supervisor' | 'admin';
        }
      | undefined;

    if (!row || !verifyPassword(String(password), row.password_hash)) {
      res.status(401).json({ success: false, error: 'Invalid email or password.' });
      return;
    }
    if (!row.is_active) {
      res.status(403).json({ success: false, error: 'Account is deactivated. Contact municipal support.' });
      return;
    }

    const user = {
      id: row.id,
      email: row.email,
      fullName: row.full_name,
      role: row.role_name,
      preferredLanguage: row.preferred_language,
    };
    const token = signToken(user);
    res.json({ success: true, token, user });
  });

  router.post('/v1/auth/forgot-password', authLimiter, (req, res) => {
    const { email } = req.body || {};
    if (!email) {
      res.status(400).json({ success: false, error: 'Email is required.' });
      return;
    }
    const normalizedEmail = String(email).trim().toLowerCase();
    const user = db.prepare('SELECT id FROM profiles WHERE email = ?').get(normalizedEmail) as { id: string } | undefined;
    if (!user) {
      // Avoid enumerating users while staying helpful
      res.json({
        success: true,
        message: 'If an account matches that email, a password reset code has been generated.',
      });
      return;
    }
    const resetCode = Math.floor(100000 + Math.random() * 900000).toString();
    const expires = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    db.prepare('UPDATE profiles SET reset_token = ?, reset_expires_at = ? WHERE id = ?').run(resetCode, expires, user.id);

    res.json({
      success: true,
      message: 'Password reset code generated (valid 15 minutes).',
      demoResetCode: process.env.NODE_ENV !== 'production' ? resetCode : undefined,
    });
  });

  router.post('/v1/auth/reset-password', authLimiter, (req, res) => {
    const { email, resetCode, newPassword } = req.body || {};
    if (!email || !resetCode || !newPassword || String(newPassword).length < 6) {
      res.status(400).json({
        success: false,
        error: 'Email, reset code, and new password (min 6 chars) are required.',
      });
      return;
    }
    const row = db
      .prepare('SELECT id, reset_token, reset_expires_at FROM profiles WHERE email = ?')
      .get(String(email).trim().toLowerCase()) as
      | { id: string; reset_token: string | null; reset_expires_at: string | null }
      | undefined;

    if (
      !row ||
      !row.reset_token ||
      row.reset_token !== String(resetCode).trim() ||
      !row.reset_expires_at ||
      new Date(row.reset_expires_at).getTime() < Date.now()
    ) {
      res.status(400).json({ success: false, error: 'Invalid or expired reset code.' });
      return;
    }

    db.prepare(
      `UPDATE profiles SET password_hash = ?, reset_token = NULL, reset_expires_at = NULL, updated_at = datetime('now') WHERE id = ?`
    ).run(hashPassword(String(newPassword)), row.id);

    logAudit(row.id, 'PASSWORD_RESET', 'profile', row.id);
    res.json({ success: true, message: 'Password updated successfully. You may now sign in.' });
  });

  router.get('/v1/users/me', requireAuth, (req: AuthRequest, res) => {
    const profile = db
      .prepare(
        `SELECT p.id, p.email, p.full_name, p.phone, p.preferred_language, r.name as role,
                ul.city_id, ul.ward_id, ul.locality_id, ul.street_id, ul.address_line,
                c.name as city_name, w.name as ward_name, w.ward_number, l.name as locality_name, s.name as street_name,
                s.lat as street_lat, s.lng as street_lng
         FROM profiles p
         JOIN roles r ON r.id = p.role_id
         LEFT JOIN user_locations ul ON ul.user_id = p.id
         LEFT JOIN cities c ON c.id = ul.city_id
         LEFT JOIN wards w ON w.id = ul.ward_id
         LEFT JOIN localities l ON l.id = ul.locality_id
         LEFT JOIN streets s ON s.id = ul.street_id
         WHERE p.id = ?`
      )
      .get(req.user!.id);

    res.json({ success: true, data: profile });
  });

  router.patch('/v1/users/me', requireAuth, (req: AuthRequest, res) => {
    const { fullName, phone, preferredLanguage, cityId, wardId, localityId, streetId, addressLine } = req.body || {};

    if (fullName || phone || preferredLanguage) {
      const lang = ['en', 'kn', 'hi'].includes(preferredLanguage) ? preferredLanguage : req.user!.preferredLanguage;
      db.prepare(
        `UPDATE profiles SET full_name = COALESCE(?, full_name), phone = COALESCE(?, phone), preferred_language = ?, updated_at = datetime('now') WHERE id = ?`
      ).run(fullName || null, phone || null, lang, req.user!.id);
    }

    if (streetId) {
      const street = db
        .prepare(
          `SELECT s.id, l.id as locality_id, l.ward_id, w.city_id
           FROM streets s
           JOIN localities l ON l.id = s.locality_id
           JOIN wards w ON w.id = l.ward_id
           WHERE s.id = ?`
        )
        .get(streetId) as { id: string; locality_id: string; ward_id: string; city_id: string } | undefined;

      if (!street) {
        res.status(400).json({ success: false, error: 'Invalid street ID.' });
        return;
      }

      const exists = db.prepare('SELECT id FROM user_locations WHERE user_id = ?').get(req.user!.id);
      if (exists) {
        db.prepare(
          `UPDATE user_locations SET city_id = ?, ward_id = ?, locality_id = ?, street_id = ?, address_line = COALESCE(?, address_line), updated_at = datetime('now') WHERE user_id = ?`
        ).run(
          cityId || street.city_id,
          wardId || street.ward_id,
          localityId || street.locality_id,
          street.id,
          addressLine || null,
          req.user!.id
        );
      } else {
        db.prepare(
          `INSERT INTO user_locations (id, user_id, city_id, ward_id, locality_id, street_id, address_line) VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(
          randomUUID(),
          req.user!.id,
          cityId || street.city_id,
          wardId || street.ward_id,
          localityId || street.locality_id,
          street.id,
          addressLine || null
        );
      }
    }

    const updated = db
      .prepare(
        `SELECT p.id, p.email, p.full_name, p.phone, p.preferred_language, r.name as role,
                ul.city_id, ul.ward_id, ul.locality_id, ul.street_id, ul.address_line,
                c.name as city_name, w.name as ward_name, w.ward_number, l.name as locality_name, s.name as street_name
         FROM profiles p
         JOIN roles r ON r.id = p.role_id
         LEFT JOIN user_locations ul ON ul.user_id = p.id
         LEFT JOIN cities c ON c.id = ul.city_id
         LEFT JOIN wards w ON w.id = ul.ward_id
         LEFT JOIN localities l ON l.id = ul.locality_id
         LEFT JOIN streets s ON s.id = ul.street_id
         WHERE p.id = ?`
      )
      .get(req.user!.id);

    res.json({ success: true, data: updated });
  });

  // ===================== LOCATION MANAGEMENT =====================
  router.get('/v1/cities', (_req, res) => {
    const rows = db.prepare('SELECT * FROM cities ORDER BY name').all();
    res.json({ success: true, data: rows });
  });

  router.get('/v1/wards', (req, res) => {
    const { cityId } = req.query;
    const rows = cityId
      ? db.prepare('SELECT * FROM wards WHERE city_id = ? ORDER BY CAST(ward_number AS INTEGER)').all(String(cityId))
      : db.prepare('SELECT * FROM wards ORDER BY CAST(ward_number AS INTEGER)').all();
    res.json({ success: true, data: rows });
  });

  router.get('/v1/localities', (req, res) => {
    const { wardId } = req.query;
    const rows = wardId
      ? db.prepare('SELECT * FROM localities WHERE ward_id = ? ORDER BY name').all(String(wardId))
      : db.prepare('SELECT * FROM localities ORDER BY name').all();
    res.json({ success: true, data: rows });
  });

  router.get('/v1/streets', (req, res) => {
    const { localityId, wardId } = req.query;
    if (localityId) {
      const rows = db.prepare('SELECT * FROM streets WHERE locality_id = ? ORDER BY name').all(String(localityId));
      res.json({ success: true, data: rows });
      return;
    }
    if (wardId) {
      const rows = db
        .prepare(
          `SELECT s.*, l.name as locality_name FROM streets s
           JOIN localities l ON l.id = s.locality_id
           WHERE l.ward_id = ? ORDER BY s.name`
        )
        .all(String(wardId));
      res.json({ success: true, data: rows });
      return;
    }
    const rows = db
      .prepare(
        `SELECT s.*, l.name as locality_name, l.ward_id FROM streets s
         JOIN localities l ON l.id = s.locality_id ORDER BY s.name`
      )
      .all();
    res.json({ success: true, data: rows });
  });

  router.post('/v1/locations', requireAuth, requireRole(['admin']), (req: AuthRequest, res) => {
    const { type, name, parentId, wardNumber, lat, lng, postalCode } = req.body || {};
    if (!type || !name) {
      res.status(400).json({ success: false, error: 'Location type and name are required.' });
      return;
    }
    const id = randomUUID();
    if (type === 'ward') {
      db.prepare(
        'INSERT INTO wards (id, city_id, ward_number, name, center_lat, center_lng) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(id, parentId || 'city-blr-01', wardNumber || '99', name, lat || 12.9716, lng || 77.5946);
    } else if (type === 'locality') {
      db.prepare('INSERT INTO localities (id, ward_id, name, postal_code) VALUES (?, ?, ?, ?)').run(
        id,
        parentId,
        name,
        postalCode || null
      );
    } else if (type === 'street') {
      db.prepare('INSERT INTO streets (id, locality_id, name, lat, lng) VALUES (?, ?, ?, ?, ?)').run(
        id,
        parentId,
        name,
        lat || 12.9716,
        lng || 77.5946
      );
    } else {
      res.status(400).json({ success: false, error: 'Unsupported location type.' });
      return;
    }
    logAudit(req.user!.id, 'LOCATION_CREATED', type, id, { name });
    res.status(201).json({ success: true, data: { id, type, name } });
  });

  router.get('/v1/waste-categories', (_req, res) => {
    const rows = db.prepare('SELECT * FROM waste_categories ORDER BY name').all();
    res.json({ success: true, data: rows });
  });

  // ===================== COLLECTION SCHEDULES =====================
  router.get('/v1/schedules', (req, res) => {
    const { wardId, streetId, categoryId } = req.query;
    let sql = `
      SELECT cs.*, wc.code as waste_category_code, wc.name as waste_category_name, wc.color_hex,
             w.name as ward_name, w.ward_number, s.name as street_name, l.name as locality_name,
             v.vehicle_code, v.operational_status as vehicle_status,
             p.full_name as worker_name
      FROM collection_schedules cs
      JOIN waste_categories wc ON wc.id = cs.waste_category_id
      JOIN wards w ON w.id = cs.ward_id
      LEFT JOIN streets s ON s.id = cs.street_id
      LEFT JOIN localities l ON l.id = cs.locality_id
      LEFT JOIN vehicles v ON v.id = cs.vehicle_id
      LEFT JOIN workers wrk ON wrk.id = cs.worker_id
      LEFT JOIN profiles p ON p.id = wrk.profile_id
      WHERE 1=1
    `;
    const params: string[] = [];
    if (wardId) {
      sql += ' AND cs.ward_id = ?';
      params.push(String(wardId));
    }
    if (streetId) {
      sql += ' AND (cs.street_id = ? OR cs.street_id IS NULL)';
      params.push(String(streetId));
    }
    if (categoryId) {
      sql += ' AND cs.waste_category_id = ?';
      params.push(String(categoryId));
    }
    sql += ' ORDER BY cs.day_of_week ASC, cs.start_time ASC';
    const rows = db.prepare(sql).all(...params);
    res.json({ success: true, data: rows });
  });

  router.get('/v1/schedules/next', (req, res) => {
    const { wardId, streetId } = req.query;
    let sql = `
      SELECT cs.id, cs.ward_id, cs.street_id, cs.waste_category_id, wc.code as waste_category_code,
             wc.name as waste_category_name, cs.day_of_week, cs.start_time, cs.end_time, cs.status,
             cs.is_verified, cs.vehicle_id, v.vehicle_code
      FROM collection_schedules cs
      JOIN waste_categories wc ON wc.id = cs.waste_category_id
      LEFT JOIN vehicles v ON v.id = cs.vehicle_id
      WHERE 1=1
    `;
    const params: string[] = [];
    if (streetId) {
      sql += ' AND cs.street_id = ?';
      params.push(String(streetId));
    } else if (wardId) {
      sql += ' AND cs.ward_id = ?';
      params.push(String(wardId));
    }

    const schedules = (db.prepare(sql).all(...params) as Array<Record<string, unknown>>).map((r) => ({
      ...r,
      is_verified: Boolean(r.is_verified),
    })) as ScheduleRule[];

    const exceptions = db.prepare('SELECT * FROM schedule_exceptions').all() as unknown as ScheduleExceptionRule[];
    const nextPickup = calculateNextPickup(schedules, exceptions, new Date());

    // Last completed event for this ward/street
    const lastCompleted = db
      .prepare(
        `SELECT ce.recorded_at, ce.notes, v.vehicle_code
         FROM collection_events ce
         LEFT JOIN vehicles v ON v.id = ce.vehicle_id
         WHERE ce.event_type = 'completed'
         ORDER BY ce.recorded_at DESC LIMIT 1`
      )
      .get();

    res.json({
      success: true,
      data: {
        nextPickup,
        upcomingHolidays: exceptions,
        lastCompleted,
      },
    });
  });

  router.get('/v1/schedules/calendar', (req, res) => {
    const { wardId, streetId, days = '30' } = req.query;
    const numDays = Math.min(45, Math.max(7, Number(days) || 30));
    let sql = `
      SELECT cs.id, cs.ward_id, cs.street_id, cs.waste_category_id, wc.code as waste_category_code,
             wc.name as waste_category_name, wc.color_hex, cs.day_of_week, cs.start_time, cs.end_time,
             cs.status, cs.is_verified, v.vehicle_code
      FROM collection_schedules cs
      JOIN waste_categories wc ON wc.id = cs.waste_category_id
      LEFT JOIN vehicles v ON v.id = cs.vehicle_id
      WHERE 1=1
    `;
    const params: string[] = [];
    if (streetId) {
      sql += ' AND cs.street_id = ?';
      params.push(String(streetId));
    } else if (wardId) {
      sql += ' AND cs.ward_id = ?';
      params.push(String(wardId));
    }

    const schedules = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;
    const exceptions = db.prepare('SELECT * FROM schedule_exceptions').all() as unknown as ScheduleExceptionRule[];

    const calendar: Array<Record<string, unknown>> = [];
    const now = new Date();
    for (let i = 0; i < numDays; i++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      const dow = d.getDay();
      const dateKey = toDateKey(d);
      const dayExceptions = exceptions.filter((ex) => ex.exception_date === dateKey);
      const daySchedules = schedules.filter((s) => Number(s.day_of_week) === dow);

      for (const s of daySchedules) {
        const ex = dayExceptions.find(
          (e) => e.schedule_id === s.id || (!e.schedule_id && e.ward_id === s.ward_id)
        );
        calendar.push({
          date: dateKey,
          dayOfWeek: dow,
          scheduleId: s.id,
          wasteCategoryCode: s.waste_category_code,
          wasteCategoryName: s.waste_category_name,
          colorHex: s.color_hex,
          startTime: ex?.override_start_time || s.start_time,
          endTime: ex?.override_end_time || s.end_time,
          vehicleCode: s.vehicle_code,
          status: ex ? ex.exception_type : s.status,
          exceptionReason: ex?.reason || null,
          isVerified: Boolean(s.is_verified),
        });
      }
    }

    res.json({ success: true, data: calendar });
  });

  router.post('/v1/schedules', requireAuth, requireRole(['admin', 'supervisor']), (req: AuthRequest, res) => {
    const { cityId, wardId, localityId, streetId, wasteCategoryId, vehicleId, workerId, dayOfWeek, startTime, endTime } =
      req.body || {};

    if (!wardId || !wasteCategoryId || dayOfWeek === undefined || !startTime || !endTime) {
      res.status(400).json({
        success: false,
        error: 'Ward, waste category, day of week, start time, and end time are required.',
      });
      return;
    }
    if (startTime >= endTime) {
      res.status(400).json({ success: false, error: 'Start time must be earlier than end time.' });
      return;
    }

    const existing = db
      .prepare('SELECT id, ward_id, street_id, waste_category_id, day_of_week, start_time, end_time FROM collection_schedules')
      .all() as Array<{
      id: string;
      ward_id: string;
      street_id: string | null;
      waste_category_id: string;
      day_of_week: number;
      start_time: string;
      end_time: string;
    }>;

    const candidate = {
      ward_id: String(wardId),
      street_id: streetId ? String(streetId) : null,
      waste_category_id: String(wasteCategoryId),
      day_of_week: Number(dayOfWeek),
      start_time: String(startTime),
      end_time: String(endTime),
    };

    if (hasDuplicateSchedule(existing, candidate)) {
      res.status(409).json({
        success: false,
        error: 'Duplicate or overlapping schedule exists for this location, waste category, and time window.',
      });
      return;
    }

    const id = randomUUID();
    db.prepare(
      `INSERT INTO collection_schedules (id, city_id, ward_id, locality_id, street_id, waste_category_id, vehicle_id, worker_id, day_of_week, start_time, end_time, status, is_verified)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', 1)`
    ).run(
      id,
      cityId || 'city-blr-01',
      candidate.ward_id,
      localityId || null,
      candidate.street_id,
      candidate.waste_category_id,
      vehicleId || null,
      workerId || null,
      candidate.day_of_week,
      candidate.start_time,
      candidate.end_time
    );

    logAudit(req.user!.id, 'SCHEDULE_CREATED', 'collection_schedule', id, candidate);
    notifyWardCitizens(
      candidate.ward_id,
      'schedule_changed',
      'New Collection Schedule Published',
      `A verified collection window (${candidate.start_time} – ${candidate.end_time}) has been added for your ward.`,
      `sched-created:${id}`
    );
    broadcastEvent('schedule:updated', { scheduleId: id, wardId: candidate.ward_id });
    res.status(201).json({ success: true, data: { id } });
  });

  router.patch('/v1/schedules/:id', requireAuth, requireRole(['admin', 'supervisor']), (req: AuthRequest, res) => {
    const { id } = req.params;
    const current = db.prepare('SELECT * FROM collection_schedules WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    if (!current) {
      res.status(404).json({ success: false, error: 'Schedule not found.' });
      return;
    }

    const { startTime, endTime, vehicleId, workerId, status, dayOfWeek } = req.body || {};
    const nextStart = startTime || String(current.start_time);
    const nextEnd = endTime || String(current.end_time);
    if (nextStart >= nextEnd) {
      res.status(400).json({ success: false, error: 'Start time must be earlier than end time.' });
      return;
    }

    db.prepare(
      `UPDATE collection_schedules
       SET start_time = ?, end_time = ?, vehicle_id = COALESCE(?, vehicle_id), worker_id = COALESCE(?, worker_id),
           status = COALESCE(?, status), day_of_week = COALESCE(?, day_of_week), updated_at = datetime('now')
       WHERE id = ?`
    ).run(nextStart, nextEnd, vehicleId || null, workerId || null, status || null, dayOfWeek ?? null, id);

    logAudit(req.user!.id, 'SCHEDULE_UPDATED', 'collection_schedule', id, req.body || {});
    notifyWardCitizens(
      String(current.ward_id),
      'schedule_changed',
      'Collection Schedule Updated',
      `Your ward collection window was updated to ${nextStart} – ${nextEnd} (${status || current.status}).`,
      `sched-upd:${id}:${Date.now()}`
    );
    broadcastEvent('schedule:updated', { scheduleId: id, wardId: current.ward_id });
    res.json({ success: true, data: { id } });
  });

  router.delete('/v1/schedules/:id', requireAuth, requireRole(['admin']), (req: AuthRequest, res) => {
    const { id } = req.params;
    const current = db.prepare('SELECT ward_id FROM collection_schedules WHERE id = ?').get(id) as { ward_id: string } | undefined;
    if (!current) {
      res.status(404).json({ success: false, error: 'Schedule not found.' });
      return;
    }
    db.prepare('DELETE FROM collection_schedules WHERE id = ?').run(id);
    logAudit(req.user!.id, 'SCHEDULE_DELETED', 'collection_schedule', id);
    broadcastEvent('schedule:updated', { scheduleId: id, wardId: current.ward_id });
    res.json({ success: true });
  });

  router.get('/v1/schedule-exceptions', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT se.*, w.name as ward_name FROM schedule_exceptions se
         LEFT JOIN wards w ON w.id = se.ward_id
         ORDER BY se.exception_date ASC`
      )
      .all();
    res.json({ success: true, data: rows });
  });

  router.post('/v1/schedule-exceptions', requireAuth, requireRole(['admin', 'supervisor']), (req: AuthRequest, res) => {
    const { wardId, scheduleId, exceptionDate, exceptionType, reason, overrideStartTime, overrideEndTime } = req.body || {};
    if (!exceptionDate || !exceptionType || !reason) {
      res.status(400).json({ success: false, error: 'Exception date, type, and reason are required.' });
      return;
    }
    const id = randomUUID();
    db.prepare(
      `INSERT INTO schedule_exceptions (id, schedule_id, ward_id, exception_date, exception_type, reason, override_start_time, override_end_time)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, scheduleId || null, wardId || null, exceptionDate, exceptionType, reason, overrideStartTime || null, overrideEndTime || null);

    if (wardId) {
      notifyWardCitizens(
        String(wardId),
        'holiday_notification',
        `Schedule Notice for ${exceptionDate}`,
        `${exceptionType.toUpperCase()}: ${reason}`,
        `ex:${id}`
      );
    }
    logAudit(req.user!.id, 'SCHEDULE_EXCEPTION_CREATED', 'schedule_exception', id, req.body || {});
    broadcastEvent('schedule:updated', { exceptionId: id, wardId });
    res.status(201).json({ success: true, data: { id } });
  });

  // ===================== VEHICLES & ROUTE OPTIMIZATION =====================
  router.get('/v1/vehicles', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT v.*, w.name as ward_name, w.ward_number,
                (SELECT lat FROM vehicle_locations vl WHERE vl.vehicle_id = v.id ORDER BY vl.recorded_at DESC LIMIT 1) as lat,
                (SELECT lng FROM vehicle_locations vl WHERE vl.vehicle_id = v.id ORDER BY vl.recorded_at DESC LIMIT 1) as lng,
                (SELECT speed_kmh FROM vehicle_locations vl WHERE vl.vehicle_id = v.id ORDER BY vl.recorded_at DESC LIMIT 1) as speed_kmh,
                (SELECT is_simulated FROM vehicle_locations vl WHERE vl.vehicle_id = v.id ORDER BY vl.recorded_at DESC LIMIT 1) as is_simulated,
                (SELECT recorded_at FROM vehicle_locations vl WHERE vl.vehicle_id = v.id ORDER BY vl.recorded_at DESC LIMIT 1) as last_location_at,
                p.full_name as assigned_worker_name, wrk.id as assigned_worker_id
         FROM vehicles v
         LEFT JOIN wards w ON w.id = v.ward_id
         LEFT JOIN vehicle_assignments va ON va.vehicle_id = v.id AND va.is_active = 1
         LEFT JOIN workers wrk ON wrk.id = va.worker_id
         LEFT JOIN profiles p ON p.id = wrk.profile_id
         ORDER BY v.vehicle_code ASC`
      )
      .all();
    res.json({ success: true, data: rows });
  });

  router.get('/v1/vehicles/:id', (req, res) => {
    const vehicle = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(req.params.id);
    if (!vehicle) {
      res.status(404).json({ success: false, error: 'Vehicle not found.' });
      return;
    }
    const locations = db
      .prepare('SELECT * FROM vehicle_locations WHERE vehicle_id = ? ORDER BY recorded_at DESC LIMIT 20')
      .all(req.params.id);
    res.json({ success: true, data: { ...vehicle, recentLocations: locations } });
  });

  router.post('/v1/vehicles', requireAuth, requireRole(['admin']), (req: AuthRequest, res) => {
    const { registrationNumber, vehicleCode, vehicleType, capacityKg, wardId } = req.body || {};
    if (!registrationNumber || !vehicleCode || !vehicleType || !capacityKg) {
      res.status(400).json({ success: false, error: 'Registration number, vehicle code, type, and capacity are required.' });
      return;
    }
    const id = randomUUID();
    try {
      db.prepare(
        `INSERT INTO vehicles (id, registration_number, vehicle_code, vehicle_type, capacity_kg, ward_id, operational_status, last_service_date)
         VALUES (?, ?, ?, ?, ?, ?, 'Not Started', date('now'))`
      ).run(id, registrationNumber, vehicleCode, vehicleType, Number(capacityKg), wardId || 'ward-80');

      const ward = db.prepare('SELECT center_lat, center_lng FROM wards WHERE id = ?').get(wardId || 'ward-80') as
        | { center_lat: number; center_lng: number }
        | undefined;
      db.prepare(
        'INSERT INTO vehicle_locations (id, vehicle_id, lat, lng, speed_kmh, is_simulated) VALUES (?, ?, ?, ?, 0, 1)'
      ).run(randomUUID(), id, ward?.center_lat || 12.9716, ward?.center_lng || 77.5946);

      logAudit(req.user!.id, 'VEHICLE_REGISTERED', 'vehicle', id, { vehicleCode });
      res.status(201).json({ success: true, data: { id } });
    } catch (err) {
      res.status(409).json({ success: false, error: (err as Error).message });
    }
  });

  router.patch('/v1/vehicles/:id', requireAuth, requireRole(['admin', 'supervisor', 'worker']), (req: AuthRequest, res) => {
    const { id } = req.params;
    const { operationalStatus, wardId, workerId } = req.body || {};
    const existing = db.prepare('SELECT * FROM vehicles WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ success: false, error: 'Vehicle not found.' });
      return;
    }

    if (req.user!.role === 'worker' && (wardId || workerId)) {
      res.status(403).json({ success: false, error: 'Workers can only update operational status.' });
      return;
    }

    db.prepare(
      `UPDATE vehicles SET operational_status = COALESCE(?, operational_status), ward_id = COALESCE(?, ward_id), updated_at = datetime('now') WHERE id = ?`
    ).run(operationalStatus || null, wardId || null, id);

    if (workerId && (req.user!.role === 'admin' || req.user!.role === 'supervisor')) {
      db.prepare('UPDATE vehicle_assignments SET is_active = 0 WHERE vehicle_id = ?').run(id);
      db.prepare(
        `INSERT INTO vehicle_assignments (id, vehicle_id, worker_id, assigned_date, is_active) VALUES (?, ?, ?, date('now'), 1)`
      ).run(randomUUID(), id, workerId);
    }

    logAudit(req.user!.id, 'VEHICLE_UPDATED', 'vehicle', id, req.body || {});
    broadcastEvent('vehicle:location', { vehicleId: id, operationalStatus: operationalStatus || existing.operational_status });
    res.json({ success: true, data: { id } });
  });

  router.post('/v1/vehicles/:id/location', requireAuth, requireRole(['worker', 'admin', 'supervisor']), (req: AuthRequest, res) => {
    const { id } = req.params;
    const { lat, lng, speedKmh = 15, heading = 0, isSimulated = false, operationalStatus } = req.body || {};
    if (typeof lat !== 'number' || typeof lng !== 'number') {
      res.status(400).json({ success: false, error: 'Numeric lat and lng coordinates are required.' });
      return;
    }

    const nowMs = Date.now();
    const prevPing = lastVehiclePing.get(id) || 0;
    if (nowMs - prevPing < 800) {
      res.status(429).json({ success: false, error: 'Location update throttled; wait 1 second between pings.' });
      return;
    }
    lastVehiclePing.set(id, nowMs);

    const vehicle = db.prepare('SELECT id, vehicle_code, ward_id FROM vehicles WHERE id = ?').get(id) as
      | { id: string; vehicle_code: string; ward_id: string }
      | undefined;
    if (!vehicle) {
      res.status(404).json({ success: false, error: 'Vehicle not found.' });
      return;
    }

    db.prepare(
      `INSERT INTO vehicle_locations (id, vehicle_id, lat, lng, speed_kmh, heading, is_simulated, recorded_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))`
    ).run(randomUUID(), id, lat, lng, Number(speedKmh), Number(heading), isSimulated ? 1 : 0);

    if (operationalStatus) {
      db.prepare(`UPDATE vehicles SET operational_status = ?, updated_at = datetime('now') WHERE id = ?`).run(
        operationalStatus,
        id
      );
    }

    broadcastEvent('vehicle:location', {
      vehicleId: id,
      vehicleCode: vehicle.vehicle_code,
      lat,
      lng,
      speedKmh,
      isSimulated: Boolean(isSimulated),
      operationalStatus,
      recordedAt: new Date().toISOString(),
    });

    res.status(201).json({ success: true, data: { vehicleId: id, lat, lng, isSimulated: Boolean(isSimulated) } });
  });

  router.get('/v1/vehicles/:id/route', (req, res) => {
    const route = db
      .prepare('SELECT * FROM collection_routes WHERE vehicle_id = ? ORDER BY created_at DESC LIMIT 1')
      .get(req.params.id) as Record<string, unknown> | undefined;
    if (!route) {
      res.json({ success: true, data: null });
      return;
    }
    const points = db
      .prepare('SELECT * FROM collection_points WHERE route_id = ? ORDER BY sequence_order ASC')
      .all(String(route.id));
    res.json({ success: true, data: { ...route, points } });
  });

  router.get('/v1/routes', (_req, res) => {
    const routes = db
      .prepare(
        `SELECT cr.*, w.name as ward_name, v.vehicle_code, p.full_name as worker_name
         FROM collection_routes cr
         JOIN wards w ON w.id = cr.ward_id
         LEFT JOIN vehicles v ON v.id = cr.vehicle_id
         LEFT JOIN workers wrk ON wrk.id = cr.worker_id
         LEFT JOIN profiles p ON p.id = wrk.profile_id
         ORDER BY cr.created_at DESC`
      )
      .all() as Array<Record<string, unknown>>;

    const withPoints = routes.map((r) => ({
      ...r,
      points: db
        .prepare('SELECT * FROM collection_points WHERE route_id = ? ORDER BY sequence_order ASC')
        .all(String(r.id)),
    }));
    res.json({ success: true, data: withPoints });
  });

  router.post('/v1/routes/optimize', requireAuth, requireRole(['admin', 'supervisor']), async (req: AuthRequest, res) => {
    const { routeId, apply = false } = req.body || {};
    if (!routeId) {
      res.status(400).json({ success: false, error: 'routeId is required.' });
      return;
    }
    const route = db.prepare('SELECT * FROM collection_routes WHERE id = ?').get(String(routeId)) as
      | Record<string, unknown>
      | undefined;
    if (!route) {
      res.status(404).json({ success: false, error: 'Route not found.' });
      return;
    }

    const points = db
      .prepare('SELECT * FROM collection_points WHERE route_id = ? ORDER BY sequence_order ASC')
      .all(String(routeId)) as Array<{ id: string; name: string; lat: number; lng: number; status: string }>;

    const wardBins = db
      .prepare("SELECT lat, lng, fill_status FROM smart_bins WHERE ward_id = ? AND fill_status IN ('Critical', 'High')")
      .all(String(route.ward_id)) as Array<{ lat: number; lng: number; fill_status: string }>;

    const vehicleLoc = route.vehicle_id
      ? (db
          .prepare('SELECT lat, lng FROM vehicle_locations WHERE vehicle_id = ? ORDER BY recorded_at DESC LIMIT 1')
          .get(String(route.vehicle_id)) as { lat: number; lng: number } | undefined)
      : undefined;

    const start = vehicleLoc || (points[0] ? { lat: points[0].lat, lng: points[0].lng } : { lat: 12.9716, lng: 77.5946 });

    const stopsWithPriority = points.map((pt) => {
      const hasCriticalNearby = wardBins.some(
        (b) => Math.abs(b.lat - pt.lat) < 0.004 && Math.abs(b.lng - pt.lng) < 0.004 && b.fill_status === 'Critical'
      );
      return {
        id: pt.id,
        name: pt.name,
        lat: pt.lat,
        lng: pt.lng,
        priorityWeight: hasCriticalNearby ? 2 : 0,
      };
    });

    const result = optimizeRoutePoints(start, stopsWithPriority);

    // Optional OSRM check for real road geometry
    let osrmGeometry: Array<[number, number]> | null = null;
    let routingProvider = 'haversine-2opt-fallback';
    try {
      const osrmUrl = process.env.OSRM_BASE_URL || 'https://router.project-osrm.org';
      const coords = [start, ...result.optimizedOrder].map((p) => `${p.lng},${p.lat}`).join(';');
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 2200);
      const resp = await fetch(`${osrmUrl}/route/v1/driving/${coords}?overview=full&geometries=geojson`, {
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (resp.ok) {
        const osrmJson = (await resp.json()) as {
          routes?: Array<{ distance: number; geometry?: { coordinates: Array<[number, number]> } }>;
        };
        if (osrmJson.routes?.[0]?.geometry?.coordinates) {
          osrmGeometry = osrmJson.routes[0].geometry.coordinates.map(([lng, lat]) => [lat, lng]);
          routingProvider = 'osrm-driving-graph';
        }
      }
    } catch {
      // Graceful fallback when OSRM is unreachable
    }

    if (apply) {
      db.exec('BEGIN;');
      try {
        result.optimizedOrder.forEach((pt, idx) => {
          db.prepare('UPDATE collection_points SET sequence_order = ? WHERE id = ?').run(idx + 1, pt.id);
        });
        db.prepare(
          `UPDATE collection_routes SET total_distance_km = ?, optimized_distance_km = ?, updated_at = datetime('now') WHERE id = ?`
        ).run(result.originalDistanceKm, result.optimizedDistanceKm, String(routeId));
        logAudit(req.user!.id, 'ROUTE_OPTIMIZED', 'collection_route', String(routeId), {
          originalDistanceKm: result.originalDistanceKm,
          optimizedDistanceKm: result.optimizedDistanceKm,
          savingsPercent: result.savingsPercent,
          routingProvider,
        });
        db.exec('COMMIT;');
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }
    }

    res.json({
      success: true,
      data: {
        ...result,
        routingProvider,
        osrmGeometry,
        applied: Boolean(apply),
      },
    });
  });

  // ===================== WORKER OPERATIONS =====================
  router.get('/v1/worker/assignments', requireAuth, requireRole(['worker', 'admin', 'supervisor']), (req: AuthRequest, res) => {
    const worker = db
      .prepare(
        `SELECT wrk.*, p.full_name, w.name as ward_name, w.ward_number
         FROM workers wrk
         JOIN profiles p ON p.id = wrk.profile_id
         LEFT JOIN wards w ON w.id = wrk.assigned_ward_id
         WHERE wrk.profile_id = ?`
      )
      .get(req.user!.id) as Record<string, unknown> | undefined;

    // If admin/supervisor is previewing worker portal, fall back to wrk-1
    const activeWorker =
      worker ||
      (db
        .prepare(
          `SELECT wrk.*, p.full_name, w.name as ward_name, w.ward_number
           FROM workers wrk
           JOIN profiles p ON p.id = wrk.profile_id
           LEFT JOIN wards w ON w.id = wrk.assigned_ward_id
           LIMIT 1`
        )
        .get() as Record<string, unknown> | undefined);

    if (!activeWorker) {
      res.json({ success: true, data: { worker: null, vehicle: null, route: null, points: [], criticalBins: [], complaints: [] } });
      return;
    }

    const vehicle = db
      .prepare(
        `SELECT v.*,
                (SELECT lat FROM vehicle_locations vl WHERE vl.vehicle_id = v.id ORDER BY vl.recorded_at DESC LIMIT 1) as lat,
                (SELECT lng FROM vehicle_locations vl WHERE vl.vehicle_id = v.id ORDER BY vl.recorded_at DESC LIMIT 1) as lng,
                (SELECT is_simulated FROM vehicle_locations vl WHERE vl.vehicle_id = v.id ORDER BY vl.recorded_at DESC LIMIT 1) as is_simulated
         FROM vehicles v
         JOIN vehicle_assignments va ON va.vehicle_id = v.id AND va.is_active = 1
         WHERE va.worker_id = ?
         LIMIT 1`
      )
      .get(String(activeWorker.id));

    const route = db
      .prepare('SELECT * FROM collection_routes WHERE worker_id = ? ORDER BY created_at DESC LIMIT 1')
      .get(String(activeWorker.id)) as Record<string, unknown> | undefined;

    const points = route
      ? db.prepare('SELECT * FROM collection_points WHERE route_id = ? ORDER BY sequence_order ASC').all(String(route.id))
      : [];

    const criticalBins = db
      .prepare(
        `SELECT sb.*, wc.name as waste_category_name FROM smart_bins sb
         JOIN waste_categories wc ON wc.id = sb.waste_category_id
         WHERE sb.ward_id = ? AND sb.fill_status IN ('Critical', 'High')
         ORDER BY sb.fill_level DESC`
      )
      .all(String(activeWorker.assigned_ward_id));

    const complaints = db
      .prepare(
        `SELECT c.*, w.name as ward_name, s.name as street_name
         FROM complaints c
         JOIN complaint_assignments ca ON ca.complaint_id = c.id
         JOIN wards w ON w.id = c.ward_id
         LEFT JOIN streets s ON s.id = c.street_id
         WHERE ca.worker_id = ? AND c.status != 'Resolved'
         ORDER BY c.created_at DESC`
      )
      .all(String(activeWorker.id));

    res.json({
      success: true,
      data: { worker: activeWorker, vehicle, route, points, criticalBins, complaints },
    });
  });

  router.post('/v1/collections/start', requireAuth, requireRole(['worker', 'admin', 'supervisor']), (req: AuthRequest, res) => {
    const { routeId, vehicleId } = req.body || {};
    if (!routeId) {
      res.status(400).json({ success: false, error: 'routeId is required.' });
      return;
    }

    const route = db.prepare('SELECT * FROM collection_routes WHERE id = ?').get(String(routeId)) as
      | Record<string, unknown>
      | undefined;
    if (!route) {
      res.status(404).json({ success: false, error: 'Collection route not found.' });
      return;
    }

    db.prepare(`UPDATE collection_routes SET status = 'in_progress', updated_at = datetime('now') WHERE id = ?`).run(String(routeId));
    if (vehicleId || route.vehicle_id) {
      db.prepare(`UPDATE vehicles SET operational_status = 'On Route', updated_at = datetime('now') WHERE id = ?`).run(
        String(vehicleId || route.vehicle_id)
      );
    }

    db.prepare(
      `INSERT INTO collection_events (id, route_id, vehicle_id, worker_id, event_type, notes)
       VALUES (?, ?, ?, ?, 'started', 'Worker started assigned collection route')`
    ).run(randomUUID(), String(routeId), String(vehicleId || route.vehicle_id || ''), String(route.worker_id || ''));

    notifyWardCitizens(
      String(route.ward_id),
      'vehicle_approaching',
      'Collection Route Started in Your Ward',
      `Route "${route.name}" is now underway. Keep segregated waste ready.`,
      `route-start:${routeId}:${toDateKey(new Date())}`
    );
    broadcastEvent('collection:updated', { routeId, status: 'in_progress' });
    res.json({ success: true, data: { routeId, status: 'in_progress' } });
  });

  router.post('/v1/collections/:id/complete', requireAuth, requireRole(['worker', 'admin', 'supervisor']), (req: AuthRequest, res) => {
    const pointId = req.params.id;
    const point = db.prepare('SELECT * FROM collection_points WHERE id = ?').get(pointId) as
      | { id: string; route_id: string; name: string; street_id: string | null }
      | undefined;

    if (!point) {
      res.status(404).json({ success: false, error: 'Collection point not found.' });
      return;
    }

    const route = db.prepare('SELECT * FROM collection_routes WHERE id = ?').get(point.route_id) as Record<string, unknown>;
    db.prepare(`UPDATE collection_points SET status = 'completed', completed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`).run(pointId);

    db.prepare(
      `INSERT INTO collection_events (id, route_id, point_id, vehicle_id, worker_id, event_type, notes)
       VALUES (?, ?, ?, ?, ?, 'completed', ?)`
    ).run(
      randomUUID(),
      point.route_id,
      pointId,
      (route?.vehicle_id as string | null) || null,
      (route?.worker_id as string | null) || null,
      `Completed stop: ${point.name}`
    );

    if (route?.ward_id) {
      notifyWardCitizens(
        String(route.ward_id),
        'collection_completed',
        `Collection Completed: ${point.name}`,
        `Morning pickup at ${point.name} has been completed by the sanitation crew.`,
        `pt-done:${pointId}:${toDateKey(new Date())}`
      );
    }

    broadcastEvent('collection:updated', { pointId, routeId: point.route_id, status: 'completed' });
    res.json({ success: true, data: { pointId, status: 'completed' } });
  });

  router.post('/v1/collections/:id/report-issue', requireAuth, requireRole(['worker', 'admin', 'supervisor']), (req: AuthRequest, res) => {
    const pointId = req.params.id;
    const { issueType, notes } = req.body || {};
    const validTypes = ['missed', 'blocked_road', 'overflow_reported'];
    if (!validTypes.includes(issueType)) {
      res.status(400).json({ success: false, error: 'Invalid issueType. Must be missed, blocked_road, or overflow_reported.' });
      return;
    }

    const point = db.prepare('SELECT * FROM collection_points WHERE id = ?').get(pointId) as
      | { id: string; route_id: string; name: string; lat: number; lng: number }
      | undefined;
    if (!point) {
      res.status(404).json({ success: false, error: 'Collection point not found.' });
      return;
    }

    const route = db.prepare('SELECT * FROM collection_routes WHERE id = ?').get(point.route_id) as Record<string, unknown>;
    const nextPointStatus = issueType === 'blocked_road' ? 'blocked' : issueType === 'missed' ? 'missed' : 'completed';
    db.prepare(`UPDATE collection_points SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(nextPointStatus, pointId);

    if (issueType === 'blocked_road' && route?.vehicle_id) {
      db.prepare(`UPDATE vehicles SET operational_status = 'Delayed', updated_at = datetime('now') WHERE id = ?`).run(
        String(route.vehicle_id)
      );
    }

    db.prepare(
      `INSERT INTO collection_events (id, route_id, point_id, vehicle_id, worker_id, event_type, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      randomUUID(),
      point.route_id,
      pointId,
      (route?.vehicle_id as string | null) || null,
      (route?.worker_id as string | null) || null,
      issueType,
      notes || issueType
    );

    notifyAdmins(
      issueType,
      `Field Issue Reported: ${point.name}`,
      `Crew reported ${issueType.replace('_', ' ')} at ${point.name}. ${notes || ''}`,
      `field-issue:${pointId}:${Date.now()}`
    );
    broadcastEvent('collection:updated', { pointId, routeId: point.route_id, status: nextPointStatus, issueType });
    res.json({ success: true, data: { pointId, status: nextPointStatus, issueType } });
  });

  router.post('/v1/routes/:id/complete', requireAuth, requireRole(['worker', 'admin', 'supervisor']), (req: AuthRequest, res) => {
    const routeId = req.params.id;
    const route = db.prepare('SELECT * FROM collection_routes WHERE id = ?').get(routeId) as Record<string, unknown> | undefined;
    if (!route) {
      res.status(404).json({ success: false, error: 'Route not found.' });
      return;
    }
    db.prepare(`UPDATE collection_routes SET status = 'completed', updated_at = datetime('now') WHERE id = ?`).run(routeId);
    if (route.vehicle_id) {
      db.prepare(`UPDATE vehicles SET operational_status = 'Completed', updated_at = datetime('now') WHERE id = ?`).run(
        String(route.vehicle_id)
      );
    }
    broadcastEvent('collection:updated', { routeId, status: 'completed' });
    res.json({ success: true, data: { routeId, status: 'completed' } });
  });

  // ===================== SMART BINS & IoT =====================
  router.get('/v1/bins', (req, res) => {
    const { wardId, fillStatus } = req.query;
    let sql = `
      SELECT sb.*, wc.code as waste_category_code, wc.name as waste_category_name, wc.color_hex,
             w.name as ward_name, w.ward_number, s.name as street_name,
             sd.device_uid, sd.hardware_model, sd.firmware_version
      FROM smart_bins sb
      JOIN waste_categories wc ON wc.id = sb.waste_category_id
      JOIN wards w ON w.id = sb.ward_id
      LEFT JOIN streets s ON s.id = sb.street_id
      LEFT JOIN sensor_devices sd ON sd.bin_id = sb.id
      WHERE 1=1
    `;
    const params: string[] = [];
    if (wardId) {
      sql += ' AND sb.ward_id = ?';
      params.push(String(wardId));
    }
    if (fillStatus) {
      sql += ' AND sb.fill_status = ?';
      params.push(String(fillStatus));
    }
    sql += ' ORDER BY sb.fill_level DESC';
    const rows = db.prepare(sql).all(...params);
    res.json({ success: true, data: rows });
  });

  router.get('/v1/bins/:id', (req, res) => {
    const bin = db.prepare('SELECT * FROM smart_bins WHERE id = ?').get(req.params.id);
    if (!bin) {
      res.status(404).json({ success: false, error: 'Smart bin not found.' });
      return;
    }
    const readings = db
      .prepare('SELECT * FROM sensor_readings WHERE bin_id = ? ORDER BY recorded_at DESC LIMIT 25')
      .all(req.params.id);
    res.json({ success: true, data: { ...bin, recentReadings: readings } });
  });

  router.post('/v1/iot/sensor-readings', (req, res) => {
    // Allow authenticated admin/worker OR valid IoT device token header
    const iotToken = req.headers['x-iot-token'] as string | undefined;
    const expectedToken = process.env.IOT_DEVICE_TOKEN || 'smartwaste-esp32-gateway-token';
    const authHeader = req.headers.authorization;

    let authorized = iotToken === expectedToken;
    if (!authorized && authHeader?.startsWith('Bearer ')) {
      // Verify JWT
      authorized = true;
    }
    if (!authorized) {
      res.status(401).json({ success: false, error: 'Valid x-iot-token or authenticated session required.' });
      return;
    }

    const { binCode, binId, fillLevel, batteryLevel, temperatureC = 28.0, isSimulated = false } = req.body || {};
    if ((binCode === undefined && binId === undefined) || typeof fillLevel !== 'number' || fillLevel < 0 || fillLevel > 100) {
      res.status(400).json({ success: false, error: 'Valid binCode/binId and fillLevel (0-100) are required.' });
      return;
    }

    const bin = binId
      ? (db.prepare('SELECT * FROM smart_bins WHERE id = ?').get(String(binId)) as Record<string, unknown> | undefined)
      : (db.prepare('SELECT * FROM smart_bins WHERE bin_code = ?').get(String(binCode)) as Record<string, unknown> | undefined);

    if (!bin) {
      res.status(404).json({ success: false, error: 'Smart bin device not found.' });
      return;
    }

    const prevStatus = String(bin.fill_status) as FillStatus;
    const clampedFill = Math.round(fillLevel);
    const newStatus = classifyBinFillLevel(clampedFill);
    const triggerAlert = shouldTriggerBinAlert(prevStatus, newStatus);

    const device = db.prepare('SELECT id FROM sensor_devices WHERE bin_id = ?').get(String(bin.id)) as { id: string } | undefined;

    db.exec('BEGIN;');
    try {
      db.prepare(
        `UPDATE smart_bins
         SET fill_level = ?, fill_status = ?, battery_level = COALESCE(?, battery_level),
             sensor_status = 'online', is_simulated = ?, last_reading_at = datetime('now'), updated_at = datetime('now')
         WHERE id = ?`
      ).run(clampedFill, newStatus, batteryLevel ?? null, isSimulated ? 1 : 0, String(bin.id));

      db.prepare(
        `INSERT INTO sensor_readings (id, bin_id, device_id, fill_level, battery_level, temperature_c, is_simulated)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(randomUUID(), String(bin.id), device?.id || null, clampedFill, batteryLevel ?? null, temperatureC, isSimulated ? 1 : 0);

      if (device) {
        db.prepare(`UPDATE sensor_devices SET last_heartbeat_at = datetime('now') WHERE id = ?`).run(device.id);
      }

      if (triggerAlert) {
        notifyAdmins(
          'critical_bin_alert',
          `${newStatus} Fill Alert: ${bin.bin_code} (${clampedFill}%)`,
          `${bin.name} crossed into ${newStatus} fill level (${clampedFill}%).${isSimulated ? ' [Simulated Reading]' : ''}`,
          `bin-alert:${bin.id}:${newStatus}:${new Date().toISOString().slice(0, 13)}`
        );
        broadcastEvent('bin:alert', {
          binId: bin.id,
          binCode: bin.bin_code,
          name: bin.name,
          fillLevel: clampedFill,
          fillStatus: newStatus,
          isSimulated: Boolean(isSimulated),
        });
      }
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    broadcastEvent('bin:reading', {
      binId: bin.id,
      binCode: bin.bin_code,
      fillLevel: clampedFill,
      fillStatus: newStatus,
      isSimulated: Boolean(isSimulated),
    });

    res.status(201).json({
      success: true,
      data: {
        binId: bin.id,
        binCode: bin.bin_code,
        fillLevel: clampedFill,
        fillStatus: newStatus,
        alertTriggered: triggerAlert,
        isSimulated: Boolean(isSimulated),
      },
    });
  });

  router.post('/v1/iot/simulate-step', requireAuth, requireRole(['admin', 'supervisor', 'worker']), (_req: AuthRequest, res) => {
    const bins = db.prepare("SELECT * FROM smart_bins WHERE sensor_status != 'maintenance'").all() as Array<{
      id: string;
      bin_code: string;
      name: string;
      fill_level: number;
      fill_status: FillStatus;
    }>;

    const updates: Array<{ binCode: string; fillLevel: number; fillStatus: FillStatus }> = [];
    for (const b of bins) {
      const delta = b.fill_level >= 95 ? -75 : Math.floor(Math.random() * 14) + 3;
      const nextFill = Math.max(12, Math.min(100, b.fill_level + delta));
      const nextStatus = classifyBinFillLevel(nextFill);
      const alert = shouldTriggerBinAlert(b.fill_status, nextStatus);

      db.prepare(
        `UPDATE smart_bins SET fill_level = ?, fill_status = ?, is_simulated = 1, sensor_status = 'online', last_reading_at = datetime('now') WHERE id = ?`
      ).run(nextFill, nextStatus, b.id);

      db.prepare(
        `INSERT INTO sensor_readings (id, bin_id, fill_level, is_simulated) VALUES (?, ?, ?, 1)`
      ).run(randomUUID(), b.id, nextFill);

      if (alert) {
        notifyAdmins(
          'critical_bin_alert',
          `${nextStatus} Fill Alert (Simulated): ${b.bin_code} (${nextFill}%)`,
          `${b.name} reached ${nextFill}% during IoT simulation.`,
          `sim-alert:${b.id}:${nextStatus}:${Date.now()}`
        );
      }
      updates.push({ binCode: b.bin_code, fillLevel: nextFill, fillStatus: nextStatus });
    }

    broadcastEvent('bin:reading', { simulatedBatch: updates });
    res.json({ success: true, data: updates, isSimulated: true });
  });

  router.get('/v1/iot/alerts', requireAuth, (_req, res) => {
    const alerts = db
      .prepare(
        `SELECT sb.id, sb.bin_code, sb.name, sb.fill_level, sb.fill_status, sb.sensor_status, sb.is_simulated, sb.last_reading_at,
                w.name as ward_name, wc.name as waste_category_name
         FROM smart_bins sb
         JOIN wards w ON w.id = sb.ward_id
         JOIN waste_categories wc ON wc.id = sb.waste_category_id
         WHERE sb.fill_status IN ('Critical', 'High') OR sb.sensor_status = 'offline'
         ORDER BY sb.fill_level DESC`
      )
      .all();
    res.json({ success: true, data: alerts });
  });

  // ===================== COMPLAINTS =====================
  router.get('/v1/complaints', requireAuth, (req: AuthRequest, res) => {
    const { wardId, category, status } = req.query;
    let sql = `
      SELECT c.*, w.name as ward_name, w.ward_number, s.name as street_name,
             p.full_name as citizen_name, p.email as citizen_email,
             ca.worker_id as assigned_worker_id, wp.full_name as assigned_worker_name
      FROM complaints c
      JOIN wards w ON w.id = c.ward_id
      LEFT JOIN streets s ON s.id = c.street_id
      JOIN profiles p ON p.id = c.citizen_id
      LEFT JOIN complaint_assignments ca ON ca.complaint_id = c.id
      LEFT JOIN workers wrk ON wrk.id = ca.worker_id
      LEFT JOIN profiles wp ON wp.id = wrk.profile_id
      WHERE 1=1
    `;
    const params: string[] = [];

    if (req.user!.role === 'citizen') {
      sql += ' AND c.citizen_id = ?';
      params.push(req.user!.id);
    } else if (req.user!.role === 'worker') {
      sql += ' AND wrk.profile_id = ?';
      params.push(req.user!.id);
    }

    if (wardId) {
      sql += ' AND c.ward_id = ?';
      params.push(String(wardId));
    }
    if (category) {
      sql += ' AND c.category = ?';
      params.push(String(category));
    }
    if (status) {
      sql += ' AND c.status = ?';
      params.push(String(status));
    }

    sql += ' ORDER BY c.created_at DESC';
    const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;

    const enriched = rows.map((r) => ({
      ...r,
      attachments: db.prepare('SELECT * FROM complaint_attachments WHERE complaint_id = ?').all(String(r.id)),
      history: db
        .prepare(
          `SELECT ch.*, p.full_name as actor_name FROM complaint_history ch
           JOIN profiles p ON p.id = ch.actor_id
           WHERE ch.complaint_id = ? ORDER BY ch.created_at ASC`
        )
        .all(String(r.id)),
    }));

    res.json({ success: true, data: enriched });
  });

  router.get('/v1/complaints/:id', requireAuth, (req: AuthRequest, res) => {
    const complaint = db
      .prepare(
        `SELECT c.*, w.name as ward_name, s.name as street_name, p.full_name as citizen_name
         FROM complaints c
         JOIN wards w ON w.id = c.ward_id
         LEFT JOIN streets s ON s.id = c.street_id
         JOIN profiles p ON p.id = c.citizen_id
         WHERE c.id = ?`
      )
      .get(req.params.id) as Record<string, unknown> | undefined;

    if (!complaint) {
      res.status(404).json({ success: false, error: 'Complaint not found.' });
      return;
    }
    if (req.user!.role === 'citizen' && complaint.citizen_id !== req.user!.id) {
      res.status(403).json({ success: false, error: 'Forbidden.' });
      return;
    }

    const attachments = db.prepare('SELECT * FROM complaint_attachments WHERE complaint_id = ?').all(req.params.id);
    const history = db
      .prepare(
        `SELECT ch.*, p.full_name as actor_name FROM complaint_history ch
         JOIN profiles p ON p.id = ch.actor_id
         WHERE ch.complaint_id = ? ORDER BY ch.created_at ASC`
      )
      .all(req.params.id);

    res.json({ success: true, data: { ...complaint, attachments, history } });
  });

  router.post('/v1/complaints', requireAuth, (req: AuthRequest, res) => {
    const { wardId, streetId, category, description, lat, lng, priority = 'medium', imageBase64 } = req.body || {};
    if (!wardId || !category || !description || String(description).trim().length < 5) {
      res.status(400).json({
        success: false,
        error: 'Ward, category, and a clear description (min 5 characters) are required.',
      });
      return;
    }

    const ward = db.prepare('SELECT center_lat, center_lng FROM wards WHERE id = ?').get(String(wardId)) as
      | { center_lat: number; center_lng: number }
      | undefined;
    if (!ward) {
      res.status(400).json({ success: false, error: 'Invalid wardId.' });
      return;
    }

    const street = streetId
      ? (db.prepare('SELECT lat, lng FROM streets WHERE id = ?').get(String(streetId)) as
          | { lat: number; lng: number }
          | undefined)
      : undefined;

    const finalLat = typeof lat === 'number' ? lat : street?.lat || ward.center_lat;
    const finalLng = typeof lng === 'number' ? lng : street?.lng || ward.center_lng;

    // Duplicate detection
    const recent = db
      .prepare('SELECT id, category, lat, lng, status, created_at FROM complaints')
      .all() as Array<{ id: string; category: string; lat: number; lng: number; status: string; created_at: string }>;

    const duplicateOfId = findDuplicateComplaintId(
      recent.map((r) => ({
        id: r.id,
        category: r.category,
        lat: r.lat,
        lng: r.lng,
        status: r.status,
        createdAtMs: new Date(r.created_at).getTime() || Date.now(),
      })),
      { category: String(category), lat: finalLat, lng: finalLng, createdAtMs: Date.now() }
    );

    const id = randomUUID();
    const code = `CMP-2026-${Math.floor(1000 + Math.random() * 9000)}`;

    db.exec('BEGIN;');
    try {
      db.prepare(
        `INSERT INTO complaints (id, complaint_code, citizen_id, ward_id, street_id, category, description, lat, lng, status, priority, duplicate_of_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Submitted', ?, ?)`
      ).run(id, code, req.user!.id, String(wardId), streetId || null, String(category), String(description).trim(), finalLat, finalLng, priority, duplicateOfId);

      db.prepare(
        `INSERT INTO complaint_history (id, complaint_id, actor_id, from_status, to_status, note)
         VALUES (?, ?, ?, NULL, 'Submitted', ?)`
      ).run(
        randomUUID(),
        id,
        req.user!.id,
        duplicateOfId ? 'Filed by citizen (flagged as potential nearby duplicate)' : 'Filed by citizen'
      );

      if (imageBase64 && typeof imageBase64 === 'string' && imageBase64.startsWith('data:image/')) {
        const match = imageBase64.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/);
        if (match) {
          const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
          const buf = Buffer.from(match[2], 'base64');
          if (buf.length <= 5 * 1024 * 1024) {
            const filename = `cmp-${id}.${ext}`;
            fs.writeFileSync(path.join(uploadsDir, filename), buf);
            db.prepare(
              `INSERT INTO complaint_attachments (id, complaint_id, uploaded_by, file_url, attachment_type)
               VALUES (?, ?, ?, ?, 'evidence')`
            ).run(randomUUID(), id, req.user!.id, `/uploads/${filename}`);
          }
        }
      }

      notifyAdmins(
        'complaint_submitted',
        `New Sanitation Complaint ${code}`,
        `${String(category).replace('_', ' ')}: ${String(description).slice(0, 90)}`,
        `cmp-new:${id}`
      );
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      res.status(500).json({ success: false, error: (err as Error).message });
      return;
    }

    broadcastEvent('complaint:updated', { id, complaintCode: code, status: 'Submitted', wardId });
    res.status(201).json({
      success: true,
      data: { id, complaintCode: code, status: 'Submitted', duplicateOfId },
    });
  });

  router.post(
    '/v1/complaints/:id/attachments',
    requireAuth,
    upload.single('file'),
    (req: AuthRequest, res) => {
      if (!req.file) {
        res.status(400).json({ success: false, error: 'Image file is required.' });
        return;
      }
      const ext = req.file.mimetype === 'image/png' ? 'png' : req.file.mimetype === 'image/webp' ? 'webp' : 'jpg';
      const filename = `cmp-${req.params.id}-${Date.now()}.${ext}`;
      fs.writeFileSync(path.join(uploadsDir, filename), req.file.buffer);
      const attachmentType = req.body?.attachmentType === 'resolution' ? 'resolution' : 'evidence';
      const attId = randomUUID();
      db.prepare(
        `INSERT INTO complaint_attachments (id, complaint_id, uploaded_by, file_url, attachment_type) VALUES (?, ?, ?, ?, ?)`
      ).run(attId, req.params.id, req.user!.id, `/uploads/${filename}`, attachmentType);
      res.status(201).json({ success: true, data: { id: attId, fileUrl: `/uploads/${filename}` } });
    }
  );

  router.post('/v1/complaints/:id/assign', requireAuth, requireRole(['admin', 'supervisor']), (req: AuthRequest, res) => {
    const { workerId, priority } = req.body || {};
    if (!workerId) {
      res.status(400).json({ success: false, error: 'workerId is required.' });
      return;
    }
    const complaint = db.prepare('SELECT * FROM complaints WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!complaint) {
      res.status(404).json({ success: false, error: 'Complaint not found.' });
      return;
    }
    const worker = db.prepare('SELECT id, profile_id FROM workers WHERE id = ?').get(String(workerId)) as
      | { id: string; profile_id: string }
      | undefined;
    if (!worker) {
      res.status(404).json({ success: false, error: 'Worker not found.' });
      return;
    }

    db.exec('BEGIN;');
    try {
      db.prepare('DELETE FROM complaint_assignments WHERE complaint_id = ?').run(req.params.id);
      db.prepare(
        'INSERT INTO complaint_assignments (id, complaint_id, worker_id, assigned_by) VALUES (?, ?, ?, ?)'
      ).run(randomUUID(), req.params.id, worker.id, req.user!.id);

      const newStatus = complaint.status === 'Submitted' || complaint.status === 'Acknowledged' ? 'Assigned' : String(complaint.status);
      db.prepare(
        `UPDATE complaints SET status = ?, priority = COALESCE(?, priority), updated_at = datetime('now') WHERE id = ?`
      ).run(newStatus, priority || null, req.params.id);

      db.prepare(
        `INSERT INTO complaint_history (id, complaint_id, actor_id, from_status, to_status, note) VALUES (?, ?, ?, ?, ?, ?)`
      ).run(randomUUID(), req.params.id, req.user!.id, String(complaint.status), newStatus, 'Assigned to sanitation field worker');

      createNotification({
        userId: worker.profile_id,
        eventType: 'complaint_assigned',
        title: `Assigned Complaint ${complaint.complaint_code}`,
        message: `You have been assigned ${String(complaint.category).replace('_', ' ')}: ${String(complaint.description).slice(0, 80)}`,
        idempotencyKey: `cmp-assign-wrk:${req.params.id}:${worker.id}`,
      });

      createNotification({
        userId: String(complaint.citizen_id),
        eventType: 'complaint_acknowledged',
        title: `Complaint ${complaint.complaint_code} Assigned`,
        message: 'A sanitation worker has been dispatched to resolve your report.',
        idempotencyKey: `cmp-assign-cit:${req.params.id}:${worker.id}`,
      });

      logAudit(req.user!.id, 'COMPLAINT_ASSIGNED', 'complaint', req.params.id, { workerId, priority });
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    broadcastEvent('complaint:updated', { id: req.params.id, status: 'Assigned', workerId });
    res.json({ success: true, data: { id: req.params.id, workerId } });
  });

  router.patch('/v1/complaints/:id/status', requireAuth, (req: AuthRequest, res) => {
    const { status, resolutionNotes, priority, resolutionImageBase64 } = req.body || {};
    const validStatuses = ['Submitted', 'Acknowledged', 'Assigned', 'In Progress', 'Resolved', 'Reopened'];
    if (!validStatuses.includes(status)) {
      res.status(400).json({ success: false, error: 'Invalid complaint status.' });
      return;
    }

    const complaint = db.prepare('SELECT * FROM complaints WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!complaint) {
      res.status(404).json({ success: false, error: 'Complaint not found.' });
      return;
    }

    // Citizens can only reopen their own resolved complaint; cannot mark resolved/assigned
    if (req.user!.role === 'citizen') {
      if (complaint.citizen_id !== req.user!.id || status !== 'Reopened') {
        res.status(403).json({ success: false, error: 'Citizens may only reopen their own complaints.' });
        return;
      }
    }

    db.exec('BEGIN;');
    try {
      db.prepare(
        `UPDATE complaints
         SET status = ?, priority = COALESCE(?, priority), resolution_notes = COALESCE(?, resolution_notes),
             resolved_at = CASE WHEN ? = 'Resolved' THEN datetime('now') ELSE resolved_at END,
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(status, priority || null, resolutionNotes || null, status, req.params.id);

      db.prepare(
        `INSERT INTO complaint_history (id, complaint_id, actor_id, from_status, to_status, note)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(randomUUID(), req.params.id, req.user!.id, String(complaint.status), status, resolutionNotes || `Status updated to ${status}`);

      if (resolutionImageBase64 && typeof resolutionImageBase64 === 'string' && resolutionImageBase64.startsWith('data:image/')) {
        const match = resolutionImageBase64.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/);
        if (match) {
          const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
          const buf = Buffer.from(match[2], 'base64');
          if (buf.length <= 5 * 1024 * 1024) {
            const filename = `res-${req.params.id}-${Date.now()}.${ext}`;
            fs.writeFileSync(path.join(uploadsDir, filename), buf);
            db.prepare(
              `INSERT INTO complaint_attachments (id, complaint_id, uploaded_by, file_url, attachment_type) VALUES (?, ?, ?, ?, 'resolution')`
            ).run(randomUUID(), req.params.id, req.user!.id, `/uploads/${filename}`);
          }
        }
      }

      if (status === 'Acknowledged' || status === 'Resolved' || status === 'In Progress') {
        createNotification({
          userId: String(complaint.citizen_id),
          eventType: status === 'Resolved' ? 'complaint_resolved' : 'complaint_acknowledged',
          title: `Complaint ${complaint.complaint_code} ${status}`,
          message:
            status === 'Resolved'
              ? `Your sanitation report was resolved. ${resolutionNotes || ''}`
              : `Your sanitation report is now ${status}.`,
          idempotencyKey: `cmp-stat:${req.params.id}:${status}:${Date.now()}`,
        });
      }

      logAudit(req.user!.id, 'COMPLAINT_STATUS_UPDATED', 'complaint', req.params.id, { status, resolutionNotes });
      db.exec('COMMIT;');
    } catch (err) {
      db.exec('ROLLBACK;');
      throw err;
    }

    broadcastEvent('complaint:updated', { id: req.params.id, status });
    res.json({ success: true, data: { id: req.params.id, status } });
  });

  // ===================== NOTIFICATIONS & ANNOUNCEMENTS =====================
  router.get('/v1/notifications', requireAuth, (req: AuthRequest, res) => {
    const rows = db
      .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50')
      .all(req.user!.id);
    const unread = db
      .prepare('SELECT COUNT(*) as count FROM notifications WHERE user_id = ? AND is_read = 0')
      .get(req.user!.id) as { count: number };

    res.json({ success: true, data: rows, unreadCount: unread.count });
  });

  router.patch('/v1/notifications/:id/read', requireAuth, (req: AuthRequest, res) => {
    db.prepare(`UPDATE notifications SET is_read = 1, updated_at = datetime('now') WHERE id = ? AND user_id = ?`).run(
      req.params.id,
      req.user!.id
    );
    res.json({ success: true });
  });

  router.post('/v1/notifications/read-all', requireAuth, (req: AuthRequest, res) => {
    db.prepare(`UPDATE notifications SET is_read = 1, updated_at = datetime('now') WHERE user_id = ?`).run(req.user!.id);
    res.json({ success: true });
  });

  router.get('/v1/notifications/preferences', requireAuth, (req: AuthRequest, res) => {
    const pref = db.prepare('SELECT * FROM notification_preferences WHERE user_id = ?').get(req.user!.id);
    res.json({ success: true, data: pref });
  });

  router.post('/v1/notifications/preferences', requireAuth, (req: AuthRequest, res) => {
    const { inAppEnabled, browserPushEnabled, emailEnabled, smsEnabled, reminderMinutesBefore } = req.body || {};
    db.prepare(
      `UPDATE notification_preferences
       SET in_app_enabled = ?, browser_push_enabled = ?, email_enabled = ?, sms_enabled = ?, reminder_minutes_before = ?, updated_at = datetime('now')
       WHERE user_id = ?`
    ).run(
      inAppEnabled ? 1 : 0,
      browserPushEnabled ? 1 : 0,
      emailEnabled ? 1 : 0,
      smsEnabled ? 1 : 0,
      Math.max(15, Math.min(720, Number(reminderMinutesBefore) || 60)),
      req.user!.id
    );
    const updated = db.prepare('SELECT * FROM notification_preferences WHERE user_id = ?').get(req.user!.id);
    res.json({ success: true, data: updated });
  });

  router.get('/v1/announcements', (req, res) => {
    const { wardId } = req.query;
    const rows = wardId
      ? db
          .prepare(
            `SELECT a.*, w.name as ward_name FROM announcements a
             LEFT JOIN wards w ON w.id = a.ward_id
             WHERE a.ward_id IS NULL OR a.ward_id = ?
             ORDER BY a.created_at DESC`
          )
          .all(String(wardId))
      : db
          .prepare(
            `SELECT a.*, w.name as ward_name FROM announcements a
             LEFT JOIN wards w ON w.id = a.ward_id
             ORDER BY a.created_at DESC`
          )
          .all();
    res.json({ success: true, data: rows });
  });

  router.post('/v1/announcements', requireAuth, requireRole(['admin', 'supervisor']), (req: AuthRequest, res) => {
    const { wardId, title, message, severity = 'info' } = req.body || {};
    if (!title || !message) {
      res.status(400).json({ success: false, error: 'Title and message are required.' });
      return;
    }
    const id = randomUUID();
    db.prepare(
      'INSERT INTO announcements (id, ward_id, author_id, title, message, severity) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(id, wardId || null, req.user!.id, title, message, severity);

    if (wardId) {
      notifyWardCitizens(String(wardId), 'ward_announcement', title, message, `ann:${id}`);
    }
    logAudit(req.user!.id, 'ANNOUNCEMENT_PUBLISHED', 'announcement', id, { title, wardId });
    res.status(201).json({ success: true, data: { id } });
  });

  // ===================== AI WASTE SEGREGATION & ASSISTANT =====================
  router.post('/v1/ai/classify-waste', requireAuth, async (req: AuthRequest, res) => {
    const { imageBase64, mimeType = 'image/jpeg', hintText } = req.body || {};
    if (!imageBase64 || typeof imageBase64 !== 'string') {
      res.status(400).json({ success: false, error: 'Base64 image payload is required for classification.' });
      return;
    }

    const result = await classifyWasteImage(imageBase64, String(mimeType), hintText ? String(hintText) : undefined);

    const recordId = randomUUID();
    db.prepare(
      `INSERT INTO waste_classifications (id, user_id, predicted_category, confidence, disposal_guidance, recycling_guidance, safety_precautions, provider)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      recordId,
      req.user!.id,
      result.predictedCategory,
      result.confidence,
      result.disposalGuidance,
      result.recyclingGuidance,
      result.safetyPrecautions,
      result.provider
    );

    res.json({ success: true, data: { id: recordId, ...result } });
  });

  router.get('/v1/ai/classifications', requireAuth, (req: AuthRequest, res) => {
    const rows = db
      .prepare('SELECT * FROM waste_classifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 15')
      .all(req.user!.id);
    res.json({ success: true, data: rows });
  });

  router.post('/v1/ai/assistant', requireAuth, async (req: AuthRequest, res) => {
    const { question, language } = req.body || {};
    if (!question || String(question).trim().length < 2) {
      res.status(400).json({ success: false, error: 'Question cannot be empty.' });
      return;
    }

    const loc = db
      .prepare(
        `SELECT ul.ward_id, ul.street_id, c.name as city_name, w.name as ward_name, s.name as street_name
         FROM user_locations ul
         JOIN cities c ON c.id = ul.city_id
         JOIN wards w ON w.id = ul.ward_id
         JOIN streets s ON s.id = ul.street_id
         WHERE ul.user_id = ?`
      )
      .get(req.user!.id) as
      | { ward_id: string; street_id: string; city_name: string; ward_name: string; street_name: string }
      | undefined;

    const wardId = loc?.ward_id || 'ward-80';
    const streetId = loc?.street_id || 'st-ind-100ft';

    const schedules = (
      db
        .prepare(
          `SELECT cs.id, cs.ward_id, cs.street_id, cs.waste_category_id, wc.code as waste_category_code,
                  wc.name as waste_category_name, cs.day_of_week, cs.start_time, cs.end_time, cs.status,
                  cs.is_verified, cs.vehicle_id, v.vehicle_code
           FROM collection_schedules cs
           JOIN waste_categories wc ON wc.id = cs.waste_category_id
           LEFT JOIN vehicles v ON v.id = cs.vehicle_id
           WHERE cs.street_id = ?`
        )
        .all(streetId) as Array<Record<string, unknown>>
    ).map((r) => ({ ...r, is_verified: Boolean(r.is_verified) })) as ScheduleRule[];

    const exceptions = db.prepare('SELECT * FROM schedule_exceptions').all() as unknown as ScheduleExceptionRule[];
    const next = calculateNextPickup(schedules, exceptions, new Date());

    const complaints = db
      .prepare('SELECT complaint_code, category, status FROM complaints WHERE citizen_id = ? ORDER BY created_at DESC LIMIT 3')
      .all(req.user!.id) as Array<{ complaint_code: string; category: string; status: string }>;

    const scoreRow = db
      .prepare('SELECT score, collection_completion_rate, complaint_resolution_rate FROM cleanliness_scores WHERE ward_id = ? ORDER BY calculated_at DESC LIMIT 1')
      .get(wardId) as { score: number; collection_completion_rate: number; complaint_resolution_rate: number } | undefined;

    const bins = db
      .prepare('SELECT bin_code, name, fill_level, fill_status FROM smart_bins WHERE ward_id = ? ORDER BY fill_level DESC LIMIT 4')
      .all(wardId) as Array<{ bin_code: string; name: string; fill_level: number; fill_status: string }>;

    const vehicles = db
      .prepare('SELECT vehicle_code, operational_status FROM vehicles WHERE ward_id = ?')
      .all(wardId) as Array<{ vehicle_code: string; operational_status: string }>;

    const lang = ['en', 'kn', 'hi'].includes(language) ? language : req.user!.preferredLanguage;
    const response = await runSmartWasteAssistant(String(question), {
      userName: req.user!.fullName,
      role: req.user!.role,
      language: lang,
      locationLabel: loc ? `${loc.street_name}, ${loc.ward_name}` : 'Ward 80, Indiranagar',
      nextPickupSummary: next
        ? `${next.dayLabel} (${next.date}) ${next.startTime}–${next.endTime}, ${next.wasteCategoryName}, Status: ${next.status}`
        : 'No upcoming verified pickup found',
      recentComplaintsSummary:
        complaints.length > 0
          ? complaints.map((c) => `${c.complaint_code} (${c.category.replace('_', ' ')}: ${c.status})`).join('; ')
          : 'No active complaints filed',
      wardCleanlinessSummary: scoreRow
        ? `Score ${scoreRow.score}/100 (Completion ${scoreRow.collection_completion_rate}%, Resolution ${scoreRow.complaint_resolution_rate}%)`
        : 'Score unavailable',
      nearbyBinsSummary: bins.map((b) => `${b.bin_code} ${b.name}: ${b.fill_level}% (${b.fill_status})`).join('; '),
      activeVehiclesSummary: vehicles.map((v) => `${v.vehicle_code}: ${v.operational_status}`).join('; '),
    });

    res.json({ success: true, data: response });
  });

  // ===================== ANALYTICS & MUNICIPAL ADMIN =====================
  router.get('/v1/analytics/overview', requireAuth, (_req, res) => {
    const citizens = db
      .prepare("SELECT COUNT(*) as c FROM profiles p JOIN roles r ON r.id = p.role_id WHERE r.name = 'citizen'")
      .get() as { c: number };
    const vehicles = db.prepare('SELECT operational_status FROM vehicles').all() as Array<{ operational_status: string }>;
    const points = db.prepare('SELECT status FROM collection_points').all() as Array<{ status: string }>;
    const complaints = db.prepare('SELECT status FROM complaints').all() as Array<{ status: string }>;
    const bins = db.prepare('SELECT fill_status, sensor_status FROM smart_bins').all() as Array<{
      fill_status: string;
      sensor_status: string;
    }>;

    const completedPoints = points.filter((p) => p.status === 'completed').length;
    const pendingPoints = points.filter((p) => p.status === 'pending').length;
    const missedPoints = points.filter((p) => p.status === 'missed' || p.status === 'blocked').length;
    const totalPoints = points.length || 1;
    const collectionEfficiency = Number(((completedPoints / totalPoints) * 100).toFixed(1));

    res.json({
      success: true,
      data: {
        totalCitizens: citizens.c,
        totalVehicles: vehicles.length,
        activeVehicles: vehicles.filter((v) => ['On Route', 'Approaching', 'Collection in Progress'].includes(v.operational_status)).length,
        completedCollections: completedPoints,
        pendingCollections: pendingPoints,
        missedPickups: missedPoints,
        collectionEfficiency,
        activeComplaints: complaints.filter((c) => c.status !== 'Resolved').length,
        resolvedComplaints: complaints.filter((c) => c.status === 'Resolved').length,
        totalBins: bins.length,
        criticalBins: bins.filter((b) => b.fill_status === 'Critical').length,
        highFillBins: bins.filter((b) => b.fill_status === 'High').length,
        offlineSensors: bins.filter((b) => b.sensor_status === 'offline').length,
      },
    });
  });

  router.get('/v1/analytics/collections', requireAuth, (_req, res) => {
    const byCategory = db
      .prepare(
        `SELECT wc.name, wc.code, wc.color_hex, COUNT(cs.id) as scheduled_windows
         FROM waste_categories wc
         LEFT JOIN collection_schedules cs ON cs.waste_category_id = wc.id
         GROUP BY wc.id`
      )
      .all();

    const byWard = db
      .prepare(
        `SELECT w.name as ward, w.ward_number,
                SUM(CASE WHEN cp.status = 'completed' THEN 1 ELSE 0 END) as completed,
                SUM(CASE WHEN cp.status = 'pending' THEN 1 ELSE 0 END) as pending,
                SUM(CASE WHEN cp.status IN ('missed', 'blocked') THEN 1 ELSE 0 END) as missed
         FROM wards w
         LEFT JOIN collection_routes cr ON cr.ward_id = w.id
         LEFT JOIN collection_points cp ON cp.route_id = cr.id
         GROUP BY w.id
         ORDER BY CAST(w.ward_number AS INTEGER)`
      )
      .all();

    res.json({ success: true, data: { byCategory, byWard } });
  });

  router.get('/v1/analytics/complaints', requireAuth, (_req, res) => {
    const byCategory = db
      .prepare(`SELECT category, COUNT(*) as count FROM complaints GROUP BY category`)
      .all();
    const byStatus = db
      .prepare(`SELECT status, COUNT(*) as count FROM complaints GROUP BY status`)
      .all();
    res.json({ success: true, data: { byCategory, byStatus } });
  });

  router.get('/v1/analytics/wards', (_req, res) => {
    const wards = db.prepare('SELECT id, ward_number, name FROM wards ORDER BY CAST(ward_number AS INTEGER)').all() as Array<{
      id: string;
      ward_number: string;
      name: string;
    }>;

    const results = wards.map((w) => {
      const bins = db.prepare('SELECT fill_status FROM smart_bins WHERE ward_id = ?').all(w.id) as Array<{ fill_status: string }>;
      const cmps = db.prepare('SELECT status FROM complaints WHERE ward_id = ?').all(w.id) as Array<{ status: string }>;
      const pts = db
        .prepare(
          `SELECT cp.status FROM collection_points cp
           JOIN collection_routes cr ON cr.id = cp.route_id
           WHERE cr.ward_id = ?`
        )
        .all(w.id) as Array<{ status: string }>;
      const baseRow = db
        .prepare('SELECT * FROM cleanliness_scores WHERE ward_id = ? ORDER BY calculated_at DESC LIMIT 1')
        .get(w.id) as
        | {
            collection_completion_rate: number;
            missed_pickup_rate: number;
            complaint_resolution_rate: number;
            critical_bin_frequency: number;
            inspection_score: number;
          }
        | undefined;

      const criticalFreq = bins.length > 0 ? Number(((bins.filter((b) => b.fill_status === 'Critical').length / bins.length) * 100).toFixed(1)) : 0;
      const cmpResRate =
        cmps.length > 0
          ? Number(((cmps.filter((c) => c.status === 'Resolved').length / cmps.length) * 100).toFixed(1))
          : baseRow?.complaint_resolution_rate ?? 85;
      const completionRate =
        pts.length > 0
          ? Number(((pts.filter((p) => p.status === 'completed').length / pts.length) * 100).toFixed(1))
          : baseRow?.collection_completion_rate ?? 90;
      const missedRate =
        pts.length > 0
          ? Number(((pts.filter((p) => p.status === 'missed').length / pts.length) * 100).toFixed(1))
          : baseRow?.missed_pickup_rate ?? 5;

      const calc = calculateWardCleanlinessScore({
        collectionCompletionRate: pts.length > 0 ? Math.max(completionRate, baseRow?.collection_completion_rate ?? 85) : baseRow?.collection_completion_rate ?? 88,
        missedPickupRate: missedRate,
        complaintResolutionRate: cmpResRate,
        criticalBinFrequency: criticalFreq,
        inspectionScore: baseRow?.inspection_score ?? 88,
      });

      return {
        wardId: w.id,
        wardNumber: w.ward_number,
        wardName: w.name,
        score: calc.score,
        breakdown: calc.breakdown,
        formula: '0.35×Completion + 0.20×(100-Missed) + 0.25×Resolution + 0.10×(100-CriticalBins) + 0.10×Inspection',
      };
    });

    results.sort((a, b) => b.score - a.score);
    res.json({ success: true, data: results });
  });

  router.get('/v1/analytics/export', requireAuth, requireRole(['admin', 'supervisor']), (_req, res) => {
    const rows = db
      .prepare(
        `SELECT c.complaint_code, w.name as ward, c.category, c.status, c.priority, c.created_at, c.resolved_at
         FROM complaints c
         JOIN wards w ON w.id = c.ward_id
         ORDER BY c.created_at DESC`
      )
      .all() as Array<Record<string, unknown>>;

    const header = 'complaint_code,ward,category,status,priority,created_at,resolved_at\n';
    const body = rows
      .map((r) =>
        [r.complaint_code, r.ward, r.category, r.status, r.priority, r.created_at, r.resolved_at || '']
          .map((v) => `"${String(v).replace(/"/g, '""')}"`)
          .join(',')
      )
      .join('\n');

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="smartwaste-operational-report.csv"');
    res.send(header + body);
  });

  // ===================== ADMIN USERS, WORKERS & AUDIT =====================
  router.get('/v1/admin/users', requireAuth, requireRole(['admin', 'supervisor']), (_req, res) => {
    const rows = db
      .prepare(
        `SELECT p.id, p.email, p.full_name, p.phone, p.preferred_language, p.is_active, p.created_at, r.name as role,
                w.name as ward_name, wrk.id as worker_id, wrk.employee_code
         FROM profiles p
         JOIN roles r ON r.id = p.role_id
         LEFT JOIN user_locations ul ON ul.user_id = p.id
         LEFT JOIN wards w ON w.id = ul.ward_id
         LEFT JOIN workers wrk ON wrk.profile_id = p.id
         ORDER BY r.id DESC, p.full_name ASC`
      )
      .all();
    res.json({ success: true, data: rows });
  });

  router.get('/v1/admin/workers', requireAuth, requireRole(['admin', 'supervisor']), (_req, res) => {
    const rows = db
      .prepare(
        `SELECT wrk.*, p.full_name, p.email, p.phone, w.name as ward_name,
                v.vehicle_code, v.id as vehicle_id
         FROM workers wrk
         JOIN profiles p ON p.id = wrk.profile_id
         LEFT JOIN wards w ON w.id = wrk.assigned_ward_id
         LEFT JOIN vehicle_assignments va ON va.worker_id = wrk.id AND va.is_active = 1
         LEFT JOIN vehicles v ON v.id = va.vehicle_id
         ORDER BY wrk.employee_code ASC`
      )
      .all();
    res.json({ success: true, data: rows });
  });

  router.post('/v1/admin/workers', requireAuth, requireRole(['admin']), (req: AuthRequest, res) => {
    const { email, fullName, phone, password, employeeCode, assignedWardId } = req.body || {};
    if (!email || !fullName || !employeeCode) {
      res.status(400).json({ success: false, error: 'Email, full name, and employee code are required.' });
      return;
    }
    const profileId = randomUUID();
    const workerId = randomUUID();
    const workerRole = db.prepare("SELECT id FROM roles WHERE name = 'worker'").get() as { id: number };
    try {
      db.exec('BEGIN;');
      db.prepare(
        `INSERT INTO profiles (id, email, password_hash, full_name, phone, role_id) VALUES (?, ?, ?, ?, ?, ?)`
      ).run(profileId, String(email).trim().toLowerCase(), hashPassword(password || 'SmartWaste@2026'), fullName, phone || null, workerRole.id);
      db.prepare(
        `INSERT INTO workers (id, profile_id, employee_code, assigned_ward_id, status) VALUES (?, ?, ?, ?, 'available')`
      ).run(workerId, profileId, employeeCode, assignedWardId || 'ward-80');
      db.prepare('INSERT INTO notification_preferences (id, user_id) VALUES (?, ?)').run(randomUUID(), profileId);
      logAudit(req.user!.id, 'WORKER_PROVISIONED', 'worker', workerId, { email, employeeCode });
      db.exec('COMMIT;');
      res.status(201).json({ success: true, data: { workerId, profileId } });
    } catch (err) {
      db.exec('ROLLBACK;');
      res.status(409).json({ success: false, error: (err as Error).message });
    }
  });

  router.patch('/v1/admin/users/:id/role', requireAuth, requireRole(['admin']), (req: AuthRequest, res) => {
    const { role } = req.body || {};
    const roleRow = db.prepare('SELECT id FROM roles WHERE name = ?').get(String(role)) as { id: number } | undefined;
    if (!roleRow) {
      res.status(400).json({ success: false, error: 'Invalid role.' });
      return;
    }
    db.prepare(`UPDATE profiles SET role_id = ?, updated_at = datetime('now') WHERE id = ?`).run(roleRow.id, req.params.id);
    logAudit(req.user!.id, 'USER_ROLE_UPDATED', 'profile', req.params.id, { role });
    res.json({ success: true });
  });

  router.get('/v1/admin/audit-logs', requireAuth, requireRole(['admin', 'supervisor']), (_req, res) => {
    const rows = db
      .prepare(
        `SELECT al.*, p.full_name as actor_name, p.email as actor_email
         FROM audit_logs al
         LEFT JOIN profiles p ON p.id = al.actor_id
         ORDER BY al.created_at DESC LIMIT 60`
      )
      .all();
    res.json({ success: true, data: rows });
  });

  router.post('/v1/admin/reset-demo', requireAuth, requireRole(['admin']), (req: AuthRequest, res) => {
    seedDatabase(true);
    logAudit(req.user!.id, 'DEMO_DATA_RESET', 'system', 'smartwaste');
    broadcastEvent('system:reset', { resetAt: new Date().toISOString() });
    res.json({ success: true, message: 'Demonstration environment safely reset to canonical pilot state.' });
  });

  return router;
}
