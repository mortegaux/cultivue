'use strict';

const express = require('express');
const crypto = require('crypto');
const V = require('../validate');
const { requireAuth, requireAdmin } = require('../auth');
const { logAudit } = require('../audit');
const {
  VALID_EVENTS,
  listWebhooks, getWebhook, getWebhookRaw, createWebhook, updateWebhook, deleteWebhook,
  getWebhookLogs, isWebhookUrlAllowed, resolveAndValidateWebhookUrl, sendPinnedJsonRequest,
} = require('../webhooks');
const { getClientIP } = require('../middleware/helpers');

const router = express.Router();

router.get('/webhooks', requireAuth, requireAdmin, (req, res) => {
  res.json(listWebhooks());
});

router.post('/webhooks', requireAuth, requireAdmin, async (req, res) => {
  const name = V.reqStr(req.body.name, 100);
  const url = V.reqStr(req.body.url, 2000);
  if (!name || !url) return res.status(400).json({ error: 'Name and URL are required' });

  if (!(await isWebhookUrlAllowed(url))) return res.status(400).json({ error: 'URL must be a public http(s) address' });

  const secret = V.str(req.body.secret, 200);
  const rawEvents = Array.isArray(req.body.events) ? req.body.events : [];
  const events = rawEvents.filter(e => VALID_EVENTS.includes(e));
  if (events.length === 0 || events.length !== rawEvents.length) {
    return res.status(400).json({ error: 'At least one valid webhook event is required' });
  }
  const retryCount = V.int(req.body.retry_count, 0, 10) ?? 3;

  const webhook = createWebhook(name, url, secret, events, retryCount);
  logAudit(req.user, 'create', 'webhook', webhook.id, `Created webhook "${name}"`, getClientIP(req));
  res.status(201).json(webhook);
});

router.put('/webhooks/:id', requireAuth, requireAdmin, async (req, res) => {
  if (!V.isUUID(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
  const name = V.reqStr(req.body.name, 100);
  const url = V.reqStr(req.body.url, 2000);
  if (!name || !url) return res.status(400).json({ error: 'Invalid input' });

  if (!(await isWebhookUrlAllowed(url))) return res.status(400).json({ error: 'URL must be a public http(s) address' });

  const secret = V.str(req.body.secret, 200);
  const rawEvents = Array.isArray(req.body.events) ? req.body.events : [];
  const events = rawEvents.filter(e => VALID_EVENTS.includes(e));
  if (events.length === 0 || events.length !== rawEvents.length) {
    return res.status(400).json({ error: 'At least one valid webhook event is required' });
  }
  const isActive = req.body.is_active !== false;
  const retryCount = V.int(req.body.retry_count, 0, 10) ?? 3;

  updateWebhook(req.params.id, name, url, secret, events, isActive, retryCount);
  logAudit(req.user, 'update', 'webhook', req.params.id, `Updated webhook "${name}"`, getClientIP(req));
  res.json({ success: true });
});

router.delete('/webhooks/:id', requireAuth, requireAdmin, (req, res) => {
  if (!V.isUUID(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
  const wh = getWebhook(req.params.id);
  if (!wh) return res.status(404).json({ error: 'Not found' });
  deleteWebhook(req.params.id);
  logAudit(req.user, 'delete', 'webhook', req.params.id, `Deleted webhook "${wh.name}"`, getClientIP(req));
  res.json({ success: true });
});

router.get('/webhooks/:id/logs', requireAuth, requireAdmin, (req, res) => {
  if (!V.isUUID(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
  const limit = V.int(req.query.limit, 1, 500) || 50;
  res.json(getWebhookLogs(req.params.id, limit));
});

router.post('/webhooks/:id/test', requireAuth, requireAdmin, async (req, res) => {
  if (!V.isUUID(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
  const wh = getWebhookRaw(req.params.id);
  if (!wh) return res.status(404).json({ error: 'Not found' });

  const validation = await resolveAndValidateWebhookUrl(wh.url);
  if (!validation.allowed) {
    return res.status(400).json({ error: 'Webhook URL is not a permitted public http(s) address' });
  }

  const testPayload = { event: 'test', webhook_id: wh.id, timestamp: new Date().toISOString(), message: 'Test webhook from CultiVue' };
  const bodyStr = JSON.stringify(testPayload);

  try {
    const headers = { 'Content-Type': 'application/json', 'X-Webhook-Event': 'test' };
    if (wh.secret) {
      const sig = crypto.createHmac('sha256', wh.secret).update(bodyStr).digest('hex');
      headers['X-Webhook-Signature'] = `sha256=${sig}`;
    }
    const response = await sendPinnedJsonRequest(wh.url, headers, bodyStr, validation.resolvedAddress, validation.family);
    res.json({
      success: response.ok,
      status: response.status,
      message: response.ok ? 'Webhook delivered' : `Webhook returned HTTP ${response.status}`,
    });
  } catch {
    res.json({ success: false, status: 0, message: 'Webhook delivery failed' });
  }
});

module.exports = router;
