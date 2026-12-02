import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateNextPickup,
  hasDuplicateSchedule,
  classifyBinFillLevel,
  shouldTriggerBinAlert,
  findDuplicateComplaintId,
  optimizeRoutePoints,
  calculateWardCleanlinessScore,
} from './domain';

test('calculateNextPickup skips public holidays and selects earliest valid window', () => {
  const now = new Date(2026, 10, 13, 9, 0, 0); // Friday Nov 13, 2026 09:00
  const schedules = [
    {
      id: 's1',
      ward_id: 'w1',
      street_id: 'st1',
      waste_category_id: 'wc1',
      waste_category_code: 'wet',
      waste_category_name: 'Wet Organic Waste',
      day_of_week: 5, // Friday (already passed at 07:30-08:30)
      start_time: '07:30',
      end_time: '08:30',
      status: 'scheduled',
      is_verified: true,
    },
    {
      id: 's2',
      ward_id: 'w1',
      street_id: 'st1',
      waste_category_id: 'wc2',
      waste_category_code: 'dry',
      waste_category_name: 'Dry Solid Waste',
      day_of_week: 6, // Saturday Nov 14
      start_time: '08:00',
      end_time: '09:00',
      status: 'scheduled',
      is_verified: true,
    },
    {
      id: 's3',
      ward_id: 'w1',
      street_id: 'st1',
      waste_category_id: 'wc3',
      waste_category_code: 'recyclable',
      waste_category_name: 'Clean Recyclables',
      day_of_week: 0, // Sunday Nov 15
      start_time: '09:00',
      end_time: '10:00',
      status: 'scheduled',
      is_verified: true,
    },
  ];
  const exceptions = [
    {
      id: 'ex1',
      schedule_id: null,
      ward_id: 'w1',
      exception_date: '2026-11-14',
      exception_type: 'holiday' as const,
      reason: 'Municipal Foundation Day',
      override_start_time: null,
      override_end_time: null,
    },
  ];

  const next = calculateNextPickup(schedules, exceptions, now);
  assert.ok(next);
  assert.equal(next.scheduleId, 's3');
  assert.equal(next.date, '2026-11-15');
  assert.equal(next.wasteCategoryCode, 'recyclable');
});

test('hasDuplicateSchedule detects overlapping time windows for same location and category', () => {
  const existing = [
    {
      id: 's1',
      ward_id: 'w1',
      street_id: 'st1',
      waste_category_id: 'wc1',
      day_of_week: 1,
      start_time: '07:30',
      end_time: '08:30',
    },
  ];

  assert.equal(
    hasDuplicateSchedule(existing, {
      ward_id: 'w1',
      street_id: 'st1',
      waste_category_id: 'wc1',
      day_of_week: 1,
      start_time: '08:00',
      end_time: '09:00',
    }),
    true
  );

  assert.equal(
    hasDuplicateSchedule(existing, {
      ward_id: 'w1',
      street_id: 'st1',
      waste_category_id: 'wc1',
      day_of_week: 1,
      start_time: '09:00',
      end_time: '10:00',
    }),
    false
  );
});

test('classifyBinFillLevel & shouldTriggerBinAlert enforce thresholds without duplicate firing', () => {
  assert.equal(classifyBinFillLevel(0), 'Normal');
  assert.equal(classifyBinFillLevel(50), 'Normal');
  assert.equal(classifyBinFillLevel(51), 'Moderate');
  assert.equal(classifyBinFillLevel(76), 'High');
  assert.equal(classifyBinFillLevel(91), 'Critical');

  assert.equal(shouldTriggerBinAlert('High', 'Critical'), true);
  assert.equal(shouldTriggerBinAlert('Critical', 'Critical'), false);
  assert.equal(shouldTriggerBinAlert('Moderate', 'High'), true);
});

test('findDuplicateComplaintId detects nearby recent complaints of same category', () => {
  const now = Date.now();
  const existing = [
    {
      id: 'c1',
      category: 'overflowing_bin',
      lat: 12.9716,
      lng: 77.5946,
      createdAtMs: now - 2 * 3600 * 1000,
      status: 'Submitted',
    },
  ];

  const dup = findDuplicateComplaintId(existing, {
    category: 'overflowing_bin',
    lat: 12.972,
    lng: 77.595,
    createdAtMs: now,
  });
  assert.equal(dup, 'c1');

  const far = findDuplicateComplaintId(existing, {
    category: 'overflowing_bin',
    lat: 12.99,
    lng: 77.62,
    createdAtMs: now,
  });
  assert.equal(far, null);
});

test('optimizeRoutePoints reduces zigzag route distance honestly', () => {
  const start = { lat: 12.97, lng: 77.60 };
  const zigzagStops = [
    { id: 'p1', name: 'Stop Far', lat: 12.99, lng: 77.64 },
    { id: 'p2', name: 'Stop Near', lat: 12.972, lng: 77.605 },
    { id: 'p3', name: 'Stop Mid', lat: 12.98, lng: 77.62 },
  ];
  const res = optimizeRoutePoints(start, zigzagStops);
  assert.ok(res.optimizedDistanceKm < res.originalDistanceKm);
  assert.ok(res.savingsPercent > 0);
  assert.equal(res.optimizedOrder[0].id, 'p2');
});

test('calculateWardCleanlinessScore uses transparent weighted indicators', () => {
  const res = calculateWardCleanlinessScore({
    collectionCompletionRate: 90,
    missedPickupRate: 10,
    complaintResolutionRate: 80,
    criticalBinFrequency: 20,
    inspectionScore: 90,
  });
  // 0.35*90 + 0.20*90 + 0.25*80 + 0.10*80 + 0.10*90 = 31.5 + 18 + 20 + 8 + 9 = 86.5
  assert.equal(res.score, 86.5);
  assert.equal(res.breakdown.length, 5);
});
