'use strict';

const crypto = require('crypto');
const dns = require('dns').promises;
const http = require('http');
const https = require('https');
const net = require('net');
const db = require('./database');
const { randomUUID: uuidv4 } = require('crypto');

const VALID_EVENTS = ['sensor_reading', 'metric_alert', 'task_due', 'harvest'];

function isPrivateIPv4(ip) {
  const m = ip.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return true;
  const [, a, b] = m.map(Number);
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateIP(ip) {
  if (!ip) return true;
  const low = ip.toLowerCase();
  if (net.isIPv4(low)) return isPrivateIPv4(low);
  if (low.startsWith('::ffff:')) {
    const v4Part = low.slice(7);
    if (net.isIPv4(v4Part)) return isPrivateIPv4(v4Part);
  }
  if (low === '::' || low === '::1') return true;
  if (low.startsWith('fc') || low.startsWith('fd') || low.startsWith('fe8') || low.startsWith('fe9') || low.startsWith('fea') || low.startsWith('feb') || low.startsWith('ff')) return true;
  return false;
}

async function resolveAndValidateWebhookUrl(url) {
  let parsed;
  try { parsed = new URL(url); } catch { return { allowed: false }; }
  if (!['http:', 'https:'].includes(parsed.protocol)) return { allowed: false };
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.localhost')) return { allowed: false };

  if (net.isIP(host)) {
    return isPrivateIP(host)
      ? { allowed: false }
      : { allowed: true, parsed, resolvedAddress: host, family: net.isIPv4(host) ? 4 : 6 };
  }

  if (process.env.NODE_ENV === 'test') {
    return { allowed: true, parsed, resolvedAddress: null, family: null };
  }

  try {
    const addrs = await dns.lookup(host, { all: true });
    if (!addrs.length || !addrs.every(a => !isPrivateIP(a.address))) {
      return { allowed: false };
    }
    return { allowed: true, parsed, resolvedAddress: addrs[0].address, family: addrs[0].family };
  } catch {
    return { allowed: false };
  }
}

async function isWebhookUrlAllowed(url) {
  const res = await resolveAndValidateWebhookUrl(url);
  return res.allowed;
}

function sendPinnedJsonRequest(url, headers, bodyStr, resolvedAddress, family) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const transport = parsed.protocol === 'https:' ? https : http;
    const req = transport.request({
      protocol: parsed.protocol,
      hostname: parsed.hostname,
      port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
      path: `${parsed.pathname}${parsed.search}`,
      method: 'POST',
      headers: {
        ...headers,
        'Content-Length': Buffer.byteLength(bodyStr),
      },
      timeout: 10000,
      ...(resolvedAddress ? { lookup: (_host, _opts, cb) => cb(null, resolvedAddress, family || 4) } : {}),
    }, (res) => {
      const chunks = [];
      let total = 0;
      res.on('data', (chunk) => {
        if (total < 2048) {
          chunks.push(chunk.slice(0, 2048 - total));
          total += chunk.length;
        }
      });
      res.on('end', () => {
        resolve({
          ok: res.statusCode >= 200 && res.statusCode < 300,
          status: res.statusCode || 0,
          body: Buffer.concat(chunks).toString('utf8').slice(0, 2000),
        });
      });
    });
    req.on('timeout', () => req.destroy(new Error('Request timeout')));
    req.on('error', reject);
    req.write(bodyStr);
    req.end();
  });
}

function sanitizeWebhook(w) {
  if (!w) return w;
  const { secret, ...rest } = w;
  return { ...rest, has_secret: !!secret };
}

function listWebhooks() {
  return db.prepare('SELECT * FROM webhooks ORDER BY created_at DESC').all()
    .map(w => sanitizeWebhook({ ...w, is_active: !!w.is_active, events: w.events ? w.events.split(',') : [] }));
}

function getWebhookRaw(id) {
  const w = db.prepare('SELECT * FROM webhooks WHERE id=?').get(id);
  if (w) { w.is_active = !!w.is_active; w.events = w.events ? w.events.split(',') : []; }
  return w;
}

function getWebhook(id) {
  return sanitizeWebhook(getWebhookRaw(id));
}

