'use strict';

const express = require('express');
const { randomUUID: uuidv4 } = require('crypto');
const db = require('../database');
const V = require('../validate');
const { requireAuth, requireAdmin } = require('../auth');
const { logAudit, getAuditLogs } = require('../audit');
const { getClientIP, recordExists } = require('../middleware/helpers');

const router = express.Router();

// === Gardens API ===
router.get('/gardens', requireAuth, (req, res) => {
  const gardens = db.prepare('SELECT g.*, l.name as location_name FROM gardens g LEFT JOIN locations l ON g.location_id = l.id ORDER BY g.start_date DESC').all();
  res.json(gardens.map(g => ({ ...g, is_active: !!g.is_active, plant_types: g.plant_types ? g.plant_types.split(',') : [] })));
});

router.post('/gardens', requireAuth, (req, res) => {
  const name = V.reqStr(req.body.name, 100);
  const garden_type_id = V.str(req.body.garden_type_id, 100);
  if (garden_type_id && !recordExists('garden_types', garden_type_id)) {
    return res.status(400).json({ error: 'Unknown garden_type_id' });
  }
  // Valid SYSTEM_TYPES value wins; otherwise fall back to the garden type id.
  // One of the two is required (no silent default) per #24.
  const system_type = V.enumVal(req.body.system_type, V.SYSTEM_TYPES) || garden_type_id;
  if (!system_type) return res.status(400).json({ error: 'system_type or garden_type_id is required' });
  const plant_types = V.enumArray(req.body.plant_types, V.PLANT_TYPES) || ['other'];
  const start_date = V.isoDate(req.body.start_date) || new Date().toISOString();
  const location_id = req.body.location_id && V.isUUID(req.body.location_id) ? req.body.location_id : null;

  if (!name) return res.status(400).json({ error: 'Garden name is required' });
  if (req.body.location_id != null && req.body.location_id !== '') {
    if (!location_id || !recordExists('locations', location_id)) {
      return res.status(400).json({ error: 'Invalid location_id' });
    }
  }

  const id = uuidv4();
  db.prepare('INSERT INTO gardens (id, name, system_type, plant_types, start_date, garden_type_id, location_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, name, system_type, plant_types.join(','), start_date, garden_type_id || null, location_id);

  logAudit(req.user, 'create', 'garden', id, `Created garden "${name}"`, getClientIP(req));
  res.status(201).json({ id, name, system_type, plant_types, start_date, is_active: true, garden_type_id, location_id });
});

router.put('/gardens/:id', requireAuth, (req, res) => {
  if (!V.isUUID(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });

  const name = V.reqStr(req.body.name, 100);
  const garden_type_id = V.str(req.body.garden_type_id, 100);
  if (garden_type_id && !recordExists('garden_types', garden_type_id)) {
    return res.status(400).json({ error: 'Unknown garden_type_id' });
  }
  // Valid SYSTEM_TYPES value wins, then the garden type id, then a legacy
  // passthrough for pre-garden_types rows. Empty system_type is rejected (#24).
  let system_type = V.enumVal(req.body.system_type, V.SYSTEM_TYPES) || garden_type_id || V.str(req.body.system_type, 100);
  if (!system_type) return res.status(400).json({ error: 'system_type or garden_type_id is required' });
  const plant_types = V.enumArray(req.body.plant_types, V.PLANT_TYPES) || ['other'];
  const is_active = req.body.is_active ? 1 : 0;
  const location_id = req.body.location_id && V.isUUID(req.body.location_id) ? req.body.location_id : null;

  if (!name) return res.status(400).json({ error: 'Invalid input' });
  if (req.body.location_id != null && req.body.location_id !== '') {
    if (!location_id || !recordExists('locations', location_id)) {
      return res.status(400).json({ error: 'Invalid location_id' });
    }
  }

  const result = db.prepare('UPDATE gardens SET name=?, system_type=?, plant_types=?, is_active=?, garden_type_id=?, location_id=? WHERE id=?')
    .run(name, system_type, plant_types.join(','), is_active, garden_type_id || null, location_id, req.params.id);
  if (result.changes === 0) return res.status(404).json({ error: 'Not found' });

  logAudit(req.user, 'update', 'garden', req.params.id, `Updated garden "${name}"`, getClientIP(req));
  res.json({ success: true });
});

router.delete('/gardens/:id', requireAuth, (req, res) => {
  if (!V.isUUID(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });

  const garden = db.prepare('SELECT name FROM gardens WHERE id=?').get(req.params.id);
  const result = db.prepare('DELETE FROM gardens WHERE id=?').run(req.params.id);
  if (result.changes === 0) return res.status(404).json({ error: 'Not found' });

  logAudit(req.user, 'delete', 'garden', req.params.id, `Deleted garden "${garden?.name || 'unknown'}"`, getClientIP(req));
  res.json({ success: true });
});

// === Stats API ===
router.get('/gardens/:gardenId/stats', requireAuth, (req, res) => {
  if (!V.isUUID(req.params.gardenId)) return res.status(400).json({ error: 'Invalid ID' });

  const gardenId = req.params.gardenId;
  const activePlants = db.prepare('SELECT COUNT(*) as count FROM plants WHERE garden_id=? AND is_active=1').get(gardenId);
  const activeTasks = db.prepare('SELECT COUNT(*) as count FROM tasks WHERE garden_id=? AND is_completed=0').get(gardenId);
  const latestLog = db.prepare('SELECT * FROM log_entries WHERE garden_id=? ORDER BY timestamp DESC LIMIT 1').get(gardenId);
  const totalLogs = db.prepare('SELECT COUNT(*) as count FROM log_entries WHERE garden_id=?').get(gardenId);

  if (latestLog && latestLog.metric_data) {
    try { latestLog.metric_data = JSON.parse(latestLog.metric_data); } catch { latestLog.metric_data = null; }
  }

  res.json({
    active_plants: activePlants.count,
    active_tasks: activeTasks.count,
    total_logs: totalLogs.count,
    latest_log: latestLog || null
  });
});

// === Dashboard Stats API ===
router.get('/dashboard/stats', requireAuth, (req, res) => {
  const totalPlants = db.prepare('SELECT COUNT(*) as count FROM plants WHERE is_active=1').get();
  const totalTasks = db.prepare('SELECT COUNT(*) as count FROM tasks WHERE is_completed=0').get();
  const totalLogs = db.prepare('SELECT COUNT(*) as count FROM log_entries').get();
  const totalGardens = db.prepare('SELECT COUNT(*) as count FROM gardens WHERE is_active=1').get();

  const upcomingTasks = db.prepare(`
    SELECT t.*, g.name as garden_name FROM tasks t
    LEFT JOIN gardens g ON t.garden_id = g.id
    WHERE t.is_completed = 0 AND t.due_date <= date('now', '+7 days')
    ORDER BY t.due_date ASC LIMIT 10
  `).all().map(t => ({ ...t, is_completed: false, is_recurring: !!t.is_recurring }));

  const recentActivityQuery = req.user.is_admin
    ? 'SELECT id, user_id, username, action, entity_type, entity_id, details, created_at FROM audit_log ORDER BY created_at DESC LIMIT 10'
    : `SELECT id, user_id, username, action, entity_type, entity_id, details, created_at FROM audit_log WHERE entity_type IN ('garden', 'log_entry', 'task', 'plant', 'seed', 'location', 'planting_crop') ORDER BY created_at DESC LIMIT 10`;
  const recentActivity = db.prepare(recentActivityQuery).all();

  const environmentAlerts = [];
  const activeGardens = db.prepare('SELECT g.id, g.name, g.garden_type_id FROM gardens g WHERE g.is_active=1').all();
  const allMetricDefs = db.prepare('SELECT * FROM metric_definitions ORDER BY sort_order ASC').all();

  for (const garden of activeGardens) {
    const latestLog = db.prepare('SELECT * FROM log_entries WHERE garden_id=? ORDER BY timestamp DESC LIMIT 1').get(garden.id);
    if (!latestLog || !latestLog.metric_data) continue;
    let metricData;
    try { metricData = JSON.parse(latestLog.metric_data); } catch { continue; }

    let metrics = allMetricDefs;
    if (garden.garden_type_id) {
      const typeMetrics = db.prepare(`
        SELECT md.* FROM garden_type_metrics gtm
        JOIN metric_definitions md ON gtm.metric_id = md.id
        WHERE gtm.garden_type_id = ? ORDER BY md.sort_order ASC
      `).all(garden.garden_type_id);
      if (typeMetrics.length) metrics = typeMetrics;
    }

    for (const m of metrics) {
      const val = metricData[m.id];
      if (val == null || m.ideal_min == null || m.ideal_max == null) continue;
      if (val >= m.ideal_min && val <= m.ideal_max) continue;
      const severity = (val >= m.ideal_min * 0.8 && val <= m.ideal_max * 1.2) ? 'warn' : 'bad';
      environmentAlerts.push({
        garden_id: garden.id, garden_name: garden.name,
        metric_id: m.id, metric_name: m.name, value: val, unit: m.unit_metric || '',
        ideal_min: m.ideal_min, ideal_max: m.ideal_max,
        severity, timestamp: latestLog.timestamp
      });
    }
  }

  const plantsNeedingAttention = [];
  const stuckThresholds = { seed: 14, germination: 10, seedling: 21 };

  const plantsWithGardens = db.prepare(`
    SELECT p.*, g.name as garden_name, g.id as gid,
      (SELECT MAX(le.timestamp) FROM log_entries le WHERE le.garden_id = g.id) as last_log_time
    FROM plants p
    JOIN gardens g ON p.garden_id = g.id
    WHERE p.is_active = 1 AND g.is_active = 1
  `).all();

  const seen = new Set();
  for (const p of plantsWithGardens) {
    if (p.last_log_time) {
      const daysSince = Math.floor((Date.now() - new Date(p.last_log_time).getTime()) / 86400000);
      if (daysSince >= 3 && !seen.has(p.id)) {
        seen.add(p.id);
        plantsNeedingAttention.push({
          plant_id: p.id, plant_name: p.name, species: p.species,
          garden_id: p.gid, garden_name: p.garden_name,
          current_stage: p.current_stage, reason_type: 'stale_log',
          reason: `No log entries for ${daysSince} days`
        });
      }
    }
    const threshold = stuckThresholds[p.current_stage];
    if (threshold) {
      const stageStart = p.seeded_date || p.created_at;
      const daysInStage = Math.floor((Date.now() - new Date(stageStart).getTime()) / 86400000);
      if (daysInStage >= threshold && !seen.has(p.id)) {
        seen.add(p.id);
        plantsNeedingAttention.push({
          plant_id: p.id, plant_name: p.name, species: p.species,
          garden_id: p.gid, garden_name: p.garden_name,
          current_stage: p.current_stage, reason_type: 'stuck_stage',
          reason: `In ${p.current_stage} stage for ${daysInStage} days`
        });
      }
    }
  }

  res.json({
    total_plants: totalPlants.count,
    total_active_tasks: totalTasks.count,
    total_logs: totalLogs.count,
    total_gardens: totalGardens.count,
    upcoming_tasks: upcomingTasks,
    recent_activity: recentActivity,
    environment_alerts: environmentAlerts,
    plants_needing_attention: plantsNeedingAttention.slice(0, 10),
  });
});

// === Audit Log API ===
router.get('/audit', requireAuth, requireAdmin, (req, res) => {
  const limit = V.int(req.query.limit, 1, 500) || 100;
  const offset = V.int(req.query.offset, 0, 100000) || 0;
  res.json(getAuditLogs(limit, offset));
});

module.exports = router;
