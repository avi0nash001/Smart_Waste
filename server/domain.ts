export interface ScheduleRule {
  id: string;
  ward_id: string;
  street_id: string | null;
  waste_category_id: string;
  waste_category_code: string;
  waste_category_name: string;
  day_of_week: number; // 0 = Sun .. 6 = Sat
  start_time: string;  // "07:30"
  end_time: string;    // "08:30"
  status: string;
  is_verified: boolean;
  vehicle_id?: string | null;
  vehicle_code?: string | null;
}

export interface ScheduleExceptionRule {
  id: string;
  schedule_id: string | null;
  ward_id: string | null;
  exception_date: string; // YYYY-MM-DD
  exception_type: 'holiday' | 'rescheduled' | 'cancelled';
  reason: string;
  override_start_time: string | null;
  override_end_time: string | null;
}

export interface NextPickupResult {
  scheduleId: string;
  date: string; // YYYY-MM-DD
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

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

export function toDateKey(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function parseTimeOnDate(date: Date, hhmm: string): Date {
  const [h, m] = hhmm.split(':').map(Number);
  const res = new Date(date.getFullYear(), date.getMonth(), date.getDate(), h || 0, m || 0, 0, 0);
  return res;
}

export function calculateNextPickup(
  schedules: ScheduleRule[],
  exceptions: ScheduleExceptionRule[],
  now: Date = new Date()
): NextPickupResult | null {
  if (!schedules || schedules.length === 0) return null;

  let best: { result: NextPickupResult; startTs: number } | null = null;

  // Look ahead 14 days to guarantee finding next valid non-cancelled pickup
  for (let offset = 0; offset < 14; offset++) {
    const candidateDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    const dow = candidateDay.getDay();
    const dateKey = toDateKey(candidateDay);

    for (const sched of schedules) {
      if (sched.status === 'suspended') continue;
      if (sched.day_of_week !== dow) continue;

      const matchedEx = exceptions.find(
        (ex) =>
          ex.exception_date === dateKey &&
          (ex.schedule_id === sched.id || (!ex.schedule_id && ex.ward_id === sched.ward_id))
      );

      if (matchedEx?.exception_type === 'cancelled' || matchedEx?.exception_type === 'holiday') {
        continue;
      }

      const startTime = matchedEx?.override_start_time || sched.start_time;
      const endTime = matchedEx?.override_end_time || sched.end_time;
      const startDt = parseTimeOnDate(candidateDay, startTime);
      const endDt = parseTimeOnDate(candidateDay, endTime);

      // Skip windows that already ended
      if (endDt.getTime() <= now.getTime()) continue;

      const minutesUntilStart = Math.max(0, Math.round((startDt.getTime() - now.getTime()) / 60000));
      const dayLabel =
        offset === 0
          ? 'Today'
          : offset === 1
          ? 'Tomorrow'
          : candidateDay.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

      const status =
        startDt.getTime() <= now.getTime() && endDt.getTime() > now.getTime()
          ? 'Collection Window Active'
          : matchedEx?.exception_type === 'rescheduled'
          ? 'Rescheduled'
          : sched.status === 'rescheduled'
          ? 'Rescheduled'
          : 'Scheduled';

      const result: NextPickupResult = {
        scheduleId: sched.id,
        date: dateKey,
        dayLabel,
        startTime,
        endTime,
        wasteCategoryCode: sched.waste_category_code,
        wasteCategoryName: sched.waste_category_name,
        status,
        isVerified: sched.is_verified,
        isHolidayAdjusted: Boolean(matchedEx),
        exceptionReason: matchedEx?.reason || null,
        minutesUntilStart,
        vehicleId: sched.vehicle_id || null,
        vehicleCode: sched.vehicle_code || null,
      };

      if (!best || startDt.getTime() < best.startTs) {
        best = { result, startTs: startDt.getTime() };
      }
    }
  }

  return best ? best.result : null;
}

export function hasDuplicateSchedule(
  existing: Array<{
    id?: string;
    ward_id: string;
    street_id: string | null;
    waste_category_id: string;
    day_of_week: number;
    start_time: string;
    end_time: string;
  }>,
  candidate: {
    id?: string;
    ward_id: string;
    street_id: string | null;
    waste_category_id: string;
    day_of_week: number;
    start_time: string;
    end_time: string;
  }
): boolean {
  return existing.some((s) => {
    if (candidate.id && s.id === candidate.id) return false;
    const sameLocation = s.ward_id === candidate.ward_id && (s.street_id || null) === (candidate.street_id || null);
    const sameCategory = s.waste_category_id === candidate.waste_category_id;
    const sameDay = s.day_of_week === candidate.day_of_week;
    if (!sameLocation || !sameCategory || !sameDay) return false;
    // Overlap check
    return candidate.start_time < s.end_time && candidate.end_time > s.start_time;
  });
}

export type FillStatus = 'Normal' | 'Moderate' | 'High' | 'Critical';

export function classifyBinFillLevel(fillPercent: number): FillStatus {
  const clamped = Math.max(0, Math.min(100, fillPercent));
  if (clamped <= 50) return 'Normal';
  if (clamped <= 75) return 'Moderate';
  if (clamped <= 90) return 'High';
  return 'Critical';
}

export function shouldTriggerBinAlert(previousStatus: FillStatus, newStatus: FillStatus): boolean {
  if (newStatus === 'Critical' && previousStatus !== 'Critical') return true;
  if (newStatus === 'High' && (previousStatus === 'Normal' || previousStatus === 'Moderate')) return true;
  return false;
}

export function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export interface ComplaintCandidate {
  category: string;
  lat: number;
  lng: number;
  createdAtMs: number;
}

export function findDuplicateComplaintId(
  existing: Array<ComplaintCandidate & { id: string; status: string }>,
  candidate: ComplaintCandidate,
  radiusKm: number = 0.25,
  windowHours: number = 48
): string | null {
  const maxAgeMs = windowHours * 3600 * 1000;
  for (const item of existing) {
    if (item.status === 'Resolved') continue;
    if (item.category !== candidate.category) continue;
    if (Math.abs(candidate.createdAtMs - item.createdAtMs) > maxAgeMs) continue;
    const dist = haversineDistanceKm(item.lat, item.lng, candidate.lat, candidate.lng);
    if (dist <= radiusKm) {
      return item.id;
    }
  }
  return null;
}

export interface RouteStop {
  id: string;
  name: string;
  lat: number;
  lng: number;
  priorityWeight?: number; // higher means visit earlier if critical bin/complaint nearby
}

export interface RouteOptimizationResult {
  originalOrder: RouteStop[];
  optimizedOrder: RouteStop[];
  originalDistanceKm: number;
  optimizedDistanceKm: number;
  distanceSavedKm: number;
  savingsPercent: number;
  method: string;
}

export function computePathDistanceKm(start: { lat: number; lng: number }, stops: RouteStop[]): number {
  if (stops.length === 0) return 0;
  let total = haversineDistanceKm(start.lat, start.lng, stops[0].lat, stops[0].lng);
  for (let i = 0; i < stops.length - 1; i++) {
    total += haversineDistanceKm(stops[i].lat, stops[i].lng, stops[i + 1].lat, stops[i + 1].lng);
  }
  return Number(total.toFixed(3));
}

export function optimizeRoutePoints(
  start: { lat: number; lng: number },
  stops: RouteStop[]
): RouteOptimizationResult {
  if (stops.length <= 1) {
    const dist = computePathDistanceKm(start, stops);
    return {
      originalOrder: stops,
      optimizedOrder: stops,
      originalDistanceKm: dist,
      optimizedDistanceKm: dist,
      distanceSavedKm: 0,
      savingsPercent: 0,
      method: 'nearest-neighbor-2opt-priority',
    };
  }

  const originalDistanceKm = computePathDistanceKm(start, stops);

  // Nearest-neighbor construction weighted lightly by priorityWeight (critical bins/complaints)
  const remaining = [...stops];
  const ordered: RouteStop[] = [];
  let current = start;

  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestCost = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const dist = haversineDistanceKm(current.lat, current.lng, remaining[i].lat, remaining[i].lng);
      const priorityDiscount = Math.min(0.45, (remaining[i].priorityWeight || 0) * 0.15);
      const effectiveCost = dist * (1 - priorityDiscount);
      if (effectiveCost < bestCost) {
        bestCost = effectiveCost;
        bestIdx = i;
      }
    }
    const [picked] = remaining.splice(bestIdx, 1);
    ordered.push(picked);
    current = { lat: picked.lat, lng: picked.lng };
  }

