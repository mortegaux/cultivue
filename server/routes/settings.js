'use strict';

const express = require('express');
const db = require('../database');
const V = require('../validate');
const { requireAuth, requireAdmin } = require('../auth');
const { logAudit } = require('../audit');
const { setSetting, getAllSettings, isSetupCompleted } = require('../settings');
const { getClientIP } = require('../middleware/helpers');

const router = express.Router();

const ALLOWED_SETTINGS = new Set([
  'app_name', 'default_units', 'timezone', 'usda_zone', 'perenual_api_key',
  'theme', 'accent_color', 'custom_accent', 'sensor_retention_days'
]);

router.get('/settings', requireAuth, (req, res) => {
  const settings = getAllSettings();
  const { perenual_api_key, ...safeSettings } = settings;
  res.json({
    ...safeSettings,
    perenual_api_key_configured: Boolean(perenual_api_key),
  });
});

router.put('/settings/:key', requireAuth, requireAdmin, (req, res) => {
  const key = V.reqStr(req.params.key, 100);
  if (!key) return res.status(400).json({ error: 'Invalid key' });

  const protectedKeys = ['setup_completed'];
  if (protectedKeys.includes(key)) return res.status(403).json({ error: 'Cannot modify this setting' });
  if (!ALLOWED_SETTINGS.has(key)) return res.status(400).json({ error: 'Unknown setting key' });

  const type = req.body.type || 'string';
  setSetting(key, req.body.value, type);
  logAudit(req.user, 'update', 'setting', key, `Updated setting "${key}"`, getClientIP(req));
  res.json({ success: true });
});

router.get('/garden-types', (req, res, next) => {
  if (isSetupCompleted()) return requireAuth(req, res, next);
  next();
}, (req, res) => {
  const types = db.prepare('SELECT * FROM garden_types ORDER BY sort_order ASC').all();
  res.json(types.map(t => ({ ...t, is_enabled: !!t.is_enabled })));
});

router.put('/garden-types/category/:category', requireAuth, requireAdmin, (req, res) => {
  const { is_enabled } = req.body;
  if (typeof is_enabled !== 'boolean') return res.status(400).json({ error: 'is_enabled must be a boolean' });
  const category = req.params.category.toLowerCase();
  const existing = db.prepare('SELECT COUNT(*) as count FROM garden_types WHERE category = ?').get(category);
  if (!existing || existing.count === 0) return res.status(404).json({ error: 'Category not found' });
  const result = db.prepare('UPDATE garden_types SET is_enabled = ? WHERE category = ?').run(is_enabled ? 1 : 0, category);
  logAudit(req.user, 'update', 'garden_type', category, `${is_enabled ? 'Enabled' : 'Disabled'} all garden types in category "${category}"`, getClientIP(req));
  res.json({ success: true, count: result.changes });
});

router.put('/garden-types/:id', requireAuth, requireAdmin, (req, res) => {
  const { is_enabled } = req.body;
  if (typeof is_enabled !== 'boolean') return res.status(400).json({ error: 'is_enabled must be a boolean' });
  const target = db.prepare('SELECT * FROM garden_types WHERE id = ?').get(req.params.id);
  if (!target) return res.status(404).json({ error: 'Garden type not found' });
  db.prepare('UPDATE garden_types SET is_enabled = ? WHERE id = ?').run(is_enabled ? 1 : 0, req.params.id);
  logAudit(req.user, 'update', 'garden_type', req.params.id, `${is_enabled ? 'Enabled' : 'Disabled'} garden type "${target.display_name}"`, getClientIP(req));
  res.json({ success: true });
});

router.get('/garden-types/:id/metrics', requireAuth, (req, res) => {
  const metrics = db.prepare(`
    SELECT md.*, gtm.is_required FROM garden_type_metrics gtm
    JOIN metric_definitions md ON gtm.metric_id = md.id
    WHERE gtm.garden_type_id = ?
    ORDER BY md.sort_order ASC
  `).all(req.params.id);
  res.json(metrics.map(m => ({ ...m, is_required: !!m.is_required })));
});

router.get('/metrics', requireAuth, (req, res) => {
  const metrics = db.prepare('SELECT * FROM metric_definitions ORDER BY sort_order ASC').all();
  res.json(metrics);
});

module.exports = router;
