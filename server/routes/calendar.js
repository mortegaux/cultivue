'use strict';

const express = require('express');
const { randomUUID: uuidv4 } = require('crypto');
const db = require('../database');
const V = require('../validate');
const { requireAuth } = require('../auth');
const { logAudit } = require('../audit');
const { getAllSettings, getSetting } = require('../settings');
const { getClientIP } = require('../middleware/helpers');

const router = express.Router();

const perenualCache = new Map();
function getCached(key) {
  const entry = perenualCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > 15 * 60 * 1000) { perenualCache.delete(key); return null; }
  return entry.data;
}
function setCache(key, data) {
  if (perenualCache.size >= 100) {
    const oldest = perenualCache.keys().next().value;
    perenualCache.delete(oldest);
  }
  perenualCache.set(key, { data, ts: Date.now() });
}

router.get('/planting-calendar', requireAuth, (req, res) => {
  const settings = getAllSettings();
  let zone;
  if (req.query.zone != null && req.query.zone !== '') {
    zone = Number(req.query.zone);
    if (!Number.isInteger(zone) || zone < 1 || zone > 13) {
      return res.status(400).json({ error: 'Invalid zone (must be an integer 1-13)' });
    }
  } else {
    zone = parseInt(settings.usda_zone, 10) || 7;
  }
  const zoneGroup = zone <= 4 ? 'cold' : zone <= 7 ? 'temperate' : 'warm';

  try {
    const rows = db.prepare('SELECT * FROM planting_index WHERE zone_group = ? ORDER BY category, name').all(zoneGroup);
    res.json({ zone, zone_group: zoneGroup, crops: rows });
  } catch {
    res.json({ zone, zone_group: zoneGroup, crops: [] });
  }
});

router.get('/planting-calendar/month/:month', requireAuth, (req, res) => {
  const month = V.int(req.params.month, 1, 12);
  if (!month) return res.status(400).json({ error: 'Invalid month (1-12)' });

  const settings = getAllSettings();
  const zone = parseInt(settings.usda_zone, 10) || 7;
  const zoneGroup = zone <= 4 ? 'cold' : zone <= 7 ? 'temperate' : 'warm';

  try {
    const rows = db.prepare(`
      SELECT * FROM planting_index WHERE zone_group = ? AND (
        (sow_indoor_start IS NOT NULL AND ? BETWEEN sow_indoor_start AND sow_indoor_end) OR
        (sow_outdoor_start IS NOT NULL AND ? BETWEEN sow_outdoor_start AND sow_outdoor_end) OR
        (transplant_start IS NOT NULL AND ? BETWEEN transplant_start AND transplant_end) OR
        (harvest_start IS NOT NULL AND ? BETWEEN harvest_start AND harvest_end)
      ) ORDER BY category, name
    `).all(zoneGroup, month, month, month, month);
    res.json({ zone, zone_group: zoneGroup, month, crops: rows });
  } catch {
    res.json({ zone, zone_group: zoneGroup, month, crops: [] });
  }
});

router.get('/planting-calendar/search', requireAuth, (req, res) => {
  const q = V.str(req.query.q, 100);
  if (!q || q.length < 2) return res.status(400).json({ error: 'Query must be at least 2 characters' });

  const rows = db.prepare('SELECT * FROM planting_index WHERE name LIKE ? ORDER BY name, zone_group').all(`%${q}%`);
  const grouped = {};
  for (const row of rows) {
    if (!grouped[row.name]) grouped[row.name] = { name: row.name, category: row.category, zones: {} };
    grouped[row.name].zones[row.zone_group] = row;
  }
  res.json({ results: Object.values(grouped) });
});

router.get('/planting-calendar/lookup', requireAuth, async (req, res) => {
  const q = V.str(req.query.q, 100);
  if (!q || q.length < 2) return res.status(400).json({ error: 'Query must be at least 2 characters' });

  const apiKey = getSetting('perenual_api_key');
  if (!apiKey) return res.status(400).json({ error: 'Perenual API key not configured. Add it in Settings → Integrations.' });

  const cacheKey = `search:${q.toLowerCase()}`;
  const cached = getCached(cacheKey);
  if (cached) return res.json(cached);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const url = `https://perenual.com/api/v2/species-list?key=${encodeURIComponent(apiKey)}&q=${encodeURIComponent(q)}`;
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      return res.status(502).json({ error: `Perenual API error: ${response.status}` });
    }

    const body = await response.json();
    const results = (body.data || []).slice(0, 10).map(item => ({
      id: item.id,
      common_name: item.common_name,
      scientific_name: Array.isArray(item.scientific_name) ? item.scientific_name[0] : item.scientific_name,
      cycle: item.cycle,
      watering: item.watering,
      sunlight: Array.isArray(item.sunlight) ? item.sunlight.join(', ') : item.sunlight,
      hardiness_min: item.hardiness ? item.hardiness.min : null,
      hardiness_max: item.hardiness ? item.hardiness.max : null,
    }));

    const result = { results };
    setCache(cacheKey, result);
    res.json(result);
  } catch (err) {
    if (err.name === 'AbortError') return res.status(504).json({ error: 'Perenual API timeout' });
    console.error('Perenual search error:', err);
    res.status(502).json({ error: 'Failed to reach Perenual API' });
  } finally {
    clearTimeout(timeout);
  }
});

