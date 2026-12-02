-- SmartWaste PostgreSQL / Supabase Initial Schema Migration
-- Covers all 30 normalized tables, indexes, constraints, and RLS policies.

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. roles
CREATE TABLE IF NOT EXISTS roles (
  id SERIAL PRIMARY KEY,
  name TEXT UNIQUE NOT NULL CHECK (name IN ('citizen', 'worker', 'supervisor', 'admin')),
  description TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. cities
CREATE TABLE IF NOT EXISTS cities (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT UNIQUE NOT NULL,
  state TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  center_lat DOUBLE PRECISION NOT NULL,
  center_lng DOUBLE PRECISION NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. wards
CREATE TABLE IF NOT EXISTS wards (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  city_id UUID NOT NULL REFERENCES cities(id) ON DELETE CASCADE,
  ward_number TEXT NOT NULL,
  name TEXT NOT NULL,
  center_lat DOUBLE PRECISION NOT NULL,
  center_lng DOUBLE PRECISION NOT NULL,
  population INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(city_id, ward_number)
);

-- 4. localities
CREATE TABLE IF NOT EXISTS localities (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  ward_id UUID NOT NULL REFERENCES wards(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  postal_code TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. streets
CREATE TABLE IF NOT EXISTS streets (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  locality_id UUID NOT NULL REFERENCES localities(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. profiles
CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  phone TEXT,
  role_id INTEGER NOT NULL REFERENCES roles(id),
  preferred_language TEXT NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en', 'kn', 'hi')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. user_locations
CREATE TABLE IF NOT EXISTS user_locations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID UNIQUE NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  city_id UUID NOT NULL REFERENCES cities(id),
  ward_id UUID NOT NULL REFERENCES wards(id),
  locality_id UUID NOT NULL REFERENCES localities(id),
  street_id UUID NOT NULL REFERENCES streets(id),
  address_line TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. waste_categories
CREATE TABLE IF NOT EXISTS waste_categories (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  code TEXT UNIQUE NOT NULL CHECK (code IN ('wet', 'dry', 'recyclable', 'hazardous', 'special')),
  name TEXT NOT NULL,
  color_hex TEXT NOT NULL,
  disposal_instructions TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. workers
CREATE TABLE IF NOT EXISTS workers (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  profile_id UUID UNIQUE NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  employee_code TEXT UNIQUE NOT NULL,
  assigned_ward_id UUID REFERENCES wards(id),
  shift_start TEXT NOT NULL DEFAULT '06:30',
  shift_end TEXT NOT NULL DEFAULT '14:30',
  status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'on_route', 'off_duty')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. vehicles
CREATE TABLE IF NOT EXISTS vehicles (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  registration_number TEXT UNIQUE NOT NULL,
  vehicle_code TEXT UNIQUE NOT NULL,
  vehicle_type TEXT NOT NULL,
  capacity_kg INTEGER NOT NULL,
  ward_id UUID REFERENCES wards(id),
  operational_status TEXT NOT NULL DEFAULT 'idle' CHECK (operational_status IN ('Not Started', 'On Route', 'Approaching', 'Collection in Progress', 'Completed', 'Delayed', 'Offline', 'idle', 'maintenance')),
  last_service_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. vehicle_assignments
CREATE TABLE IF NOT EXISTS vehicle_assignments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  vehicle_id UUID NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  worker_id UUID NOT NULL REFERENCES workers(id) ON DELETE CASCADE,
  assigned_date DATE NOT NULL DEFAULT CURRENT_DATE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. collection_routes
CREATE TABLE IF NOT EXISTS collection_routes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT NOT NULL,
  ward_id UUID NOT NULL REFERENCES wards(id),
  vehicle_id UUID REFERENCES vehicles(id),
  worker_id UUID REFERENCES workers(id),
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'in_progress', 'completed', 'delayed')),
  total_distance_km DOUBLE PRECISION DEFAULT 0,
  optimized_distance_km DOUBLE PRECISION DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. collection_points
CREATE TABLE IF NOT EXISTS collection_points (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  route_id UUID NOT NULL REFERENCES collection_routes(id) ON DELETE CASCADE,
  street_id UUID REFERENCES streets(id),
  name TEXT NOT NULL,
  sequence_order INTEGER NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'missed', 'blocked')),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 14. collection_schedules
CREATE TABLE IF NOT EXISTS collection_schedules (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  city_id UUID NOT NULL REFERENCES cities(id),
  ward_id UUID NOT NULL REFERENCES wards(id),
  locality_id UUID REFERENCES localities(id),
  street_id UUID REFERENCES streets(id),
  waste_category_id UUID NOT NULL REFERENCES waste_categories(id),
  vehicle_id UUID REFERENCES vehicles(id),
  worker_id UUID REFERENCES workers(id),
  day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'rescheduled', 'suspended')),
  is_verified BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(ward_id, street_id, waste_category_id, day_of_week, start_time)
);

-- 15. schedule_exceptions
CREATE TABLE IF NOT EXISTS schedule_exceptions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  schedule_id UUID REFERENCES collection_schedules(id) ON DELETE CASCADE,
  ward_id UUID REFERENCES wards(id),
  exception_date DATE NOT NULL,
  exception_type TEXT NOT NULL CHECK (exception_type IN ('holiday', 'rescheduled', 'cancelled')),
  reason TEXT NOT NULL,
  override_start_time TEXT,
  override_end_time TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 16. collection_events
CREATE TABLE IF NOT EXISTS collection_events (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  schedule_id UUID REFERENCES collection_schedules(id),
  route_id UUID REFERENCES collection_routes(id),
  point_id UUID REFERENCES collection_points(id),
  vehicle_id UUID REFERENCES vehicles(id),
  worker_id UUID REFERENCES workers(id),
  event_type TEXT NOT NULL CHECK (event_type IN ('started', 'completed', 'missed', 'blocked_road', 'overflow_reported')),
  notes TEXT,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 17. vehicle_locations
CREATE TABLE IF NOT EXISTS vehicle_locations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  vehicle_id UUID NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  speed_kmh DOUBLE PRECISION DEFAULT 0,
  heading DOUBLE PRECISION DEFAULT 0,
  is_simulated BOOLEAN NOT NULL DEFAULT FALSE,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 18. smart_bins
CREATE TABLE IF NOT EXISTS smart_bins (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  bin_code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  city_id UUID NOT NULL REFERENCES cities(id),
  ward_id UUID NOT NULL REFERENCES wards(id),
  street_id UUID REFERENCES streets(id),
  waste_category_id UUID NOT NULL REFERENCES waste_categories(id),
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  capacity_liters INTEGER NOT NULL DEFAULT 240,
  fill_level INTEGER NOT NULL DEFAULT 0 CHECK (fill_level BETWEEN 0 AND 100),
  fill_status TEXT NOT NULL DEFAULT 'Normal' CHECK (fill_status IN ('Normal', 'Moderate', 'High', 'Critical')),
  sensor_status TEXT NOT NULL DEFAULT 'online' CHECK (sensor_status IN ('online', 'offline', 'maintenance')),
  battery_level INTEGER DEFAULT 100 CHECK (battery_level BETWEEN 0 AND 100),
  is_simulated BOOLEAN NOT NULL DEFAULT FALSE,
  last_reading_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 19. sensor_devices
CREATE TABLE IF NOT EXISTS sensor_devices (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  bin_id UUID UNIQUE NOT NULL REFERENCES smart_bins(id) ON DELETE CASCADE,
  device_uid TEXT UNIQUE NOT NULL,
  hardware_model TEXT NOT NULL DEFAULT 'ESP32-HC-SR04',
  firmware_version TEXT NOT NULL DEFAULT '2.1.0',
  api_key_hash TEXT NOT NULL,
  last_heartbeat_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 20. sensor_readings
CREATE TABLE IF NOT EXISTS sensor_readings (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  bin_id UUID NOT NULL REFERENCES smart_bins(id) ON DELETE CASCADE,
  device_id UUID REFERENCES sensor_devices(id),
  fill_level INTEGER NOT NULL CHECK (fill_level BETWEEN 0 AND 100),
  battery_level INTEGER,
  temperature_c DOUBLE PRECISION,
  is_simulated BOOLEAN NOT NULL DEFAULT FALSE,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 21. complaints
CREATE TABLE IF NOT EXISTS complaints (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  complaint_code TEXT UNIQUE NOT NULL,
  citizen_id UUID NOT NULL REFERENCES profiles(id),
  ward_id UUID NOT NULL REFERENCES wards(id),
  street_id UUID REFERENCES streets(id),
  category TEXT NOT NULL CHECK (category IN ('missed_collection', 'overflowing_bin', 'illegal_dumping', 'uncollected_wet', 'uncollected_dry', 'roadside_garbage', 'other')),
  description TEXT NOT NULL,
  lat DOUBLE PRECISION NOT NULL,
  lng DOUBLE PRECISION NOT NULL,
  status TEXT NOT NULL DEFAULT 'Submitted' CHECK (status IN ('Submitted', 'Acknowledged', 'Assigned', 'In Progress', 'Resolved', 'Reopened')),
  priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'critical')),
  duplicate_of_id UUID REFERENCES complaints(id),
  resolution_notes TEXT,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 22. complaint_attachments
CREATE TABLE IF NOT EXISTS complaint_attachments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  complaint_id UUID NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  uploaded_by UUID NOT NULL REFERENCES profiles(id),
  file_url TEXT NOT NULL,
  attachment_type TEXT NOT NULL DEFAULT 'evidence' CHECK (attachment_type IN ('evidence', 'resolution')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 23. complaint_assignments
CREATE TABLE IF NOT EXISTS complaint_assignments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  complaint_id UUID NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  worker_id UUID NOT NULL REFERENCES workers(id),
  assigned_by UUID NOT NULL REFERENCES profiles(id),
  accepted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 24. complaint_history
CREATE TABLE IF NOT EXISTS complaint_history (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  complaint_id UUID NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  actor_id UUID NOT NULL REFERENCES profiles(id),
  from_status TEXT,
  to_status TEXT NOT NULL,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 25. notifications
CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  idempotency_key TEXT UNIQUE,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  metadata_json JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 26. notification_preferences
CREATE TABLE IF NOT EXISTS notification_preferences (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID UNIQUE NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  in_app_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  browser_push_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  email_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  sms_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  reminder_minutes_before INTEGER NOT NULL DEFAULT 60,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 27. waste_classifications
CREATE TABLE IF NOT EXISTS waste_classifications (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  image_url TEXT,
  predicted_category TEXT NOT NULL,
  confidence DOUBLE PRECISION NOT NULL,
  disposal_guidance TEXT NOT NULL,
  recycling_guidance TEXT NOT NULL,
  safety_precautions TEXT,
  provider TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 28. cleanliness_scores
CREATE TABLE IF NOT EXISTS cleanliness_scores (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  ward_id UUID NOT NULL REFERENCES wards(id) ON DELETE CASCADE,
  score DOUBLE PRECISION NOT NULL,
  collection_completion_rate DOUBLE PRECISION NOT NULL,
  missed_pickup_rate DOUBLE PRECISION NOT NULL,
  complaint_resolution_rate DOUBLE PRECISION NOT NULL,
  critical_bin_frequency DOUBLE PRECISION NOT NULL,
  inspection_score DOUBLE PRECISION NOT NULL,
  calculated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 29. announcements
CREATE TABLE IF NOT EXISTS announcements (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  ward_id UUID REFERENCES wards(id),
  author_id UUID NOT NULL REFERENCES profiles(id),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'urgent')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 30. audit_logs
CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  actor_id UUID REFERENCES profiles(id),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  details_json JSONB DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes for frequent queries
CREATE INDEX IF NOT EXISTS idx_schedules_ward_street ON collection_schedules(ward_id, street_id);
CREATE INDEX IF NOT EXISTS idx_vehicle_locations_vehicle_time ON vehicle_locations(vehicle_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_sensor_readings_bin_time ON sensor_readings(bin_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_complaints_ward_status ON complaints(ward_id, status);
CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, is_read);
CREATE INDEX IF NOT EXISTS idx_audit_logs_time ON audit_logs(created_at DESC);

-- Enable Supabase Row Level Security
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE complaints ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE collection_schedules ENABLE ROW LEVEL SECURITY;

-- Example RLS Policies for Supabase Deployment
CREATE POLICY "Citizens view own notifications" ON notifications FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Citizens view own complaints" ON complaints FOR SELECT USING (auth.uid() = citizen_id);
CREATE POLICY "Public schedules readable by authenticated users" ON collection_schedules FOR SELECT TO authenticated USING (true);
