'use strict';

const express = require('express');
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

module.exports = router;