router.get('/planting-calendar/lookup/:id', requireAuth, async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id || id < 1) return res.status(400).json({ error: 'Invalid ID' });

  const apiKey = getSetting('perenual_api_key');
  if (!apiKey) return res.status(400).json({ error: 'Perenual API key not configured' });

  const cacheKey = `detail:${id}`;
  const cached = getCached(cacheKey);
  if (cached) return res.json(cached);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const url = `https://perenual.com/api/v2/species/details/${id}?key=${encodeURIComponent(apiKey)}`;
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return res.status(502).json({ error: `Perenual API error: ${response.status}` });

    const item = await response.json();
    const result = {
      common_name: item.common_name,
      scientific_name: Array.isArray(item.scientific_name) ? item.scientific_name[0] : item.scientific_name,
      cycle: item.cycle,
      growth_rate: item.growth_rate,
      care_level: item.care_level,
      harvest_season: item.harvest_season,
      flowering_season: item.flowering_season,
      fruiting_season: item.fruiting_season,
      propagation: Array.isArray(item.propagation) ? item.propagation.join(', ') : item.propagation,
      description: item.description,
      hardiness_min: item.hardiness ? item.hardiness.min : null,
      hardiness_max: item.hardiness ? item.hardiness.max : null,
      watering: item.watering,
      sunlight: Array.isArray(item.sunlight) ? item.sunlight.join(', ') : item.sunlight,
    };
    setCache(cacheKey, result);
    res.json(result);
  } catch (err) {
    if (err.name === 'AbortError') return res.status(504).json({ error: 'Perenual API timeout' });
    console.error('Perenual detail error:', err);
    res.status(502).json({ error: 'Failed to reach Perenual API' });
  } finally {
    clearTimeout(timeout);
  }
});

