'use strict';

const express = require('express');
const db = require('../database');
const V = require('../validate');
const { requireAuth, requireAdmin } = require('../auth');
const { logAudit } = require('../audit');
const {
  listDevices, getDevice, createDevice, updateDevice, deleteDevice,
  createApiKey, listApiKeys, deleteApiKey, authenticateApiKey,
  createSensorReading, getSensorReadings,
} = require('../devices');
const { fireWebhook } = require('../webhooks');
const { sensorLimiter } = require('../middleware/rateLimiters');
const { getClientIP, recordExists } = require('../middleware/helpers');

const router = express.Router();

// === Devices API (admin) ===
router.get('/devices', requireAuth, requireAdmin, (req, res) => {
  res.json(listDevices());
});

router.post('/devices', requireAuth, requireAdmin, (req, res) => {
  const name = V.reqStr(req.body.name, 100);
  if (!name) return res.status(400).json({ error: 'Device name is required' });

  const gardenId = req.body.garden_id && V.isUUID(req.body.garden_id) ? req.body.garden_id : null;
  if (req.body.garden_id != null && req.body.garden_id !== '') {
    if (!gardenId || !recordExists('gardens', gardenId)) {
      return res.status(400).json({ error: 'Invalid garden_id' });
    }
  }
  const deviceType = V.enumVal(req.body.device_type, ['sensor', 'controller', 'gateway']) || 'sensor';
  const description = V.str(req.body.description, 500);

  const device = createDevice(name, gardenId, deviceType, description);
  logAudit(req.user, 'create', 'device', device.id, `Created device "${name}"`, getClientIP(req));
  res.status(201).json(device);
});