  // 2-opt local refinement to eliminate path crossings (pure geometric improvement)
  let improved = true;
  let iterations = 0;
  while (improved && iterations < 50) {
    improved = false;
    iterations++;
    for (let i = 0; i < ordered.length - 1; i++) {
      for (let j = i + 1; j < ordered.length; j++) {
        const candidate = [
          ...ordered.slice(0, i),
          ...ordered.slice(i, j + 1).reverse(),
          ...ordered.slice(j + 1),
        ];
        if (computePathDistanceKm(start, candidate) < computePathDistanceKm(start, ordered) - 0.001) {
          ordered.splice(0, ordered.length, ...candidate);
          improved = true;
        }
      }
    }
  }

  const optimizedDistanceKm = computePathDistanceKm(start, ordered);
  // Ensure we never claim fake savings if original was already optimal
  const finalOrder = optimizedDistanceKm <= originalDistanceKm ? ordered : stops;
  const finalDistanceKm = Math.min(optimizedDistanceKm, originalDistanceKm);
  const distanceSavedKm = Number(Math.max(0, originalDistanceKm - finalDistanceKm).toFixed(3));
  const savingsPercent =
    originalDistanceKm > 0 ? Number(((distanceSavedKm / originalDistanceKm) * 100).toFixed(1)) : 0;

