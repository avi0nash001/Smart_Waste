import { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

const dbPath =
  process.env.NODE_ENV === 'test' ? ':memory:' : path.resolve(process.cwd(), 'smartwaste.db');

export const db = new DatabaseSync(dbPath);
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

export function initSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      description TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS cities (
      id TEXT PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      state TEXT NOT NULL,
      timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
      center_lat REAL NOT NULL,
      center_lng REAL NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS wards (
      id TEXT PRIMARY KEY,
      city_id TEXT NOT NULL REFERENCES cities(id) ON DELETE CASCADE,
      ward_number TEXT NOT NULL,
      name TEXT NOT NULL,
      center_lat REAL NOT NULL,
      center_lng REAL NOT NULL,
      population INTEGER DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(city_id, ward_number)
    );

    CREATE TABLE IF NOT EXISTS localities (
      id TEXT PRIMARY KEY,
      ward_id TEXT NOT NULL REFERENCES wards(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      postal_code TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS streets (
      id TEXT PRIMARY KEY,
      locality_id TEXT NOT NULL REFERENCES localities(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS profiles (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      phone TEXT,
      role_id INTEGER NOT NULL REFERENCES roles(id),
      preferred_language TEXT NOT NULL DEFAULT 'en',
      reset_token TEXT,
      reset_expires_at TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS user_locations (
      id TEXT PRIMARY KEY,
      user_id TEXT UNIQUE NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      city_id TEXT NOT NULL REFERENCES cities(id),
      ward_id TEXT NOT NULL REFERENCES wards(id),
      locality_id TEXT NOT NULL REFERENCES localities(id),
      street_id TEXT NOT NULL REFERENCES streets(id),
      address_line TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS waste_categories (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      color_hex TEXT NOT NULL,
      disposal_instructions TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS workers (
      id TEXT PRIMARY KEY,
      profile_id TEXT UNIQUE NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      employee_code TEXT UNIQUE NOT NULL,
      assigned_ward_id TEXT REFERENCES wards(id),
      shift_start TEXT NOT NULL DEFAULT '06:30',
      shift_end TEXT NOT NULL DEFAULT '14:30',
      status TEXT NOT NULL DEFAULT 'available',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS vehicles (
      id TEXT PRIMARY KEY,
      registration_number TEXT UNIQUE NOT NULL,
      vehicle_code TEXT UNIQUE NOT NULL,
      vehicle_type TEXT NOT NULL,
      capacity_kg INTEGER NOT NULL,
      ward_id TEXT REFERENCES wards(id),
      operational_status TEXT NOT NULL DEFAULT 'Not Started',
      last_service_date TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS vehicle_assignments (
      id TEXT PRIMARY KEY,
      vehicle_id TEXT NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
      worker_id TEXT NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
      assigned_date TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS collection_routes (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      ward_id TEXT NOT NULL REFERENCES wards(id),
      vehicle_id TEXT REFERENCES vehicles(id),
      worker_id TEXT REFERENCES workers(id),
      status TEXT NOT NULL DEFAULT 'planned',
      total_distance_km REAL DEFAULT 0,
      optimized_distance_km REAL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS collection_points (
      id TEXT PRIMARY KEY,
      route_id TEXT NOT NULL REFERENCES collection_routes(id) ON DELETE CASCADE,
      street_id TEXT REFERENCES streets(id),
      name TEXT NOT NULL,
      sequence_order INTEGER NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      completed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS collection_schedules (
      id TEXT PRIMARY KEY,
      city_id TEXT NOT NULL REFERENCES cities(id),
      ward_id TEXT NOT NULL REFERENCES wards(id),
      locality_id TEXT REFERENCES localities(id),
      street_id TEXT REFERENCES streets(id),
      waste_category_id TEXT NOT NULL REFERENCES waste_categories(id),
      vehicle_id TEXT REFERENCES vehicles(id),
      worker_id TEXT REFERENCES workers(id),
      day_of_week INTEGER NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'scheduled',
      is_verified INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS schedule_exceptions (
      id TEXT PRIMARY KEY,
      schedule_id TEXT REFERENCES collection_schedules(id) ON DELETE CASCADE,
      ward_id TEXT REFERENCES wards(id),
      exception_date TEXT NOT NULL,
      exception_type TEXT NOT NULL,
      reason TEXT NOT NULL,
      override_start_time TEXT,
      override_end_time TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS collection_events (
      id TEXT PRIMARY KEY,
      schedule_id TEXT REFERENCES collection_schedules(id),
      route_id TEXT REFERENCES collection_routes(id),
      point_id TEXT REFERENCES collection_points(id),
      vehicle_id TEXT REFERENCES vehicles(id),
      worker_id TEXT REFERENCES workers(id),
      event_type TEXT NOT NULL,
      notes TEXT,
      recorded_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS vehicle_locations (
      id TEXT PRIMARY KEY,
      vehicle_id TEXT NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      speed_kmh REAL DEFAULT 0,
      heading REAL DEFAULT 0,
      is_simulated INTEGER NOT NULL DEFAULT 0,
      recorded_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS smart_bins (
      id TEXT PRIMARY KEY,
      bin_code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      city_id TEXT NOT NULL REFERENCES cities(id),
      ward_id TEXT NOT NULL REFERENCES wards(id),
      street_id TEXT REFERENCES streets(id),
      waste_category_id TEXT NOT NULL REFERENCES waste_categories(id),
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      capacity_liters INTEGER NOT NULL DEFAULT 240,
      fill_level INTEGER NOT NULL DEFAULT 0,
      fill_status TEXT NOT NULL DEFAULT 'Normal',
      sensor_status TEXT NOT NULL DEFAULT 'online',
      battery_level INTEGER DEFAULT 100,
      is_simulated INTEGER NOT NULL DEFAULT 0,
      last_reading_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sensor_devices (
      id TEXT PRIMARY KEY,
      bin_id TEXT UNIQUE NOT NULL REFERENCES smart_bins(id) ON DELETE CASCADE,
      device_uid TEXT UNIQUE NOT NULL,
      hardware_model TEXT NOT NULL DEFAULT 'ESP32-HC-SR04',
      firmware_version TEXT NOT NULL DEFAULT '2.1.0',
      api_key_hash TEXT NOT NULL,
      last_heartbeat_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sensor_readings (
      id TEXT PRIMARY KEY,
      bin_id TEXT NOT NULL REFERENCES smart_bins(id) ON DELETE CASCADE,
      device_id TEXT REFERENCES sensor_devices(id),
      fill_level INTEGER NOT NULL,
      battery_level INTEGER,
      temperature_c REAL,
      is_simulated INTEGER NOT NULL DEFAULT 0,
      recorded_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS complaints (
      id TEXT PRIMARY KEY,
      complaint_code TEXT UNIQUE NOT NULL,
      citizen_id TEXT NOT NULL REFERENCES profiles(id),
      ward_id TEXT NOT NULL REFERENCES wards(id),
      street_id TEXT REFERENCES streets(id),
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      status TEXT NOT NULL DEFAULT 'Submitted',
      priority TEXT NOT NULL DEFAULT 'medium',
      duplicate_of_id TEXT REFERENCES complaints(id),
      resolution_notes TEXT,
      resolved_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS complaint_attachments (
      id TEXT PRIMARY KEY,
      complaint_id TEXT NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
      uploaded_by TEXT NOT NULL REFERENCES profiles(id),
      file_url TEXT NOT NULL,
      attachment_type TEXT NOT NULL DEFAULT 'evidence',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS complaint_assignments (
      id TEXT PRIMARY KEY,
      complaint_id TEXT NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
      worker_id TEXT NOT NULL REFERENCES workers(id),
      assigned_by TEXT NOT NULL REFERENCES profiles(id),
      accepted_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS complaint_history (
      id TEXT PRIMARY KEY,
      complaint_id TEXT NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
      actor_id TEXT NOT NULL REFERENCES profiles(id),
      from_status TEXT,
      to_status TEXT NOT NULL,
      note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      event_type TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      idempotency_key TEXT UNIQUE,
      is_read INTEGER NOT NULL DEFAULT 0,
      metadata_json TEXT DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notification_preferences (
      id TEXT PRIMARY KEY,
      user_id TEXT UNIQUE NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      in_app_enabled INTEGER NOT NULL DEFAULT 1,
      browser_push_enabled INTEGER NOT NULL DEFAULT 0,
      email_enabled INTEGER NOT NULL DEFAULT 1,
      sms_enabled INTEGER NOT NULL DEFAULT 0,
      reminder_minutes_before INTEGER NOT NULL DEFAULT 60,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS waste_classifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      image_url TEXT,
      predicted_category TEXT NOT NULL,
      confidence REAL NOT NULL,
      disposal_guidance TEXT NOT NULL,
      recycling_guidance TEXT NOT NULL,
      safety_precautions TEXT,
      provider TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS cleanliness_scores (
      id TEXT PRIMARY KEY,
      ward_id TEXT NOT NULL REFERENCES wards(id) ON DELETE CASCADE,
      score REAL NOT NULL,
      collection_completion_rate REAL NOT NULL,
      missed_pickup_rate REAL NOT NULL,
      complaint_resolution_rate REAL NOT NULL,
      critical_bin_frequency REAL NOT NULL,
      inspection_score REAL NOT NULL,
      calculated_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id TEXT PRIMARY KEY,
      ward_id TEXT REFERENCES wards(id),
      author_id TEXT NOT NULL REFERENCES profiles(id),
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'info',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT REFERENCES profiles(id),
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      details_json TEXT DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_schedules_ward_street ON collection_schedules(ward_id, street_id);
    CREATE INDEX IF NOT EXISTS idx_vehicle_locations_vehicle_time ON vehicle_locations(vehicle_id, recorded_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sensor_readings_bin_time ON sensor_readings(bin_id, recorded_at DESC);
    CREATE INDEX IF NOT EXISTS idx_complaints_ward_status ON complaints(ward_id, status);
    CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, is_read);
  `);
}

export function seedDatabase(forceReset = false): void {
  const existingRoles = db.prepare('SELECT COUNT(*) as cnt FROM roles').get() as { cnt: number };
  if (existingRoles.cnt > 0 && !forceReset) return;

  db.exec('PRAGMA foreign_keys = OFF;');
  if (forceReset) {
    const tables = [
      'audit_logs', 'announcements', 'cleanliness_scores', 'waste_classifications',
      'notification_preferences', 'notifications', 'complaint_history', 'complaint_assignments',
      'complaint_attachments', 'complaints', 'sensor_readings', 'sensor_devices', 'smart_bins',
      'vehicle_locations', 'collection_events', 'schedule_exceptions', 'collection_schedules',
      'collection_points', 'collection_routes', 'vehicle_assignments', 'vehicles', 'workers',
      'waste_categories', 'user_locations', 'profiles', 'streets', 'localities', 'wards',
      'cities', 'roles',
    ];
    for (const t of tables) {
      db.exec(`DELETE FROM ${t};`);
    }
  }

  db.exec('BEGIN;');
  try {
    // 1. Roles
    const insertRole = db.prepare('INSERT INTO roles (id, name, description) VALUES (?, ?, ?)');
    insertRole.run(1, 'citizen', 'Urban resident with street-level timetable, tracking, AI, and complaint tools');
    insertRole.run(2, 'worker', 'Sanitation worker managing assigned collection routes and complaints');
    insertRole.run(3, 'supervisor', 'Municipal supervisor overseeing ward fleet and bin alerts');
    insertRole.run(4, 'admin', 'Municipal administrator managing city operations, schedules, and users');

    // 2. City
    const cityId = 'city-blr-01';
    db.prepare(
      'INSERT INTO cities (id, name, state, timezone, center_lat, center_lng) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(cityId, 'Bengaluru Metro', 'Karnataka', 'Asia/Kolkata', 12.9716, 77.5946);

    // 3. Five Wards
    const wards = [
      { id: 'ward-80', num: '80', name: 'Indiranagar', lat: 12.9784, lng: 77.6408, pop: 68500 },
      { id: 'ward-151', num: '151', name: 'Koramangala', lat: 12.9352, lng: 77.6245, pop: 74200 },
      { id: 'ward-153', num: '153', name: 'Jayanagar', lat: 12.9308, lng: 77.5838, pop: 61800 },
      { id: 'ward-45', num: '45', name: 'Malleswaram', lat: 13.0055, lng: 77.5692, pop: 55400 },
      { id: 'ward-84', num: '84', name: 'Whitefield', lat: 12.9698, lng: 77.75, pop: 89100 },
    ];
    const insertWard = db.prepare(
      'INSERT INTO wards (id, city_id, ward_number, name, center_lat, center_lng, population) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    for (const w of wards) {
      insertWard.run(w.id, cityId, w.num, w.name, w.lat, w.lng, w.pop);
    }

    // 4. Localities
    const localities = [
      { id: 'loc-ind-1', wardId: 'ward-80', name: 'HAL 2nd Stage', pin: '560038' },
      { id: 'loc-ind-2', wardId: 'ward-80', name: 'Defence Colony', pin: '560038' },
      { id: 'loc-kor-1', wardId: 'ward-151', name: '4th Block Koramangala', pin: '560034' },
      { id: 'loc-kor-2', wardId: 'ward-151', name: '6th Block Koramangala', pin: '560095' },
      { id: 'loc-jay-1', wardId: 'ward-153', name: '3rd Block Jayanagar', pin: '560011' },
      { id: 'loc-jay-2', wardId: 'ward-153', name: '4th T Block', pin: '560041' },
      { id: 'loc-mal-1', wardId: 'ward-45', name: 'Sampige Avenue', pin: '560003' },
      { id: 'loc-mal-2', wardId: 'ward-45', name: 'Margosa Zone', pin: '560003' },
      { id: 'loc-whi-1', wardId: 'ward-84', name: 'ITPL Main Corridor', pin: '560066' },
      { id: 'loc-whi-2', wardId: 'ward-84', name: 'Brookefield', pin: '560037' },
    ];
    const insertLoc = db.prepare('INSERT INTO localities (id, ward_id, name, postal_code) VALUES (?, ?, ?, ?)');
    for (const l of localities) insertLoc.run(l.id, l.wardId, l.name, l.pin);

    // 5. Streets
    const streets = [
      { id: 'st-ind-100ft', locId: 'loc-ind-1', name: '100 Feet Road, Indiranagar', lat: 12.9784, lng: 77.6408 },
      { id: 'st-ind-12main', locId: 'loc-ind-1', name: '12th Main Road', lat: 12.9739, lng: 77.6413 },
      { id: 'st-ind-cmh', locId: 'loc-ind-2', name: 'CMH Cross Avenue', lat: 12.9795, lng: 77.6382 },
      { id: 'st-kor-80ft', locId: 'loc-kor-1', name: '80 Feet Road, 4th Block', lat: 12.9352, lng: 77.6245 },
      { id: 'st-kor-17main', locId: 'loc-kor-2', name: '17th Main Koramangala', lat: 12.9384, lng: 77.6211 },
      { id: 'st-jay-11main', locId: 'loc-jay-1', name: '11th Main Jayanagar', lat: 12.9308, lng: 77.5838 },
      { id: 'st-jay-27cross', locId: 'loc-jay-2', name: '27th Cross 4th T Block', lat: 12.9255, lng: 77.5882 },
      { id: 'st-mal-sampige', locId: 'loc-mal-1', name: 'Sampige Road 8th Cross', lat: 13.0055, lng: 77.5692 },
      { id: 'st-mal-margosa', locId: 'loc-mal-2', name: 'Margosa Road 13th Cross', lat: 13.0089, lng: 77.5718 },
      { id: 'st-whi-itpl', locId: 'loc-whi-1', name: 'ITPL Main Road', lat: 12.985, lng: 77.7365 },
      { id: 'st-whi-varthur', locId: 'loc-whi-2', name: 'Varthur Road AECS', lat: 12.9631, lng: 77.7172 },
    ];
    const insertStreet = db.prepare('INSERT INTO streets (id, locality_id, name, lat, lng) VALUES (?, ?, ?, ?, ?)');
    for (const s of streets) insertStreet.run(s.id, s.locId, s.name, s.lat, s.lng);

    // 6. Waste Categories
    const categories = [
      { id: 'cat-wet', code: 'wet', name: 'Wet Organic Waste', color: '#15803D', inst: 'Kitchen scraps, vegetable peels, leftovers, and garden clippings.' },
      { id: 'cat-dry', code: 'dry', name: 'Dry Solid Waste', color: '#2563EB', inst: 'Multi-layer packaging, soiled wrappers, and non-recyclable dry items.' },
      { id: 'cat-recyclable', code: 'recyclable', name: 'Clean Recyclables', color: '#0D9488', inst: 'Rinsed PET bottles, cardboard, newspapers, glass, and aluminum cans.' },
      { id: 'cat-hazardous', code: 'hazardous', name: 'Domestic Hazardous', color: '#DC2626', inst: 'Batteries, expired medicines, paint tins, and CFL bulbs.' },
      { id: 'cat-special', code: 'special', name: 'Special & E-Waste', color: '#D97706', inst: 'Cables, old electronics, small appliances, and bulky garden waste.' },
    ];
    const insertCat = db.prepare(
      'INSERT INTO waste_categories (id, code, name, color_hex, disposal_instructions) VALUES (?, ?, ?, ?, ?)'
    );
    for (const c of categories) insertCat.run(c.id, c.code, c.name, c.color, c.inst);

    // 7. Users & Profiles
    const demoPassHash = bcrypt.hashSync('SmartWaste@2026', 10);
    const users = [
      { id: 'user-cit-1', email: 'ananya.rao@smartwaste.city', name: 'Ananya Rao', phone: '+91 98450 11234', roleId: 1, lang: 'en' },
      { id: 'user-cit-2', email: 'karthik.nair@smartwaste.city', name: 'Karthik Nair', phone: '+91 98450 22345', roleId: 1, lang: 'kn' },
      { id: 'user-wrk-1', email: 'ramesh.k@smartwaste.city', name: 'Ramesh Kumar', phone: '+91 98450 33456', roleId: 2, lang: 'kn' },
      { id: 'user-wrk-2', email: 'lakshmi.d@smartwaste.city', name: 'Lakshmi Devi', phone: '+91 98450 44567', roleId: 2, lang: 'hi' },
      { id: 'user-wrk-3', email: 'manjunath.s@smartwaste.city', name: 'Manjunath S.', phone: '+91 98450 55678', roleId: 2, lang: 'en' },
      { id: 'user-sup-1', email: 'suresh.m@smartwaste.city', name: 'Suresh Menon', phone: '+91 98450 66789', roleId: 3, lang: 'en' },
      { id: 'user-adm-1', email: 'admin@smartwaste.city', name: 'Dr. Kavitha Iyer', phone: '+91 98450 77890', roleId: 4, lang: 'en' },
    ];
    const insertUser = db.prepare(
      'INSERT INTO profiles (id, email, password_hash, full_name, phone, role_id, preferred_language) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    for (const u of users) insertUser.run(u.id, u.email, demoPassHash, u.name, u.phone, u.roleId, u.lang);

    // User Locations
    db.prepare(
      'INSERT INTO user_locations (id, user_id, city_id, ward_id, locality_id, street_id, address_line) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run('uloc-1', 'user-cit-1', cityId, 'ward-80', 'loc-ind-1', 'st-ind-100ft', '42, 100 Feet Road, HAL 2nd Stage');
    db.prepare(
      'INSERT INTO user_locations (id, user_id, city_id, ward_id, locality_id, street_id, address_line) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run('uloc-2', 'user-cit-2', cityId, 'ward-151', 'loc-kor-1', 'st-kor-80ft', '19, 80 Feet Road, 4th Block');

    // Notification Preferences
    const insertPref = db.prepare(
      'INSERT INTO notification_preferences (id, user_id, in_app_enabled, browser_push_enabled, email_enabled, sms_enabled, reminder_minutes_before) VALUES (?, ?, 1, 0, 1, 0, 60)'
    );
    for (const u of users) insertPref.run(`pref-${u.id}`, u.id);

    // 8. Workers
    const workers = [
      { id: 'wrk-1', profileId: 'user-wrk-1', code: 'SW-EMP-101', wardId: 'ward-80', status: 'on_route' },
      { id: 'wrk-2', profileId: 'user-wrk-2', code: 'SW-EMP-102', wardId: 'ward-151', status: 'on_route' },
      { id: 'wrk-3', profileId: 'user-wrk-3', code: 'SW-EMP-103', wardId: 'ward-153', status: 'available' },
    ];
    const insertWrk = db.prepare(
      'INSERT INTO workers (id, profile_id, employee_code, assigned_ward_id, status) VALUES (?, ?, ?, ?, ?)'
    );
    for (const w of workers) insertWrk.run(w.id, w.profileId, w.code, w.wardId, w.status);

    // 9. Vehicles (6 vehicles)
    const vehicles = [
      { id: 'veh-1', reg: 'KA-01-G-4801', code: 'SW-EV-01', type: 'Electric Compactor', cap: 3500, wardId: 'ward-80', status: 'On Route', lat: 12.9765, lng: 77.6401, spd: 18 },
      { id: 'veh-2', reg: 'KA-01-G-4802', code: 'SW-EV-02', type: 'Electric Tipper', cap: 2200, wardId: 'ward-151', status: 'Collection in Progress', lat: 12.9361, lng: 77.6238, spd: 12 },
      { id: 'veh-3', reg: 'KA-01-G-4803', code: 'SW-EV-03', type: 'Dual-Chamber Auto', cap: 1500, wardId: 'ward-153', status: 'Not Started', lat: 12.9308, lng: 77.5838, spd: 0 },
      { id: 'veh-4', reg: 'KA-01-G-4804', code: 'SW-EV-04', type: 'Electric Compactor', cap: 3500, wardId: 'ward-45', status: 'Approaching', lat: 13.0061, lng: 77.5701, spd: 22 },
      { id: 'veh-5', reg: 'KA-01-G-4805', code: 'SW-EV-05', type: 'HazMat Van', cap: 1200, wardId: 'ward-84', status: 'Delayed', lat: 12.9742, lng: 77.731, spd: 9 },
      { id: 'veh-6', reg: 'KA-01-G-4806', code: 'SW-EV-06', type: 'Reserve Tipper', cap: 2200, wardId: 'ward-80', status: 'Completed', lat: 12.9792, lng: 77.6388, spd: 0 },
    ];
    const insertVeh = db.prepare(
      'INSERT INTO vehicles (id, registration_number, vehicle_code, vehicle_type, capacity_kg, ward_id, operational_status, last_service_date) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    const insertVehLoc = db.prepare(
      'INSERT INTO vehicle_locations (id, vehicle_id, lat, lng, speed_kmh, heading, is_simulated) VALUES (?, ?, ?, ?, ?, ?, 1)'
    );
    for (const v of vehicles) {
      insertVeh.run(v.id, v.reg, v.code, v.type, v.cap, v.wardId, v.status, '2026-10-28');
      insertVehLoc.run(randomUUID(), v.id, v.lat, v.lng, v.spd, 90);
    }

    const todayStr = new Date().toISOString().slice(0, 10);
    db.prepare('INSERT INTO vehicle_assignments (id, vehicle_id, worker_id, assigned_date, is_active) VALUES (?, ?, ?, ?, 1)').run('va-1', 'veh-1', 'wrk-1', todayStr);
    db.prepare('INSERT INTO vehicle_assignments (id, vehicle_id, worker_id, assigned_date, is_active) VALUES (?, ?, ?, ?, 1)').run('va-2', 'veh-2', 'wrk-2', todayStr);
    db.prepare('INSERT INTO vehicle_assignments (id, vehicle_id, worker_id, assigned_date, is_active) VALUES (?, ?, ?, ?, 1)').run('va-3', 'veh-3', 'wrk-3', todayStr);

    // 10. Collection Routes & Points
    const routes = [
      { id: 'route-80-am', name: 'Indiranagar Morning Corridor A', wardId: 'ward-80', vehId: 'veh-1', wrkId: 'wrk-1', status: 'in_progress', dist: 4.8 },
      { id: 'route-151-am', name: 'Koramangala 4th-6th Block Loop', wardId: 'ward-151', vehId: 'veh-2', wrkId: 'wrk-2', status: 'in_progress', dist: 5.4 },
      { id: 'route-153-am', name: 'Jayanagar Heritage Grid', wardId: 'ward-153', vehId: 'veh-3', wrkId: 'wrk-3', status: 'planned', dist: 4.1 },
    ];
    const insertRoute = db.prepare(
      'INSERT INTO collection_routes (id, name, ward_id, vehicle_id, worker_id, status, total_distance_km, optimized_distance_km) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const r of routes) insertRoute.run(r.id, r.name, r.wardId, r.vehId, r.wrkId, r.status, r.dist, r.dist);

    const points = [
      { id: 'pt-1', routeId: 'route-80-am', streetId: 'st-ind-12main', name: '12th Main Junction', seq: 1, lat: 12.9739, lng: 77.6413, status: 'completed' },
      { id: 'pt-2', routeId: 'route-80-am', streetId: 'st-ind-100ft', name: '100 Feet Park North', seq: 2, lat: 12.9822, lng: 77.6425, status: 'pending' },
      { id: 'pt-3', routeId: 'route-80-am', streetId: 'st-ind-cmh', name: 'CMH Cross Metro Bay', seq: 3, lat: 12.9795, lng: 77.6382, status: 'pending' },
      { id: 'pt-4', routeId: 'route-80-am', streetId: 'st-ind-100ft', name: '100 Feet Road Sector B', seq: 4, lat: 12.9784, lng: 77.6408, status: 'pending' },
      { id: 'pt-5', routeId: 'route-151-am', streetId: 'st-kor-80ft', name: '80 Feet Road Sony Signal', seq: 1, lat: 12.9352, lng: 77.6245, status: 'completed' },
      { id: 'pt-6', routeId: 'route-151-am', streetId: 'st-kor-17main', name: '17th Main 6th Block', seq: 2, lat: 12.9384, lng: 77.6211, status: 'pending' },
      { id: 'pt-7', routeId: 'route-151-am', streetId: 'st-kor-80ft', name: 'Koramangala Club Corner', seq: 3, lat: 12.9324, lng: 77.6269, status: 'pending' },
      { id: 'pt-8', routeId: 'route-153-am', streetId: 'st-jay-11main', name: '11th Main 3rd Block', seq: 1, lat: 12.9308, lng: 77.5838, status: 'pending' },
      { id: 'pt-9', routeId: 'route-153-am', streetId: 'st-jay-27cross', name: '27th Cross Complex', seq: 2, lat: 12.9255, lng: 77.5882, status: 'pending' },
    ];
    const insertPoint = db.prepare(
      'INSERT INTO collection_points (id, route_id, street_id, name, sequence_order, lat, lng, status, completed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    for (const p of points) {
      insertPoint.run(p.id, p.routeId, p.streetId, p.name, p.seq, p.lat, p.lng, p.status, p.status === 'completed' ? new Date().toISOString() : null);
    }

    // 11. Collection Schedules (7-day coverage for Indiranagar + Koramangala + other wards)
    const insertSched = db.prepare(
      'INSERT INTO collection_schedules (id, city_id, ward_id, locality_id, street_id, waste_category_id, vehicle_id, worker_id, day_of_week, start_time, end_time, status, is_verified) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)'
    );
    // Indiranagar 100ft Road: Daily alternating wet/dry + Wed recyclable + Sat hazardous + Sun special
    for (let dow = 0; dow <= 6; dow++) {
      const catId = dow === 3 ? 'cat-recyclable' : dow === 6 ? 'cat-dry' : dow === 0 ? 'cat-special' : dow % 2 === 1 ? 'cat-wet' : 'cat-dry';
      insertSched.run(`sch-ind-${dow}`, cityId, 'ward-80', 'loc-ind-1', 'st-ind-100ft', catId, 'veh-1', 'wrk-1', dow, '07:30', '08:30', 'scheduled');
      // Extra afternoon wet or hazardous on Tue/Fri
      if (dow === 2 || dow === 5) {
        insertSched.run(`sch-ind-haz-${dow}`, cityId, 'ward-80', 'loc-ind-1', 'st-ind-100ft', dow === 2 ? 'cat-wet' : 'cat-hazardous', 'veh-6', 'wrk-1', dow, '16:30', '17:30', 'scheduled');
      }
    }
    // Other streets
    for (let dow = 1; dow <= 6; dow++) {
      insertSched.run(`sch-ind12-${dow}`, cityId, 'ward-80', 'loc-ind-1', 'st-ind-12main', dow % 2 === 0 ? 'cat-dry' : 'cat-wet', 'veh-1', 'wrk-1', dow, '08:30', '09:30', 'scheduled');
      insertSched.run(`sch-kor80-${dow}`, cityId, 'ward-151', 'loc-kor-1', 'st-kor-80ft', dow % 3 === 0 ? 'cat-recyclable' : 'cat-wet', 'veh-2', 'wrk-2', dow, '07:00', '08:15', 'scheduled');
      insertSched.run(`sch-jay11-${dow}`, cityId, 'ward-153', 'loc-jay-1', 'st-jay-11main', dow % 2 === 0 ? 'cat-recyclable' : 'cat-wet', 'veh-3', 'wrk-3', dow, '08:00', '09:00', 'scheduled');
      insertSched.run(`sch-mal-${dow}`, cityId, 'ward-45', 'loc-mal-1', 'st-mal-sampige', 'cat-wet', 'veh-4', 'wrk-1', dow, '07:15', '08:15', 'scheduled');
      insertSched.run(`sch-whi-${dow}`, cityId, 'ward-84', 'loc-whi-1', 'st-whi-itpl', dow === 6 ? 'cat-hazardous' : 'cat-dry', 'veh-5', 'wrk-2', dow, '09:00', '10:30', 'scheduled');
    }

    // Upcoming Holiday Exception (5 days from today)
    const holidayDate = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
    db.prepare(
      'INSERT INTO schedule_exceptions (id, schedule_id, ward_id, exception_date, exception_type, reason) VALUES (?, NULL, ?, ?, ?, ?)'
    ).run('ex-hol-1', 'ward-80', holidayDate, 'holiday', 'Civic Cleanliness Awareness Holiday — Regular morning pickup deferred to next day');

    // 12. Smart Bins (16 bins across 5 wards) + Sensor Devices + Initial Readings
    const bins = [
      { code: 'SB-80-01', name: '100ft Road Metro Plaza', ward: 'ward-80', street: 'st-ind-100ft', cat: 'cat-wet', lat: 12.9788, lng: 77.6409, fill: 94, status: 'Critical', sensor: 'online', bat: 88 },
      { code: 'SB-80-02', name: '12th Main Market Corner', ward: 'ward-80', street: 'st-ind-12main', cat: 'cat-recyclable', lat: 12.9741, lng: 77.6416, fill: 68, status: 'Moderate', sensor: 'online', bat: 91 },
      { code: 'SB-80-03', name: 'CMH Park North Gate', ward: 'ward-80', street: 'st-ind-cmh', cat: 'cat-dry', lat: 12.9798, lng: 77.6384, fill: 41, status: 'Normal', sensor: 'online', bat: 96 },
      { code: 'SB-80-04', name: 'HAL 2nd Stage E-Bay', ward: 'ward-80', street: 'st-ind-100ft', cat: 'cat-special', lat: 12.9762, lng: 77.6391, fill: 81, status: 'High', sensor: 'online', bat: 79 },
      { code: 'SB-151-01', name: '80ft Road Sony Junction', ward: 'ward-151', street: 'st-kor-80ft', cat: 'cat-wet', lat: 12.9355, lng: 77.6248, fill: 92, status: 'Critical', sensor: 'online', bat: 84 },
      { code: 'SB-151-02', name: '4th Block Civic Park', ward: 'ward-151', street: 'st-kor-80ft', cat: 'cat-recyclable', lat: 12.9339, lng: 77.6231, fill: 58, status: 'Moderate', sensor: 'online', bat: 93 },
      { code: 'SB-151-03', name: '17th Main Food Street', ward: 'ward-151', street: 'st-kor-17main', cat: 'cat-dry', lat: 12.9386, lng: 77.6214, fill: 79, status: 'High', sensor: 'online', bat: 76 },
      { code: 'SB-151-04', name: '6th Block Bus Bay', ward: 'ward-151', street: 'st-kor-17main', cat: 'cat-hazardous', lat: 12.9371, lng: 77.6195, fill: 28, status: 'Normal', sensor: 'online', bat: 98 },
      { code: 'SB-153-01', name: '11th Main Complex', ward: 'ward-153', street: 'st-jay-11main', cat: 'cat-wet', lat: 12.9311, lng: 77.5841, fill: 45, status: 'Normal', sensor: 'online', bat: 90 },
      { code: 'SB-153-02', name: 'Jayanagar 4th Block Stand', ward: 'ward-153', street: 'st-jay-27cross', cat: 'cat-recyclable', lat: 12.9285, lng: 77.5846, fill: 63, status: 'Moderate', sensor: 'online', bat: 87 },
      { code: 'SB-153-03', name: '27th Cross East', ward: 'ward-153', street: 'st-jay-27cross', cat: 'cat-dry', lat: 12.9258, lng: 77.5885, fill: 33, status: 'Normal', sensor: 'offline', bat: 12 },
      { code: 'SB-45-01', name: 'Sampige 8th Cross Hub', ward: 'ward-45', street: 'st-mal-sampige', cat: 'cat-wet', lat: 13.0058, lng: 77.5695, fill: 84, status: 'High', sensor: 'online', bat: 82 },
      { code: 'SB-45-02', name: 'Margosa Avenue Depot', ward: 'ward-45', street: 'st-mal-margosa', cat: 'cat-recyclable', lat: 13.0091, lng: 77.5721, fill: 39, status: 'Normal', sensor: 'online', bat: 95 },
      { code: 'SB-84-01', name: 'ITPL Gate 2 Smart Station', ward: 'ward-84', street: 'st-whi-itpl', cat: 'cat-dry', lat: 12.9852, lng: 77.7369, fill: 71, status: 'Moderate', sensor: 'online', bat: 89 },
      { code: 'SB-84-02', name: 'Varthur AECS Circle', ward: 'ward-84', street: 'st-whi-varthur', cat: 'cat-wet', lat: 12.9634, lng: 77.7176, fill: 87, status: 'High', sensor: 'online', bat: 74 },
      { code: 'SB-84-03', name: 'Whitefield Tech Bay', ward: 'ward-84', street: 'st-whi-itpl', cat: 'cat-special', lat: 12.9821, lng: 77.7412, fill: 24, status: 'Normal', sensor: 'online', bat: 99 },
    ];
    const insertBin = db.prepare(
      `INSERT INTO smart_bins (id, bin_code, name, city_id, ward_id, street_id, waste_category_id, lat, lng, fill_level, fill_status, sensor_status, battery_level, is_simulated, last_reading_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, datetime('now'))`
    );
    const insertDev = db.prepare(
      `INSERT INTO sensor_devices (id, bin_id, device_uid, api_key_hash, last_heartbeat_at) VALUES (?, ?, ?, ?, datetime('now'))`
    );
    const insertReading = db.prepare(
      `INSERT INTO sensor_readings (id, bin_id, device_id, fill_level, battery_level, temperature_c, is_simulated) VALUES (?, ?, ?, ?, ?, ?, 1)`
    );
    bins.forEach((b, idx) => {
      const binId = `bin-${idx + 1}`;
      const devId = `dev-${idx + 1}`;
      insertBin.run(binId, b.code, b.name, cityId, b.ward, b.street, b.cat, b.lat, b.lng, b.fill, b.status, b.sensor, b.bat);
      insertDev.run(devId, binId, `ESP32-${b.code}`, 'demo-device-key-hash');
      insertReading.run(randomUUID(), binId, devId, b.fill, b.bat, 27.4);
    });

    // 13. Sample Complaints across statuses
    const complaints = [
      {
        id: 'cmp-1', code: 'CMP-2026-1041', citId: 'user-cit-1', wardId: 'ward-80', streetId: 'st-ind-100ft',
        cat: 'overflowing_bin', desc: 'Smart bin SB-80-01 near Metro Plaza is overflowing onto pedestrian walkway.',
        lat: 12.9788, lng: 77.6409, status: 'Assigned', priority: 'critical',
      },
      {
        id: 'cmp-2', code: 'CMP-2026-1042', citId: 'user-cit-1', wardId: 'ward-80', streetId: 'st-ind-12main',
        cat: 'missed_collection', desc: 'Morning dry waste pickup skipped lane 3 behind 12th Main.',
        lat: 12.9742, lng: 77.6414, status: 'In Progress', priority: 'high',
      },
      {
        id: 'cmp-3', code: 'CMP-2026-1043', citId: 'user-cit-2', wardId: 'ward-151', streetId: 'st-kor-80ft',
        cat: 'roadside_garbage', desc: 'Unattended commercial packaging pile near Sony World signal.',
        lat: 12.9351, lng: 77.6242, status: 'Submitted', priority: 'medium',
      },
      {
        id: 'cmp-4', code: 'CMP-2026-1044', citId: 'user-cit-2', wardId: 'ward-151', streetId: 'st-kor-17main',
        cat: 'uncollected_wet', desc: 'Wet waste bin left unemptied after afternoon rain.',
        lat: 12.9381, lng: 77.6209, status: 'Acknowledged', priority: 'medium',
      },
      {
        id: 'cmp-5', code: 'CMP-2026-1045', citId: 'user-cit-1', wardId: 'ward-80', streetId: 'st-ind-cmh',
        cat: 'illegal_dumping', desc: 'Construction debris dumped beside CMH Cross corner.',
        lat: 12.9794, lng: 77.6381, status: 'Resolved', priority: 'high',
      },
      {
        id: 'cmp-6', code: 'CMP-2026-1046', citId: 'user-cit-2', wardId: 'ward-153', streetId: 'st-jay-11main',
        cat: 'missed_collection', desc: 'Recyclables collection delayed by 90 minutes.',
        lat: 12.9309, lng: 77.5837, status: 'Resolved', priority: 'low',
      },
    ];
    const insertCmp = db.prepare(
      `INSERT INTO complaints (id, complaint_code, citizen_id, ward_id, street_id, category, description, lat, lng, status, priority, resolution_notes, resolved_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertCmpHist = db.prepare(
      `INSERT INTO complaint_history (id, complaint_id, actor_id, from_status, to_status, note) VALUES (?, ?, ?, ?, ?, ?)`
    );
    for (const c of complaints) {
      const isRes = c.status === 'Resolved';
      insertCmp.run(
        c.id, c.code, c.citId, c.wardId, c.streetId, c.cat, c.desc, c.lat, c.lng, c.status, c.priority,
        isRes ? 'Area cleared and sanitized by ward crew.' : null,
        isRes ? new Date().toISOString() : null
      );
      insertCmpHist.run(randomUUID(), c.id, c.citId, null, 'Submitted', 'Citizen report filed');
      if (c.status !== 'Submitted') {
        insertCmpHist.run(randomUUID(), c.id, 'user-adm-1', 'Submitted', c.status, `Updated to ${c.status}`);
      }
    }
    db.prepare(
      'INSERT INTO complaint_assignments (id, complaint_id, worker_id, assigned_by) VALUES (?, ?, ?, ?)'
    ).run('ca-1', 'cmp-1', 'wrk-1', 'user-adm-1');
    db.prepare(
      'INSERT INTO complaint_assignments (id, complaint_id, worker_id, assigned_by) VALUES (?, ?, ?, ?)'
    ).run('ca-2', 'cmp-2', 'wrk-1', 'user-adm-1');

    // 14. Cleanliness Scores (calculated from real seeded metrics)
    const scores = [
      { ward: 'ward-80', score: 87.2, ccr: 92, mpr: 6, crr: 84, cbf: 25, insp: 90 },
      { ward: 'ward-151', score: 81.5, ccr: 86, mpr: 11, crr: 78, cbf: 25, insp: 86 },
      { ward: 'ward-153', score: 91.4, ccr: 95, mpr: 4, crr: 92, cbf: 0, insp: 94 },
      { ward: 'ward-45', score: 84.8, ccr: 89, mpr: 8, crr: 82, cbf: 15, insp: 88 },
      { ward: 'ward-84', score: 78.6, ccr: 82, mpr: 14, crr: 74, cbf: 18, insp: 83 },
    ];
    const insertScore = db.prepare(
      `INSERT INTO cleanliness_scores (id, ward_id, score, collection_completion_rate, missed_pickup_rate, complaint_resolution_rate, critical_bin_frequency, inspection_score)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const s of scores) insertScore.run(randomUUID(), s.ward, s.score, s.ccr, s.mpr, s.crr, s.cbf, s.insp);

    // 15. Notifications & Announcements
    const insertNotif = db.prepare(
      `INSERT INTO notifications (id, user_id, event_type, title, message, idempotency_key, is_read) VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    insertNotif.run(randomUUID(), 'user-cit-1', 'collection_reminder', 'Upcoming Morning Collection', 'Scheduled 07:30 – 08:30 pickup for 100 Feet Road, Indiranagar.', 'seed-notif-1', 0);
    insertNotif.run(randomUUID(), 'user-cit-1', 'complaint_acknowledged', 'Complaint CMP-2026-1041 Assigned', 'Worker Ramesh Kumar has been assigned to clear Smart Bin SB-80-01.', 'seed-notif-2', 0);
    insertNotif.run(randomUUID(), 'user-adm-1', 'critical_bin_alert', 'Critical Fill Alert: SB-80-01 (94%)', '100ft Road Metro Plaza wet waste smart bin exceeded 90% threshold.', 'seed-notif-3', 0);
    insertNotif.run(randomUUID(), 'user-adm-1', 'critical_bin_alert', 'Critical Fill Alert: SB-151-01 (92%)', '80ft Road Sony Junction smart bin requires priority dispatch.', 'seed-notif-4', 0);

    db.prepare(
      'INSERT INTO announcements (id, ward_id, author_id, title, message, severity) VALUES (?, ?, ?, ?, ?, ?)'
    ).run('ann-1', 'ward-80', 'user-adm-1', 'Zero-Mix Wet Waste Drive', 'Please ensure compostable kitchen waste contains zero plastic liners during morning rounds.', 'info');
    db.prepare(
      'INSERT INTO announcements (id, ward_id, author_id, title, message, severity) VALUES (?, NULL, ?, ?, ?, ?)'
    ).run('ann-2', 'user-adm-1', 'E-Waste Weekend Collection', 'Special e-waste vans operate every Sunday between 09:00 and 12:00 across all 5 pilot wards.', 'warning');

    // 16. Sample Collection Events & Waste Classification
    db.prepare(
      'INSERT INTO collection_events (id, schedule_id, route_id, point_id, vehicle_id, worker_id, event_type, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run('ce-1', 'sch-ind-1', 'route-80-am', 'pt-1', 'veh-1', 'wrk-1', 'completed', 'Completed morning wet waste sweep at 12th Main.');
    db.prepare(
      'INSERT INTO waste_classifications (id, user_id, predicted_category, confidence, disposal_guidance, recycling_guidance, safety_precautions, provider) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run('wc-seed-1', 'user-cit-1', 'recyclable', 0.94, 'Place clean crushed PET bottle in Teal Recyclables bin.', 'Remove cap and rinse lightly before collection.', 'None required.', 'demo-seed');

    db.prepare(
      'INSERT INTO audit_logs (id, actor_id, action, entity_type, entity_id, details_json) VALUES (?, ?, ?, ?, ?, ?)'
    ).run('aud-1', 'user-adm-1', 'DEMO_ENVIRONMENT_SEEDED', 'system', 'smartwaste', JSON.stringify({ wards: 5, bins: 16, vehicles: 6 }));

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}

initSchema();
seedDatabase(false);