router.get('/devices/:id', requireAuth, requireAdmin, (req, res) => {
  if (!V.isUUID(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
  const device = getDevice(req.params.id);
  if (!device) return res.status(404).json({ error: 'Not found' });
  res.json(device);
});

router.put('/devices/:id', requireAuth, requireAdmin, (req, res) => {
  if (!V.isUUID(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
  const name = V.reqStr(req.body.name, 100);
  if (!name) return res.status(400).json({ error: 'Device name is required' });

  const gardenId = req.body.garden_id && V.isUUID(req.body.garden_id) ? req.body.garden_id : null;
  if (req.body.garden_id != null && req.body.garden_id !== '') {
    if (!gardenId || !recordExists('gardens', gardenId)) {
      return res.status(400).json({ error: 'Invalid garden_id' });
    }
  }
  const deviceType = V.enumVal(req.body.device_type, ['sensor', 'controller', 'gateway']) || 'sensor';
  const description = V.str(req.body.description, 500);
  const isActive = req.body.is_active !== false;

  updateDevice(req.params.id, name, gardenId, deviceType, description, isActive);
  logAudit(req.user, 'update', 'device', req.params.id, `Updated device "${name}"`, getClientIP(req));
  res.json({ success: true });
});

router.delete('/devices/:id', requireAuth, requireAdmin, (req, res) => {
  if (!V.isUUID(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
  const device = getDevice(req.params.id);
  if (!device) return res.status(404).json({ error: 'Not found' });
  deleteDevice(req.params.id);
  logAudit(req.user, 'delete', 'device', req.params.id, `Deleted device "${device.name}"`, getClientIP(req));
  res.json({ success: true });
});

// === Device API Keys ===
router.get('/devices/:id/keys', requireAuth, requireAdmin, (req, res) => {
  if (!V.isUUID(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
  res.json(listApiKeys(req.params.id));
});

router.post('/devices/:id/keys', requireAuth, requireAdmin, (req, res) => {
  if (!V.isUUID(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
  const device = getDevice(req.params.id);
  if (!device) return res.status(404).json({ error: 'Device not found' });

  const label = V.str(req.body.label, 100) || 'default';
  const key = createApiKey(req.params.id, label);
  logAudit(req.user, 'create', 'api_key', key.id, `Created API key for device "${device.name}"`, getClientIP(req));
  res.status(201).json(key);
});

router.delete('/devices/:id/keys/:keyId', requireAuth, requireAdmin, (req, res) => {
  if (!V.isUUID(req.params.id) || !V.isUUID(req.params.keyId)) return res.status(400).json({ error: 'Invalid ID' });
  deleteApiKey(req.params.keyId);
  logAudit(req.user, 'delete', 'api_key', req.params.keyId, `Deleted API key`, getClientIP(req));
  res.json({ success: true });
});

// === Sensor Data Ingestion (API-key authenticated) ===
router.post('/sensor/readings', sensorLimiter, (req, res) => {
  const apiKey = req.headers['x-api-key'];
  const auth = authenticateApiKey(apiKey);
  if (!auth) return res.status(401).json({ error: 'Invalid or inactive API key' });

  const readings = Array.isArray(req.body.readings) ? req.body.readings : (req.body.metric_id ? [req.body] : []);
  if (readings.length === 0) return res.status(400).json({ error: 'No readings provided' });
  if (readings.length > 100) return res.status(400).json({ error: 'Max 100 readings per batch' });

  // Validate the whole batch before inserting anything (#27): devices get an
  // explicit error instead of silently dropped readings or accepted: 0.
  const parsed = [];
  for (let i = 0; i < readings.length; i++) {
    const r = readings[i] || {};
    const metricId = V.reqStr(r.metric_id, 100);
    if (!metricId) return res.status(400).json({ error: `Reading ${i}: metric_id is required` });
    const value = V.num(r.value, -1e9, 1e9);
    if (value == null) return res.status(400).json({ error: `Reading ${i}: value must be a number` });
    let recordedAt;
    if (r.recorded_at != null && r.recorded_at !== '') {
      recordedAt = V.isoDate(r.recorded_at);
      if (!recordedAt) return res.status(400).json({ error: `Reading ${i}: recorded_at is not a valid ISO date` });
    }
    parsed.push({ metricId, value, recordedAt });
  }

  const results = parsed.map(({ metricId, value, recordedAt }) =>
    createSensorReading(auth.device_id, metricId, value, recordedAt));

  if (results.length > 0) {
    fireWebhook('sensor_reading', { device_id: auth.device_id, device_name: auth.device_name, readings: results }).catch(() => {});
  }

  res.status(201).json({ accepted: results.length, readings: results });
});

router.get('/sensor/readings/:deviceId', requireAuth, (req, res) => {
  if (!V.isUUID(req.params.deviceId)) return res.status(400).json({ error: 'Invalid ID' });
  if (!getDevice(req.params.deviceId)) return res.status(404).json({ error: 'Device not found' });
  const limit = V.int(req.query.limit, 1, 1000) || 100;
  const offset = V.int(req.query.offset, 0, 100000) || 0;
  const metricId = V.str(req.query.metric_id, 100);
  res.json(getSensorReadings(req.params.deviceId, limit, offset, metricId));
});

// === Garden sensor time series (downsampled) (#21) ===
// Buckets sensor_readings from all of a garden's devices into evenly spaced
// intervals and returns per-bucket averages, so charts stay readable no
// matter how much telemetry the devices produce.
router.get('/gardens/:gardenId/sensor-series', requireAuth, (req, res) => {
  if (!V.isUUID(req.params.gardenId)) return res.status(400).json({ error: 'Invalid ID' });
  const metricId = V.reqStr(req.query.metric_id, 100);
  if (!metricId) return res.status(400).json({ error: 'metric_id is required' });

  let fromIso = null;
  let toIso = null;
  if (req.query.from) {
    const d = new Date(req.query.from);
    if (Number.isNaN(d.getTime())) return res.status(400).json({ error: 'from is not a valid date' });
    fromIso = d.toISOString();
  }
  if (req.query.to) {
    const d = new Date(req.query.to);
    if (Number.isNaN(d.getTime())) return res.status(400).json({ error: 'to is not a valid date' });
    // Bare YYYY-MM-DD means end of that day.
    toIso = new Date(d.getTime() + (/^\d{4}-\d{2}-\d{2}$/.test(String(req.query.to)) ? 86399999 : 0)).toISOString();
  }

  const params = [req.params.gardenId, metricId];
  const conditions = ['device_id IN (SELECT id FROM devices WHERE garden_id = ?)', 'metric_id = ?'];
  if (fromIso) { conditions.push('recorded_at >= ?'); params.push(fromIso); }
  if (toIso) { conditions.push('recorded_at <= ?'); params.push(toIso); }
  const fullWhere = conditions.join(' AND ');

  const range = db.prepare(
    `SELECT MIN(recorded_at) AS min_at, MAX(recorded_at) AS max_at FROM sensor_readings WHERE ${fullWhere}`
  ).get(...params);
  if (!range || !range.min_at) return res.json([]);

  const startMs = fromIso ? Math.min(new Date(fromIso).getTime(), new Date(range.min_at).getTime()) : new Date(range.min_at).getTime();
  const endMs = toIso ? Math.max(new Date(toIso).getTime(), new Date(range.max_at).getTime()) : Math.max(Date.now(), new Date(range.max_at).getTime());
  const spanMs = Math.max(endMs - startMs, 60000);

  // Default bucket count: roughly hourly points, clamped to 24-96.
  let buckets = V.int(req.query.buckets, 1, 500);
  if (!buckets) buckets = Math.min(96, Math.max(24, Math.ceil(spanMs / 3600000)));
  const bucketSec = Math.max(Math.round(spanMs / buckets / 1000), 60);
  const startEpoch = Math.floor(startMs / 1000);

  // CAST to INTEGER keeps SQLite's division integral — otherwise fractional
  // bucket ids would give every reading its own bucket.
  const rows = db.prepare(`
    SELECT CAST((CAST(strftime('%s', recorded_at) AS INTEGER) - ?) / ? AS INTEGER) AS bucket,
           AVG(value) AS value, COUNT(*) AS samples
    FROM sensor_readings
    WHERE ${fullWhere}
    GROUP BY bucket
    ORDER BY bucket
  `).all(startEpoch, bucketSec, ...params);

  res.json(rows.map(r => ({
    t: new Date((startEpoch + r.bucket * bucketSec) * 1000).toISOString(),
    value: r.value,
    samples: r.samples,
  })));
});

module.exports = router;
