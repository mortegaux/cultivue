'use strict';

const express = require('express');
const { randomUUID: uuidv4 } = require('crypto');
const db = require('../database');
const V = require('../validate');
const { requireAuth } = require('../auth');
const { logAudit } = require('../audit');
const { getClientIP, recordExists, sanitizeMetricData, csvCell } = require('../middleware/helpers');

const router = express.Router();

router.get('/gardens/:gardenId/logs', requireAuth, (req, res) => {
  if (!V.isUUID(req.params.gardenId)) return res.status(400).json({ error: 'Invalid ID' });

  const limit = V.int(req.query.limit, 1, 1000) || 200;
  const from = req.query.from;
  const to = req.query.to;
  let sql = 'SELECT * FROM log_entries WHERE garden_id=?';
  const params = [req.params.gardenId];

  if (from) { sql += ' AND timestamp >= ?'; params.push(new Date(from).toISOString()); }
  if (to) { sql += ' AND timestamp <= ?'; params.push(new Date(to + 'T23:59:59.999Z').toISOString()); }
  sql += ' ORDER BY timestamp DESC LIMIT ?';
  params.push(limit);

  const logs = db.prepare(sql).all(...params);
  res.json(logs.map(l => {
    let metricData = null;
    if (l.metric_data) { try { metricData = JSON.parse(l.metric_data); } catch { metricData = null; } }
    return { ...l, metric_data: metricData };
  }));
});

router.post('/gardens/:gardenId/logs', requireAuth, (req, res) => {
  if (!V.isUUID(req.params.gardenId)) return res.status(400).json({ error: 'Invalid ID' });
  if (!recordExists('gardens', req.params.gardenId)) return res.status(404).json({ error: 'Garden not found' });

  let ph = V.num(req.body.ph, 0, 14);
  let ppm = V.int(req.body.ppm, 0, 100000);
  let water_temp = V.num(req.body.water_temp, -10, 60);
  const nutrients = V.str(req.body.nutrients, 500);
  const notes = V.str(req.body.notes, 2000);

  const parsed = sanitizeMetricData(req.body.metric_data);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const metricData = parsed.data;

  if (ph == null && metricData.ph != null) ph = V.num(metricData.ph, 0, 14);
  if (ppm == null && metricData.ppm != null) ppm = V.int(metricData.ppm, 0, 100000);
  if (water_temp == null && metricData.water_temp != null) water_temp = V.num(metricData.water_temp, -10, 60);
  if (ph != null && metricData.ph == null) metricData.ph = ph;
  if (ppm != null && metricData.ppm == null) metricData.ppm = ppm;
  if (water_temp != null && metricData.water_temp == null) metricData.water_temp = water_temp;

  const id = uuidv4();
  const timestamp = new Date().toISOString();
  db.prepare('INSERT INTO log_entries (id, garden_id, timestamp, ph, ppm, water_temp, nutrients, notes, metric_data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, req.params.gardenId, timestamp, ph, ppm, water_temp, nutrients, notes, Object.keys(metricData).length > 0 ? JSON.stringify(metricData) : null);

  logAudit(req.user, 'create', 'log_entry', id, `pH:${ph ?? '-'} PPM:${ppm ?? '-'} Temp:${water_temp ?? '-'}`, getClientIP(req));
  res.status(201).json({ id, garden_id: req.params.gardenId, timestamp, ph, ppm, water_temp, nutrients, notes, metric_data: metricData });
});

router.put('/logs/:id', requireAuth, (req, res) => {
  if (!V.isUUID(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });

  const existing = db.prepare('SELECT * FROM log_entries WHERE id=?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Not found' });

  let ph = V.num(req.body.ph, 0, 14);
  let ppm = V.int(req.body.ppm, 0, 100000);
  let water_temp = V.num(req.body.water_temp, -10, 60);
  const nutrients = V.str(req.body.nutrients, 500);
  const notes = V.str(req.body.notes, 2000);
  const parsed = sanitizeMetricData(req.body.metric_data);
  if (parsed.error) return res.status(400).json({ error: parsed.error });
  const metricData = parsed.data;

  if (ph == null && metricData.ph != null) ph = V.num(metricData.ph, 0, 14);
  if (ppm == null && metricData.ppm != null) ppm = V.int(metricData.ppm, 0, 100000);
  if (water_temp == null && metricData.water_temp != null) water_temp = V.num(metricData.water_temp, -10, 60);
  if (ph != null && metricData.ph == null) metricData.ph = ph;
  if (ppm != null && metricData.ppm == null) metricData.ppm = ppm;
  if (water_temp != null && metricData.water_temp == null) metricData.water_temp = water_temp;

  db.prepare('UPDATE log_entries SET ph=?, ppm=?, water_temp=?, nutrients=?, notes=?, metric_data=? WHERE id=?')
    .run(ph, ppm, water_temp, nutrients, notes, Object.keys(metricData).length > 0 ? JSON.stringify(metricData) : null, req.params.id);

  logAudit(req.user, 'update', 'log_entry', req.params.id, `Updated log entry`, getClientIP(req));
  res.json({ success: true });
});