router.post('/planting-calendar', requireAuth, (req, res) => {
  const CATEGORIES = ['vegetable', 'herb', 'fruit', 'flower'];
  const ZONE_GROUPS = ['cold', 'temperate', 'warm'];
  const allZones = Array.isArray(req.body.all_zones) ? req.body.all_zones : [req.body];
  if (allZones.length > 10) return res.status(400).json({ error: 'Too many zone entries' });

  const inserted = [];
  const txn = db.transaction(() => {
    for (const z of allZones) {
      const name = V.reqStr(z.name, 100);
      if (!name) throw new Error('Crop name is required');
      const category = V.enumVal(z.category, CATEGORIES);
      if (!category) throw new Error('Valid category is required');
      const zone_group = V.enumVal(z.zone_group, ZONE_GROUPS);
      if (!zone_group) throw new Error('Valid zone group is required');

      // One row per (name, zone_group) — enforced by idx_planting_index_name_zone (#26)
      const dup = db.prepare('SELECT id FROM planting_index WHERE name = ? AND zone_group = ?').get(name, zone_group);
      if (dup) throw Object.assign(new Error(`Crop "${name}" already exists for zone group "${zone_group}"`), { conflict: true });

      const id = uuidv4();
      const sow_indoor_start = V.int(z.sow_indoor_start, 1, 12) || null;
      const sow_indoor_end = V.int(z.sow_indoor_end, 1, 12) || null;
      const sow_outdoor_start = V.int(z.sow_outdoor_start, 1, 12) || null;
      const sow_outdoor_end = V.int(z.sow_outdoor_end, 1, 12) || null;
      const transplant_start = V.int(z.transplant_start, 1, 12) || null;
      const transplant_end = V.int(z.transplant_end, 1, 12) || null;
      const harvest_start = V.int(z.harvest_start, 1, 12) || null;
      const harvest_end = V.int(z.harvest_end, 1, 12) || null;
      const days_to_maturity_min = V.int(z.days_to_maturity_min, 0, 9999) ?? null;
      const days_to_maturity_max = V.int(z.days_to_maturity_max, 0, 9999) ?? null;
      const notes = V.str(z.notes, 2000) || null;

      db.prepare(`INSERT INTO planting_index (id, name, category, zone_group, sow_indoor_start, sow_indoor_end, sow_outdoor_start, sow_outdoor_end, transplant_start, transplant_end, harvest_start, harvest_end, days_to_maturity_min, days_to_maturity_max, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, name, category, zone_group, sow_indoor_start, sow_indoor_end, sow_outdoor_start, sow_outdoor_end, transplant_start, transplant_end, harvest_start, harvest_end, days_to_maturity_min, days_to_maturity_max, notes);

      inserted.push({ id, name, category, zone_group });
    }
  });

  try {
    txn();
    logAudit(req.user, 'create', 'planting_crop', inserted[0]?.id, `Created crop "${inserted[0]?.name}" (${inserted.length} zone(s))`, getClientIP(req));
    res.status(201).json({ success: true, crops: inserted });
  } catch (err) {
    // UNIQUE constraint violations (including races between the pre-check and
    // the insert) map to 409 with a clean message.
    if (err.conflict || /UNIQUE constraint failed/.test(err.message)) {
      return res.status(409).json({ error: 'A crop with that name already exists for one of the given zone groups' });
    }
    res.status(400).json({ error: err.message });
  }
});

router.get('/planting-calendar/crop/:name', requireAuth, (req, res) => {
  const name = req.params.name;
  const rows = db.prepare('SELECT * FROM planting_index WHERE name = ? ORDER BY zone_group').all(name);
  if (!rows.length) return res.status(404).json({ error: 'Crop not found' });

  const zones = {};
  for (const row of rows) zones[row.zone_group] = row;
  res.json({ name: rows[0].name, category: rows[0].category, zones });
});

router.put('/planting-calendar/:id', requireAuth, (req, res) => {
  const CATEGORIES = ['vegetable', 'herb', 'fruit', 'flower'];
  const existing = db.prepare('SELECT * FROM planting_index WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Crop not found' });

  const name = V.reqStr(req.body.name, 100);
  if (!name) return res.status(400).json({ error: 'Crop name is required' });
  const category = V.enumVal(req.body.category, CATEGORIES);
  if (!category) return res.status(400).json({ error: 'Valid category is required' });

  // Renaming onto an existing crop in the same zone group would violate
  // idx_planting_index_name_zone (#26).
  const dup = db.prepare('SELECT id FROM planting_index WHERE name = ? AND zone_group = ? AND id != ?').get(name, existing.zone_group, req.params.id);
  if (dup) return res.status(409).json({ error: `Crop "${name}" already exists for zone group "${existing.zone_group}"` });

  const sow_indoor_start = V.int(req.body.sow_indoor_start, 1, 12) || null;
  const sow_indoor_end = V.int(req.body.sow_indoor_end, 1, 12) || null;
  const sow_outdoor_start = V.int(req.body.sow_outdoor_start, 1, 12) || null;
  const sow_outdoor_end = V.int(req.body.sow_outdoor_end, 1, 12) || null;
  const transplant_start = V.int(req.body.transplant_start, 1, 12) || null;
  const transplant_end = V.int(req.body.transplant_end, 1, 12) || null;
  const harvest_start = V.int(req.body.harvest_start, 1, 12) || null;
  const harvest_end = V.int(req.body.harvest_end, 1, 12) || null;
  const days_to_maturity_min = V.int(req.body.days_to_maturity_min, 0, 9999) ?? null;
  const days_to_maturity_max = V.int(req.body.days_to_maturity_max, 0, 9999) ?? null;
  const notes = V.str(req.body.notes, 2000) || null;

  db.prepare(`UPDATE planting_index SET name=?, category=?, sow_indoor_start=?, sow_indoor_end=?, sow_outdoor_start=?, sow_outdoor_end=?, transplant_start=?, transplant_end=?, harvest_start=?, harvest_end=?, days_to_maturity_min=?, days_to_maturity_max=?, notes=? WHERE id=?`)
    .run(name, category, sow_indoor_start, sow_indoor_end, sow_outdoor_start, sow_outdoor_end, transplant_start, transplant_end, harvest_start, harvest_end, days_to_maturity_min, days_to_maturity_max, notes, req.params.id);

  logAudit(req.user, 'update', 'planting_crop', req.params.id, `Updated crop "${name}"`, getClientIP(req));
  res.json({ success: true });
});

router.delete('/planting-calendar/:id', requireAuth, (req, res) => {
  const existing = db.prepare('SELECT * FROM planting_index WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Crop not found' });

  if (req.query.all === 'true') {
    db.prepare('DELETE FROM planting_index WHERE name = ?').run(existing.name);
    logAudit(req.user, 'delete', 'planting_crop', req.params.id, `Deleted all zones for crop "${existing.name}"`, getClientIP(req));
  } else {
    db.prepare('DELETE FROM planting_index WHERE id = ?').run(req.params.id);
    logAudit(req.user, 'delete', 'planting_crop', req.params.id, `Deleted crop "${existing.name}" (${existing.zone_group})`, getClientIP(req));
  }
  res.json({ success: true });
});

module.exports = router;