  return {
    originalOrder: stops,
    optimizedOrder: finalOrder,
    originalDistanceKm,
    optimizedDistanceKm: finalDistanceKm,
    distanceSavedKm,
    savingsPercent,
    method: 'nearest-neighbor-2opt-priority',
  };
}

export interface CleanlinessIndicators {
  collectionCompletionRate: number; // 0-100
  missedPickupRate: number;         // 0-100
  complaintResolutionRate: number;  // 0-100
  criticalBinFrequency: number;     // 0-100 (% of bins currently critical)
  inspectionScore: number;          // 0-100
}

export function calculateWardCleanlinessScore(ind: CleanlinessIndicators): {
  score: number;
  breakdown: Array<{ label: string; weight: number; value: number; contribution: number }>;
} {
  const ccr = Math.max(0, Math.min(100, ind.collectionCompletionRate));
  const mprInv = Math.max(0, Math.min(100, 100 - ind.missedPickupRate));
  const crr = Math.max(0, Math.min(100, ind.complaintResolutionRate));
  const cbfInv = Math.max(0, Math.min(100, 100 - ind.criticalBinFrequency));
  const insp = Math.max(0, Math.min(100, ind.inspectionScore));

  const score = Number((0.35 * ccr + 0.2 * mprInv + 0.25 * crr + 0.1 * cbfInv + 0.1 * insp).toFixed(1));

  return {
    score,
    breakdown: [
      { label: 'Collection Completion Rate', weight: 0.35, value: ccr, contribution: Number((0.35 * ccr).toFixed(1)) },
      { label: 'On-Time Pickup Reliability (100 - Missed %)', weight: 0.2, value: mprInv, contribution: Number((0.2 * mprInv).toFixed(1)) },
      { label: 'Complaint Resolution Rate', weight: 0.25, value: crr, contribution: Number((0.25 * crr).toFixed(1)) },
      { label: 'Bin Capacity Health (100 - Critical %)', weight: 0.1, value: cbfInv, contribution: Number((0.1 * cbfInv).toFixed(1)) },
      { label: 'Sanitation Inspection Audit', weight: 0.1, value: insp, contribution: Number((0.1 * insp).toFixed(1)) },
    ],
  };
}
