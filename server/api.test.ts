import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import { buildApiRouter } from './routes';

const app = express();
app.use(express.json());
app.use('/api', buildApiRouter());

let server: http.Server;
let baseUrl = '';

test.before(async () => {
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

test('public registration enforces citizen role and rejects role escalation', async () => {
  const res = await fetch(`${baseUrl}/api/v1/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'newcitizen@test.city',
      password: 'Password123',
      fullName: 'Test Resident',
      wardId: 'ward-80',
      streetId: 'st-ind-100ft',
      role: 'admin',
    }),
  });
  const body = (await res.json()) as { success: boolean; user: { role: string }; token: string };
  assert.equal(res.status, 201);
  assert.equal(body.user.role, 'citizen');

  // Citizen must be rejected from admin route
  const adminRes = await fetch(`${baseUrl}/api/v1/admin/users`, {
    headers: { Authorization: `Bearer ${body.token}` },
  });
  assert.equal(adminRes.status, 403);
});

test('end-to-end complaint submission, admin assignment, worker/admin resolution, and citizen notification', async () => {
  // 1. Citizen logs in
  const citLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'ananya.rao@smartwaste.city', password: 'SmartWaste@2026' }),
  });
  const citJson = (await citLogin.json()) as { token: string };
  assert.equal(citLogin.status, 200);

  // 2. Citizen submits complaint
  const cmpRes = await fetch(`${baseUrl}/api/v1/complaints`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${citJson.token}`,
    },
    body: JSON.stringify({
      wardId: 'ward-80',
      streetId: 'st-ind-100ft',
      category: 'missed_collection',
      description: 'Organic bin missed near 100ft park gate.',
    }),
  });
  const cmpJson = (await cmpRes.json()) as { data: { id: string; complaintCode: string } };
  assert.equal(cmpRes.status, 201);
  assert.ok(cmpJson.data.id);

  // 3. Admin logs in, assigns worker, and marks resolved
  const admLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@smartwaste.city', password: 'SmartWaste@2026' }),
  });
  const admJson = (await admLogin.json()) as { token: string };

  const assignRes = await fetch(`${baseUrl}/api/v1/complaints/${cmpJson.data.id}/assign`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${admJson.token}`,
    },
    body: JSON.stringify({ workerId: 'wrk-1', priority: 'high' }),
  });
  assert.equal(assignRes.status, 200);

  const resolveRes = await fetch(`${baseUrl}/api/v1/complaints/${cmpJson.data.id}/status`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${admJson.token}`,
    },
    body: JSON.stringify({ status: 'Resolved', resolutionNotes: 'Collected by spare van.' }),
  });
  assert.equal(resolveRes.status, 200);

  // 4. Citizen receives resolution notification
  const notifRes = await fetch(`${baseUrl}/api/v1/notifications`, {
    headers: { Authorization: `Bearer ${citJson.token}` },
  });
  const notifJson = (await notifRes.json()) as { data: Array<{ title: string }> };
  assert.ok(notifJson.data.some((n) => n.title.includes(cmpJson.data.complaintCode) && n.title.includes('Resolved')));
});

test('IoT sensor reading validates token and triggers alert on critical threshold crossing', async () => {
  const unauthRes = await fetch(`${baseUrl}/api/v1/iot/sensor-readings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ binCode: 'SB-80-03', fillLevel: 95 }),
  });
  assert.equal(unauthRes.status, 401);

  const firstRes = await fetch(`${baseUrl}/api/v1/iot/sensor-readings`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-iot-token': 'smartwaste-esp32-gateway-token',
    },
    body: JSON.stringify({ binCode: 'SB-80-03', fillLevel: 95, batteryLevel: 82 }),
  });
  const firstJson = (await firstRes.json()) as { data: { fillStatus: string; alertTriggered: boolean } };
  assert.equal(firstRes.status, 201);
  assert.equal(firstJson.data.fillStatus, 'Critical');
  assert.equal(firstJson.data.alertTriggered, true);

  // Repeated reading at Critical does not trigger duplicate alert
  const secondRes = await fetch(`${baseUrl}/api/v1/iot/sensor-readings`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-iot-token': 'smartwaste-esp32-gateway-token',
    },
    body: JSON.stringify({ binCode: 'SB-80-03', fillLevel: 97, batteryLevel: 81 }),
  });
  const secondJson = (await secondRes.json()) as { data: { alertTriggered: boolean } };
  assert.equal(secondJson.data.alertTriggered, false);
});

test('duplicate collection schedule creation is rejected with 409', async () => {
  const admLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@smartwaste.city', password: 'SmartWaste@2026' }),
  });
  const { token } = (await admLogin.json()) as { token: string };

  const dupRes = await fetch(`${baseUrl}/api/v1/schedules`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      wardId: 'ward-80',
      streetId: 'st-ind-100ft',
      wasteCategoryId: 'cat-wet',
      dayOfWeek: 1,
      startTime: '07:30',
      endTime: '08:30',
    }),
  });
  assert.equal(dupRes.status, 409);
});
