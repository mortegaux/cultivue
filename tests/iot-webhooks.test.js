'use strict';

// #21: IoT & webhooks — backoff schedule, task_due/harvest emitters,
// sensor-series endpoint, and retention purge.

require('./setup');
const assert = require('assert');
const crypto = require('crypto');
const supertest = require('supertest');

let app, request, db;

before(function () {
  app = require('../server/index');
  request = supertest(app);
  db = require('../server/database');
});

// Helper to get admin cookie (relies on auth.test.js running first)
async function getAdminCookie() {
  const res = await request.post('/api/auth/login').send({ username: 'admin', password: 'TestPass1' });
  const cookies = res.headers['set-cookie'];
  if (!cookies) return '';
  return cookies.map(c => c.split(';')[0]).join('; ');
}

// Poll fn() until truthy or timeout (for fire-and-forget webhook deliveries)
async function waitFor(fn, timeoutMs = 8000, stepMs = 50) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const v = await fn();
    if (v) return v;
    await new Promise(r => setTimeout(r, stepMs));
  }
  return null;
}

describe('IoT & Webhooks (#21)', function () {
  let cookie, gardenId, deviceId;

  before(async function () {
    cookie = await getAdminCookie();
    const g = await request.post('/api/gardens').set('Cookie', cookie)
      .send({ name: 'IoT Test Garden', garden_type_id: 'hydro-dwc', plant_types: ['vegetables'] });
    assert.strictEqual(g.status, 201);
    gardenId = g.body.id;
  });

  describe('webhook retry backoff', function () {
    it('doubles from the base delay and caps at 30s', function () {
      const { backoffDelayMs } = require('../server/webhooks');
      assert.strictEqual(backoffDelayMs(0, 1000), 1000);
      assert.strictEqual(backoffDelayMs(1, 1000), 2000);
      assert.strictEqual(backoffDelayMs(2, 1000), 4000);
      assert.strictEqual(backoffDelayMs(3, 1000), 8000);
      assert.strictEqual(backoffDelayMs(10, 1000), 30000); // capped
      // Test environment defaults to a 1ms base so the suite stays fast
      assert.strictEqual(backoffDelayMs(0), 1);
      assert.strictEqual(backoffDelayMs(4), 16);
    });
  });

  describe('task_due webhooks', function () {
    it('fires once for due tasks and dedupes on repeat runs', async function () {
      const { createWebhook, getWebhookLogs, deleteWebhook } = require('../server/webhooks');
      const { checkDueTaskWebhooks } = require('../server/taskDueNotices');

      // Unreachable host: delivery fails, but the attempt is logged.
      const wh = createWebhook('task-due-test', 'https://example.invalid/hook', null, ['task_due'], 1);
      const taskId = crypto.randomUUID();
      const today = new Date().toISOString().slice(0, 10);
      db.prepare('INSERT INTO tasks (id, garden_id, title, due_date) VALUES (?, ?, ?, ?)')
        .run(taskId, gardenId, 'IoT test due task', today);

      try {
        const fired = await checkDueTaskWebhooks();
        assert.ok(fired >= 1, 'expected at least one task_due webhook to fire');

        // Dedupe: a second run the same day must not re-fire
        const firedAgain = await checkDueTaskWebhooks();
        assert.strictEqual(firedAgain, 0, 'expected no duplicate task_due fires');

        const logs = getWebhookLogs(wh.id);
        assert.ok(logs.some(l => l.event === 'task_due'), 'expected a task_due delivery attempt in webhook_logs');

        // The task row is stamped with today's date
        const row = db.prepare('SELECT last_due_notified FROM tasks WHERE id=?').get(taskId);
        assert.strictEqual(row.last_due_notified, today);
      } finally {
        deleteWebhook(wh.id);
        db.prepare('DELETE FROM tasks WHERE id = ?').run(taskId);
      }
    });

    it('skips completed and future-due tasks', async function () {
      const { checkDueTaskWebhooks } = require('../server/taskDueNotices');
      const t1 = crypto.randomUUID();
      const t2 = crypto.randomUUID();
      const today = new Date().toISOString().slice(0, 10);
      const future = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
      db.prepare('INSERT INTO tasks (id, garden_id, title, due_date, is_completed) VALUES (?, ?, ?, ?, 1)')
        .run(t1, gardenId, 'Completed task', today);
      db.prepare('INSERT INTO tasks (id, garden_id, title, due_date) VALUES (?, ?, ?, ?)')
        .run(t2, gardenId, 'Future task', future);

      try {
        await checkDueTaskWebhooks();
        const r1 = db.prepare('SELECT last_due_notified FROM tasks WHERE id=?').get(t1);
        const r2 = db.prepare('SELECT last_due_notified FROM tasks WHERE id=?').get(t2);
        assert.strictEqual(r1.last_due_notified, null, 'completed task must not be notified');
        assert.strictEqual(r2.last_due_notified, null, 'future task must not be notified');
      } finally {
        db.prepare('DELETE FROM tasks WHERE id IN (?, ?)').run(t1, t2);
      }
    });
  });

  describe('harvest webhook', function () {
    it('fires when a plant transitions into the harvest stage', async function () {
      const { createWebhook, getWebhookLogs, deleteWebhook } = require('../server/webhooks');
      const wh = createWebhook('harvest-test', 'https://example.invalid/hook', null, ['harvest'], 1);

      const plant = await request.post(`/api/gardens/${gardenId}/plants`).set('Cookie', cookie)
        .send({ name: 'Harvest Test Plant', plant_type: 'vegetables', species: 'Tomatillo' });
      assert.strictEqual(plant.status, 201);

      try {
        const res = await request.put(`/api/plants/${plant.body.id}`).set('Cookie', cookie)
          .send({ name: 'Harvest Test Plant', plant_type: 'vegetables', species: 'Tomatillo', current_stage: 'harvest' });
        assert.strictEqual(res.status, 200);

        // Delivery is fire-and-forget: wait for the attempt to be logged
        const logged = await waitFor(() => {
          const logs = getWebhookLogs(wh.id).filter(l => l.event === 'harvest');
          return logs.length ? logs : null;
        });
        assert.ok(logged, 'expected a harvest webhook delivery attempt in webhook_logs');

        // Updating again without a stage change must not re-fire
        const before = getWebhookLogs(wh.id).filter(l => l.event === 'harvest').length;
        await request.put(`/api/plants/${plant.body.id}`).set('Cookie', cookie)
          .send({ name: 'Harvest Test Plant', plant_type: 'vegetables', species: 'Tomatillo', current_stage: 'harvest' });
        await new Promise(r => setTimeout(r, 500));
        const after = getWebhookLogs(wh.id).filter(l => l.event === 'harvest').length;
        assert.strictEqual(after, before, 'no re-fire when stage does not change');
      } finally {
        deleteWebhook(wh.id);
        db.prepare('DELETE FROM plants WHERE id = ?').run(plant.body.id);
      }
    });
  });

  describe('sensor series endpoint', function () {
    before(async function () {
      const dev = await request.post('/api/devices').set('Cookie', cookie)
        .send({ name: 'IoT Test Node', device_type: 'sensor', garden_id: gardenId });
      assert.strictEqual(dev.status, 201);
      deviceId = dev.body.id;
    });

    it('requires metric_id', async function () {
      const res = await request.get(`/api/gardens/${gardenId}/sensor-series`).set('Cookie', cookie);
      assert.strictEqual(res.status, 400);
    });

    it('returns downsampled buckets covering all readings', async function () {
      const ins = db.prepare('INSERT INTO sensor_readings (id, device_id, metric_id, value, recorded_at, created_at) VALUES (?, ?, ?, ?, ?, ?)');
      const now = Date.now();
      for (let i = 0; i < 12; i++) {
        const t = new Date(now - (11 - i) * 3600000).toISOString();
        ins.run(crypto.randomUUID(), deviceId, 'ph', 6.0 + (i % 3) * 0.1, t, t);
      }

      const res = await request.get(`/api/gardens/${gardenId}/sensor-series?metric_id=ph`).set('Cookie', cookie);
      assert.strictEqual(res.status, 200);
      assert.ok(Array.isArray(res.body));
      assert.ok(res.body.length >= 1, 'expected at least one bucket');
      const totalSamples = res.body.reduce((s, p) => s + p.samples, 0);
      assert.strictEqual(totalSamples, 12, 'all readings must land in a bucket');
      for (const p of res.body) {
        assert.ok(p.t && typeof p.value === 'number' && p.samples >= 1);
      }
    });

    it('honours the buckets parameter and from/to range', async function () {
      const res = await request.get(`/api/gardens/${gardenId}/sensor-series?metric_id=ph&buckets=4&from=${new Date(Date.now() - 6 * 3600000).toISOString()}`).set('Cookie', cookie);
      assert.strictEqual(res.status, 200);
      // A reading landing exactly on the window edge can add one boundary bucket.
      assert.ok(res.body.length <= 5, 'bucket count must be approximately respected');
      const totalSamples = res.body.reduce((s, p) => s + p.samples, 0);
      assert.strictEqual(totalSamples, 6, 'only readings inside the range are counted');
    });

    it('rejects invalid dates', async function () {
      const res = await request.get(`/api/gardens/${gardenId}/sensor-series?metric_id=ph&from=not-a-date`).set('Cookie', cookie);
      assert.strictEqual(res.status, 400);
    });
  });

  describe('sensor retention', function () {
    it('accepts sensor_retention_days via the settings API', async function () {
      const put = await request.put('/api/settings/sensor_retention_days').set('Cookie', cookie)
        .send({ value: 90, type: 'number' });
      assert.strictEqual(put.status, 200);
      const { getSensorRetentionDays } = require('../server/devices');
      assert.strictEqual(getSensorRetentionDays(), 90);
    });

    it('rejects unknown settings keys', async function () {
      const res = await request.put('/api/settings/not_a_real_setting').set('Cookie', cookie)
        .send({ value: 1 });
      assert.strictEqual(res.status, 400);
    });

    it('purges readings older than the retention window', function () {
      const { purgeExpiredSensorReadings } = require('../server/devices');
      const ins = db.prepare('INSERT INTO sensor_readings (id, device_id, metric_id, value, recorded_at, created_at) VALUES (?, ?, ?, ?, ?, ?)');
      const oldId = crypto.randomUUID();
      const newId = crypto.randomUUID();
      const oldT = new Date(Date.now() - 100 * 86400000).toISOString();
      const newT = new Date().toISOString();
      ins.run(oldId, deviceId, 'ph', 6.5, oldT, oldT);
      ins.run(newId, deviceId, 'ph', 6.6, newT, newT);

      const purged = purgeExpiredSensorReadings(90);
      assert.ok(purged >= 1, 'expected at least one row purged');
      assert.strictEqual(db.prepare('SELECT COUNT(*) AS c FROM sensor_readings WHERE id=?').get(oldId).c, 0, 'old reading must be purged');
      assert.strictEqual(db.prepare('SELECT COUNT(*) AS c FROM sensor_readings WHERE id=?').get(newId).c, 1, 'recent reading must survive');
    });

    it('does not purge when retention is disabled (<= 0)', function () {
      const { purgeExpiredSensorReadings } = require('../server/devices');
      const id = crypto.randomUUID();
      const oldT = new Date(Date.now() - 400 * 86400000).toISOString();
      db.prepare('INSERT INTO sensor_readings (id, device_id, metric_id, value, recorded_at, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, deviceId, 'ph', 6.5, oldT, oldT);
      const purged = purgeExpiredSensorReadings(0);
      assert.strictEqual(purged, 0, 'retention <= 0 must disable purging');
      assert.strictEqual(db.prepare('SELECT COUNT(*) AS c FROM sensor_readings WHERE id=?').get(id).c, 1);
      db.prepare('DELETE FROM sensor_readings WHERE id=?').run(id);
    });
  });
});
