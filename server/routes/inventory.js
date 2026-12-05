'use strict';

const express = require('express');
const { randomUUID: uuidv4 } = require('crypto');
const db = require('../database');
const V = require('../validate');
const { requireAuth } = require('../auth');
const { logAudit } = require('../audit');
const { getClientIP } = require('../middleware/helpers');

const router = express.Router();

// === Locations API ===
router.get('/locations', requireAuth, (req, res) => {
  const locations = db.prepare(`
    SELECT l.*, COUNT(g.id) as garden_count
    FROM locations l
    LEFT JOIN gardens g ON g.location_id = l.id
    GROUP BY l.id
    ORDER BY l.sort_order ASC, l.name ASC
  `).all();
  res.json(locations);
});

router.post('/locations', requireAuth, (req, res) => {
  const name = V.reqStr(req.body.name, 100);
  const description = V.str(req.body.description, 500);
  const sort_order = V.int(req.body.sort_order, 0, 10000) || 0;

  if (!name) return res.status(400).json({ error: 'Location name is required' });

  const id = uuidv4();
  const now = new Date().toISOString();
  db.prepare('INSERT INTO locations (id, name, description, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, name, description, sort_order, now, now);

  logAudit(req.user, 'create', 'location', id, `Created location "${name}"`, getClientIP(req));
  res.status(201).json({ id, name, description, sort_order, created_at: now, updated_at: now, garden_count: 0 });
});

router.put('/locations/:id', requireAuth, (req, res) => {
  if (!V.isUUID(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });

  const name = V.reqStr(req.body.name, 100);
  const description = V.str(req.body.description, 500);
  const sort_order = V.int(req.body.sort_order, 0, 10000) || 0;

  if (!name) return res.status(400).json({ error: 'Invalid input' });

  const now = new Date().toISOString();
  const result = db.prepare('UPDATE locations SET name=?, description=?, sort_order=?, updated_at=? WHERE id=?')
    .run(name, description, sort_order, now, req.params.id);
  if (result.changes === 0) return res.status(404).json({ error: 'Not found' });

  logAudit(req.user, 'update', 'location', req.params.id, `Updated location "${name}"`, getClientIP(req));
  res.json({ success: true });
});

router.delete('/locations/:id', requireAuth, (req, res) => {
  if (!V.isUUID(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });

  const location = db.prepare('SELECT name FROM locations WHERE id=?').get(req.params.id);
  const result = db.prepare('DELETE FROM locations WHERE id=?').run(req.params.id);
  if (result.changes === 0) return res.status(404).json({ error: 'Not found' });

  logAudit(req.user, 'delete', 'location', req.params.id, `Deleted location "${location?.name || 'unknown'}"`, getClientIP(req));
  res.json({ success: true });
});

router.get('/locations/:id/gardens', requireAuth, (req, res) => {
  if (!V.isUUID(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });

  const gardens = db.prepare('SELECT * FROM gardens WHERE location_id=? ORDER BY start_date DESC').all(req.params.id);
  res.json(gardens.map(g => ({ ...g, is_active: !!g.is_active, plant_types: g.plant_types ? g.plant_types.split(',') : [] })));
});

// === Seeds API ===
router.get('/seeds', requireAuth, (req, res) => {
  const seeds = db.prepare(`
    SELECT s.*,
      COUNT(DISTINCT p.id) as plant_count,
      COUNT(DISTINCT pf.id) as failure_count
    FROM seeds s
    LEFT JOIN plants p ON p.seed_id = s.id
    LEFT JOIN plant_failures pf ON pf.seed_id = s.id
    GROUP BY s.id
    ORDER BY s.created_at DESC
  `).all();
  res.json(seeds);
});

router.get('/seeds/:id', requireAuth, (req, res) => {
  if (!V.isUUID(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
  const seed = db.prepare('SELECT * FROM seeds WHERE id=?').get(req.params.id);
  if (!seed) return res.status(404).json({ error: 'Not found' });
  res.json(seed);
});

router.post('/seeds', requireAuth, (req, res) => {
  const name = V.reqStr(req.body.name, 100);
  if (!name) return res.status(400).json({ error: 'Seed name is required' });

  const variety = V.str(req.body.variety, 100);
  const supplier = V.str(req.body.supplier, 100);
  const purchase_date = V.dateOnly(req.body.purchase_date);
  const purchase_price = V.num(req.body.purchase_price, 0, 100000);
  const quantity = V.int(req.body.quantity, 0, 1000000) ?? 1;
  const quantity_unit = V.enumVal(req.body.quantity_unit, V.QUANTITY_UNITS) || 'packets';
  const expected_germination_rate = V.int(req.body.expected_germination_rate, 0, 100);
  const days_to_germination = V.int(req.body.days_to_germination, 0, 365);
  const notes = V.str(req.body.notes, 2000);

  const id = uuidv4();
  const now = new Date().toISOString();
  db.prepare(`INSERT INTO seeds (id, name, variety, supplier, purchase_date, purchase_price, quantity, quantity_unit, expected_germination_rate, days_to_germination, notes, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, name, variety, supplier, purchase_date, purchase_price, quantity, quantity_unit, expected_germination_rate, days_to_germination, notes, now, now);

  logAudit(req.user, 'create', 'seed', id, `Created seed "${name}"`, getClientIP(req));
  res.status(201).json({ id, name, variety, supplier, purchase_date, purchase_price, quantity, quantity_unit, expected_germination_rate, days_to_germination, notes, created_at: now, updated_at: now });
});

router.put('/seeds/:id', requireAuth, (req, res) => {
  if (!V.isUUID(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
  const name = V.reqStr(req.body.name, 100);
  if (!name) return res.status(400).json({ error: 'Invalid input' });

  const variety = V.str(req.body.variety, 100);
  const supplier = V.str(req.body.supplier, 100);
  const purchase_date = V.dateOnly(req.body.purchase_date);
  const purchase_price = V.num(req.body.purchase_price, 0, 100000);
  const quantity = V.int(req.body.quantity, 0, 1000000) ?? 1;
  const quantity_unit = V.enumVal(req.body.quantity_unit, V.QUANTITY_UNITS) || 'packets';
  const expected_germination_rate = V.int(req.body.expected_germination_rate, 0, 100);
  const days_to_germination = V.int(req.body.days_to_germination, 0, 365);
  const notes = V.str(req.body.notes, 2000);
  const now = new Date().toISOString();

  const result = db.prepare(`UPDATE seeds SET name=?, variety=?, supplier=?, purchase_date=?, purchase_price=?, quantity=?, quantity_unit=?, expected_germination_rate=?, days_to_germination=?, notes=?, updated_at=? WHERE id=?`)
    .run(name, variety, supplier, purchase_date, purchase_price, quantity, quantity_unit, expected_germination_rate, days_to_germination, notes, now, req.params.id);
  if (result.changes === 0) return res.status(404).json({ error: 'Not found' });

  logAudit(req.user, 'update', 'seed', req.params.id, `Updated seed "${name}"`, getClientIP(req));
  res.json({ success: true });
});

router.delete('/seeds/:id', requireAuth, (req, res) => {
  if (!V.isUUID(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
  const seed = db.prepare('SELECT name FROM seeds WHERE id=?').get(req.params.id);
  const result = db.prepare('DELETE FROM seeds WHERE id=?').run(req.params.id);
  if (result.changes === 0) return res.status(404).json({ error: 'Not found' });
  logAudit(req.user, 'delete', 'seed', req.params.id, `Deleted seed "${seed?.name || 'unknown'}"`, getClientIP(req));
  res.json({ success: true });
});

router.get('/seeds/:id/metrics', requireAuth, (req, res) => {
  if (!V.isUUID(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });

  const totalPlants = db.prepare('SELECT COUNT(*) as count FROM plants WHERE seed_id=?').get(req.params.id).count;
  const pastGermination = db.prepare(`SELECT COUNT(*) as count FROM plants WHERE seed_id=? AND current_stage NOT IN ('seed', 'germination')`).get(req.params.id).count;
  const failures = db.prepare(`SELECT failure_stage, failure_reason, COUNT(*) as count FROM plant_failures WHERE seed_id=? GROUP BY failure_stage, failure_reason`).all(req.params.id);
  const totalFailures = failures.reduce((sum, f) => sum + f.count, 0);
  const germinationRate = totalPlants > 0 ? Math.round((pastGermination / totalPlants) * 100) : null;

  res.json({ total_plants: totalPlants, past_germination: pastGermination, failures, total_failures: totalFailures, germination_rate: germinationRate });
});

module.exports = router;