router.delete('/logs/:id', requireAuth, (req, res) => {
  if (!V.isUUID(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });

  const result = db.prepare('DELETE FROM log_entries WHERE id=?').run(req.params.id);
  if (result.changes === 0) return res.status(404).json({ error: 'Not found' });
  logAudit(req.user, 'delete', 'log_entry', req.params.id, null, getClientIP(req));
  res.json({ success: true });
});

router.get('/export/logs/:gardenId', requireAuth, (req, res) => {
  if (!V.isUUID(req.params.gardenId)) return res.status(400).json({ error: 'Invalid ID' });

  const logs = db.prepare('SELECT * FROM log_entries WHERE garden_id=? ORDER BY timestamp DESC').all(req.params.gardenId);
  const garden = db.prepare('SELECT name, garden_type_id FROM gardens WHERE id=?').get(req.params.gardenId);

  const metricCols = new Map();
  if (garden?.garden_type_id) {
    const typeMetrics = db.prepare(`
      SELECT md.id, md.name FROM garden_type_metrics gtm
      JOIN metric_definitions md ON gtm.metric_id = md.id
      WHERE gtm.garden_type_id = ? ORDER BY md.sort_order ASC
    `).all(garden.garden_type_id);
    for (const m of typeMetrics) metricCols.set(m.id, m.name);
  }
  const parsedLogs = logs.map(l => {
    let md = {};
    if (l.metric_data) { try { md = JSON.parse(l.metric_data) || {}; } catch { md = {}; } }
    if (l.ph != null && md.ph == null) md.ph = l.ph;
    if (l.ppm != null && md.ppm == null) md.ppm = l.ppm;
    if (l.water_temp != null && md.water_temp == null) md.water_temp = l.water_temp;
    for (const k of Object.keys(md)) {
      if (!metricCols.has(k)) metricCols.set(k, k);
    }
    return { ...l, _md: md };
  });
  if (metricCols.size === 0) {
    metricCols.set('ph', 'pH');
    metricCols.set('ppm', 'PPM');
    metricCols.set('water_temp', 'Water Temp');
  }

  const metricKeys = Array.from(metricCols.keys());
  const headers = ['Date', ...metricKeys.map(k => csvCell(metricCols.get(k))), 'Nutrients', 'Notes'];
  const rows = parsedLogs.map(l => [
    csvCell(l.timestamp),
    ...metricKeys.map(k => csvCell(l._md[k] ?? '')),
    csvCell(l.nutrients || ''),
    csvCell(l.notes || '')
  ]);

  const csv = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="${(garden?.name || 'logs').replace(/[^a-zA-Z0-9]/g, '_')}_logs.csv"`);
  res.send(csv);
});

module.exports = router;