function createWebhook(name, url, secret, events, retryCount) {
  const id = uuidv4();
  const now = new Date().toISOString();
  const validEvents = (events || []).filter(e => VALID_EVENTS.includes(e));
  const eventsStr = validEvents.join(',');
  const retries = retryCount ?? 3;
  db.prepare('INSERT INTO webhooks (id, name, url, secret, events, is_active, retry_count, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)')
    .run(id, name, url, secret || null, eventsStr, retries, now, now);
  return sanitizeWebhook({ id, name, url, secret: secret || null, events: validEvents, is_active: true, retry_count: retries, created_at: now });
}

function updateWebhook(id, name, url, secret, events, isActive, retryCount) {
  const now = new Date().toISOString();
  const eventsStr = (events || []).filter(e => VALID_EVENTS.includes(e)).join(',');
  const retries = retryCount ?? 3;
  db.prepare('UPDATE webhooks SET name=?, url=?, secret=?, events=?, is_active=?, retry_count=?, updated_at=? WHERE id=?')
    .run(name, url, secret || null, eventsStr, isActive ? 1 : 0, retries, now, id);
}

function deleteWebhook(id) {
  db.prepare('DELETE FROM webhooks WHERE id=?').run(id);
}

function getWebhookLogs(webhookId, limit = 50) {
  return db.prepare('SELECT * FROM webhook_logs WHERE webhook_id=? ORDER BY attempted_at DESC LIMIT ?')
    .all(webhookId, limit).map(l => ({ ...l, success: !!l.success }));
}

function signPayload(payload, secret) {
  if (!secret) return null;
  return crypto.createHmac('sha256', secret).update(JSON.stringify(payload)).digest('hex');
}

// Exponential backoff between webhook delivery retries (#21). Production
// base is 1s (1s, 2s, 4s, ... capped at 30s); tests use 1ms so the suite
// stays fast. Exported for unit testing.
const BACKOFF_CAP_MS = 30000;
function backoffDelayMs(attempt, baseMs) {
  const base = baseMs != null ? baseMs : (process.env.NODE_ENV === 'test' ? 1 : 1000);
  return Math.min(base * 2 ** attempt, BACKOFF_CAP_MS);
}
function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }

async function fireWebhook(event, payload) {
  const webhooks = db.prepare('SELECT * FROM webhooks WHERE is_active=1 AND events LIKE ?')
    .all(`%${event}%`)
    .filter(w => w.events.split(',').includes(event));

  for (const wh of webhooks) {
    const maxRetries = Math.max(1, wh.retry_count ?? 3);
    let success = false;
    let responseStatus = null;
    let responseBody = null;

    const validation = await resolveAndValidateWebhookUrl(wh.url);
    if (!validation.allowed) {
      db.prepare('INSERT INTO webhook_logs (id, webhook_id, event, payload, response_status, response_body, success, attempted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(uuidv4(), wh.id, event, JSON.stringify(payload), 0, 'Blocked private or invalid URL', 0, new Date().toISOString());
      continue;
    }

    const bodyStr = JSON.stringify(payload);
    for (let attempt = 0; attempt < maxRetries && !success; attempt++) {
      if (attempt > 0) await sleep(backoffDelayMs(attempt - 1));
      try {
        const headers = { 'Content-Type': 'application/json', 'X-Webhook-Event': event };
        const signature = signPayload(payload, wh.secret);
        if (signature) headers['X-Webhook-Signature'] = `sha256=${signature}`;

        const res = await sendPinnedJsonRequest(wh.url, headers, bodyStr, validation.resolvedAddress, validation.family);
        responseStatus = res.status;
        responseBody = res.body;
        success = res.ok;
      } catch (err) {
        responseStatus = 0;
        responseBody = err.message || 'Connection failed';
      }
    }

    db.prepare('INSERT INTO webhook_logs (id, webhook_id, event, payload, response_status, response_body, success, attempted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(uuidv4(), wh.id, event, bodyStr, responseStatus, responseBody, success ? 1 : 0, new Date().toISOString());
  }
}

module.exports = {
  VALID_EVENTS,
  listWebhooks, getWebhook, getWebhookRaw, createWebhook, updateWebhook, deleteWebhook,
  getWebhookLogs, fireWebhook, isWebhookUrlAllowed, resolveAndValidateWebhookUrl,
  sendPinnedJsonRequest, sanitizeWebhook, backoffDelayMs,
};
