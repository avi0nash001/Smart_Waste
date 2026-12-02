export type RoleName = 'citizen' | 'worker' | 'supervisor' | 'admin';
export type LangCode = 'en' | 'kn' | 'hi';

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  fullName?: string;
  phone?: string;
  role: RoleName;
  preferred_language: LangCode;
  city_id?: string;
  ward_id?: string;
  locality_id?: string;
  street_id?: string;
  address_line?: string;
  city_name?: string;
  ward_name?: string;
  ward_number?: string;
  locality_name?: string;
  street_name?: string;
  street_lat?: number;
  street_lng?: number;
}

export interface City {
  id: string;
  name: string;
  state: string;
  timezone: string;
  center_lat: number;
  center_lng: number;
}

export interface Ward {
  id: string;
  city_id: string;
  ward_number: string;
  name: string;
  center_lat: number;
  center_lng: number;
  population: number;
}

export interface Locality {
  id: string;
  ward_id: string;
  name: string;
  postal_code?: string;
}

export interface Street {
  id: string;
  locality_id: string;
  name: string;
  lat: number;
  lng: number;
  locality_name?: string;
  ward_id?: string;
}

export interface WasteCategory {
  id: string;
  code: 'wet' | 'dry' | 'recyclable' | 'hazardous' | 'special';
  name: string;
  color_hex: string;
  disposal_instructions: string;
}

export interface NextPickup {
  scheduleId: string;
  date: string;
  dayLabel: string;
  startTime: string;
  endTime: string;
  wasteCategoryCode: string;
  wasteCategoryName: string;
  status: string;
  isVerified: boolean;
  isHolidayAdjusted: boolean;
  exceptionReason: string | null;
  minutesUntilStart: number;
  vehicleId: string | null;
  vehicleCode: string | null;
}

export interface ScheduleRecord {
  id: string;
  city_id: string;
  ward_id: string;
  ward_name: string;
  ward_number: string;
  locality_id: string | null;
  locality_name?: string;
  street_id: string | null;
  street_name?: string;
  waste_category_id: string;
  waste_category_code: string;
  waste_category_name: string;
  color_hex: string;
  vehicle_id: string | null;
  vehicle_code?: string;
  vehicle_status?: string;
  worker_id: string | null;
  worker_name?: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  status: string;
  is_verified: number;
}

export interface VehicleRecord {
  id: string;
  registration_number: string;
  vehicle_code: string;
  vehicle_type: string;
  capacity_kg: number;
  ward_id: string;
  ward_name?: string;
  ward_number?: string;
  operational_status: string;
  last_service_date?: string;
  lat: number;
  lng: number;
  speed_kmh: number;
  is_simulated: number;
  last_location_at: string;
  assigned_worker_name?: string;
  assigned_worker_id?: string;
}

export interface SmartBinRecord {
  id: string;
  bin_code: string;
  name: string;
  ward_id: string;
  ward_name: string;
  ward_number: string;
  street_id: string | null;
  street_name?: string;
  waste_category_code: string;
  waste_category_name: string;
  color_hex: string;
  lat: number;
  lng: number;
  capacity_liters: number;
  fill_level: number;
  fill_status: 'Normal' | 'Moderate' | 'High' | 'Critical';
  sensor_status: 'online' | 'offline' | 'maintenance';
  battery_level: number;
  is_simulated: number;
  last_reading_at: string;
  device_uid?: string;
  hardware_model?: string;
}

export interface ComplaintRecord {
  id: string;
  complaint_code: string;
  citizen_id: string;
  citizen_name: string;
  ward_id: string;
  ward_name: string;
  street_id: string | null;
  street_name?: string;
  category: string;
  description: string;
  lat: number;
  lng: number;
  status: 'Submitted' | 'Acknowledged' | 'Assigned' | 'In Progress' | 'Resolved' | 'Reopened';
  priority: 'low' | 'medium' | 'high' | 'critical';
  duplicate_of_id: string | null;
  resolution_notes: string | null;
  resolved_at: string | null;
  assigned_worker_id?: string;
  assigned_worker_name?: string;
  created_at: string;
  attachments?: Array<{ id: string; file_url: string; attachment_type: string }>;
  history?: Array<{ id: string; from_status: string | null; to_status: string; note: string; actor_name: string; created_at: string }>;
}

export interface NotificationRecord {
  id: string;
  event_type: string;
  title: string;
  message: string;
  is_read: number;
  created_at: string;
}

export interface WardScoreRecord {
  wardId: string;
  wardNumber: string;
  wardName: string;
  score: number;
  formula: string;
  breakdown: Array<{ label: string; weight: number; value: number; contribution: number }>;
}
