'use strict';

const express = require('express');
const { randomUUID: uuidv4 } = require('crypto');
const db = require('../database');
const V = require('../validate');
const { requireAuth } = require('../auth');
const { logAudit } = require('../audit');
const { getClientIP, recordExists, csvCell } = require('../middleware/helpers');
const { fireWebhook } = require('../webhooks');

const router = express.Router();

router.get('/gardens/:gardenId/plants', requireAuth, (req, res) => {
  if (!V.isUUID(req.params.gardenId)) return res.status(400).json({ error: 'Invalid ID' });

  const plants = db.prepare('SELECT * FROM plants WHERE garden_id=? ORDER BY created_at DESC')
    .all(req.params.gardenId);
  res.json(plants.map(p => ({ ...p, is_active: !!p.is_active })));
});

router.post('/gardens/:gardenId/plants', requireAuth, (req, res) => {
  if (!V.isUUID(req.params.gardenId)) return res.status(400).json({ error: 'Invalid ID' });
  if (!recordExists('gardens', req.params.gardenId)) return res.status(404).json({ error: 'Garden not found' });

  const name = V.reqStr(req.body.name, 100);
  const plant_type = V.enumVal(req.body.plant_type, V.PLANT_TYPES);
  const species = V.reqStr(req.body.species, 100);
  const seeded_date = V.dateOnly(req.body.seeded_date);
  const current_stage = V.enumVal(req.body.current_stage, V.ALL_STAGES) || (plant_type === 'houseplant' ? 'acquired' : 'seed');
  const notes = V.str(req.body.notes, 2000);
  const initial_ph = V.num(req.body.initial_ph, 0, 14);
  const initial_ppm = V.int(req.body.initial_ppm, 0, 100000);
  const seed_id = req.body.seed_id && V.isUUID(req.body.seed_id) ? req.body.seed_id : null;

  if (!name || !plant_type || !species) {
    return res.status(400).json({ error: 'Name, plant type, and species are required' });
  }
  if (req.body.seed_id != null && req.body.seed_id !== '') {
    if (!seed_id || !recordExists('seeds', seed_id)) {
      return res.status(400).json({ error: 'Invalid seed_id' });
    }
  }

  const id = uuidv4();
  const created_at = new Date().toISOString();
  db.prepare('INSERT INTO plants (id, garden_id, name, plant_type, species, seeded_date, current_stage, notes, created_at, initial_ph, initial_ppm, seed_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, req.params.gardenId, name, plant_type, species, seeded_date, current_stage, notes, created_at, initial_ph, initial_ppm, seed_id);

  logAudit(req.user, 'create', 'plant', id, `Added plant "${name}" (${species})`, getClientIP(req));
  res.status(201).json({ id, garden_id: req.params.gardenId, name, plant_type, species, seeded_date, current_stage, notes, created_at, is_active: true, initial_ph, initial_ppm, seed_id });
});

router.put('/plants/:id', requireAuth, (req, res) => {
  if (!V.isUUID(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });

  const name = V.reqStr(req.body.name, 100);
  const plant_type = V.enumVal(req.body.plant_type, V.PLANT_TYPES);
  const species = V.reqStr(req.body.species, 100);
  const seeded_date = V.dateOnly(req.body.seeded_date);
  const transplanted_date = V.dateOnly(req.body.transplanted_date);
  const current_stage = V.enumVal(req.body.current_stage, V.ALL_STAGES) || (plant_type === 'houseplant' ? 'acquired' : 'seed');
  const notes = V.str(req.body.notes, 2000);
  const harvest_date = V.dateOnly(req.body.harvest_date);
  const yield_amount = V.num(req.body.yield_amount, 0, 1000000);
  const is_active = req.body.is_active ? 1 : 0;
  const initial_ph = V.num(req.body.initial_ph, 0, 14);
  const initial_ppm = V.int(req.body.initial_ppm, 0, 100000);
  const seed_id = req.body.seed_id && V.isUUID(req.body.seed_id) ? req.body.seed_id : null;

  if (!name || !plant_type || !species) {
    return res.status(400).json({ error: 'Invalid input' });
  }
  if (req.body.seed_id != null && req.body.seed_id !== '') {
    if (!seed_id || !recordExists('seeds', seed_id)) {
      return res.status(400).json({ error: 'Invalid seed_id' });
    }
  }

  const prev = db.prepare('SELECT current_stage, garden_id FROM plants WHERE id=?').get(req.params.id);

  const result = db.prepare(`UPDATE plants SET name=?, plant_type=?, species=?, seeded_date=?, transplanted_date=?, current_stage=?, notes=?, harvest_date=?, yield_amount=?, is_active=?, initial_ph=?, initial_ppm=?, seed_id=? WHERE id=?`)
    .run(name, plant_type, species, seeded_date, transplanted_date, current_stage, notes, harvest_date, yield_amount, is_active, initial_ph, initial_ppm, seed_id, req.params.id);
  if (result.changes === 0) return res.status(404).json({ error: 'Not found' });

  // Fire-and-forget harvest webhook when a plant enters the harvest stage (#21).
  // Delivery failures are logged in webhook_logs and must not block the response.
  if (current_stage === 'harvest' && prev && prev.current_stage !== 'harvest') {
    fireWebhook('harvest', {
      plant_id: req.params.id,
      garden_id: prev.garden_id,
      name,
      species,
      harvest_date: harvest_date || null,
      timestamp: new Date().toISOString(),
    }).catch(() => { /* logged in webhook_logs */ });
  }

  logAudit(req.user, 'update', 'plant', req.params.id, `Updated plant "${name}"`, getClientIP(req));
  res.json({ success: true });
});

router.delete('/plants/:id', requireAuth, (req, res) => {
  if (!V.isUUID(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });

  const plant = db.prepare('SELECT name FROM plants WHERE id=?').get(req.params.id);
  const result = db.prepare('DELETE FROM plants WHERE id=?').run(req.params.id);
  if (result.changes === 0) return res.status(404).json({ error: 'Not found' });

  logAudit(req.user, 'delete', 'plant', req.params.id, `Deleted plant "${plant?.name || 'unknown'}"`, getClientIP(req));
  res.json({ success: true });
});

router.post('/plants/:id/fail', requireAuth, (req, res) => {
  if (!V.isUUID(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });

  const plant = db.prepare('SELECT * FROM plants WHERE id=?').get(req.params.id);
  if (!plant) return res.status(404).json({ error: 'Plant not found' });

  const failure_stage = V.enumVal(req.body.failure_stage, V.FAILURE_STAGES);
  if (!failure_stage) return res.status(400).json({ error: 'Valid failure stage is required' });
  const failure_reason = V.str(req.body.failure_reason, 500);

  const id = uuidv4();
  const now = new Date().toISOString();

  db.prepare('INSERT INTO plant_failures (id, plant_id, seed_id, failure_stage, failure_reason, failed_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, req.params.id, plant.seed_id || null, failure_stage, failure_reason, now);

  db.prepare('UPDATE plants SET is_active=0 WHERE id=?').run(req.params.id);

  logAudit(req.user, 'update', 'plant', req.params.id, `Marked plant "${plant.name}" as failed (${failure_stage})`, getClientIP(req));
  res.status(201).json({ id, plant_id: req.params.id, seed_id: plant.seed_id, failure_stage, failure_reason, failed_at: now });
});

router.get('/export/plants/:gardenId', requireAuth, (req, res) => {
  if (!V.isUUID(req.params.gardenId)) return res.status(400).json({ error: 'Invalid ID' });

  const plants = db.prepare('SELECT * FROM plants WHERE garden_id=? ORDER BY created_at DESC').all(req.params.gardenId);
  const garden = db.prepare('SELECT name FROM gardens WHERE id=?').get(req.params.gardenId);

  const headers = ['Name', 'Type', 'Species', 'Stage', 'Seeded', 'Transplanted', 'Harvest Date', 'Yield', 'Active', 'Notes'];
  const rows = plants.map(p => [
    csvCell(p.name || ''),
    p.plant_type,
    csvCell(p.species || ''),
    p.current_stage,
    p.seeded_date || '',
    p.transplanted_date || '',
    p.harvest_date || '',
    p.yield_amount ?? '',
    p.is_active ? 'Yes' : 'No',
    csvCell(p.notes || '')
  ]);

  const csv = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="${(garden?.name || 'plants').replace(/[^a-zA-Z0-9]/g, '_')}_plants.csv"`);
  res.send(csv);
});

module.exports = router;
