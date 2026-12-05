'use strict';

const db = require('../database');
const V = require('../validate');

function getClientIP(req) {
  return req.ip || req.connection.remoteAddress || 'unknown';
}

function recordExists(table, id) {
  return Boolean(db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(id));
}

function isValidUserId(id) {
  return typeof id === 'string' && (V.isUUID(id) || /^[a-zA-Z0-9_-]{8,64}$/.test(id));
}

function sanitizeMetricData(raw) {
  let obj = raw === undefined ? {} : raw;
  if (typeof obj === 'string') {
    try { obj = JSON.parse(obj); } catch { return { error: 'Invalid metric_data JSON' }; }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return { error: 'metric_data must be an object' };
  }
  const entries = Object.entries(obj);
  if (entries.length > 50) return { error: 'Too many metric_data keys' };
  const clean = {};
  for (const [k, v] of entries) {
    const key = V.reqStr(k, 64);
    if (!key) continue;
    if (v === null || v === undefined || v === '') continue;
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) return { error: `Invalid numeric metric value for ${key}` };
      clean[key] = v;
    } else if (typeof v === 'string') {
      clean[key] = v.slice(0, 200);
    } else {
      return { error: `Invalid metric value type for ${key}` };
    }
  }
  return { data: clean };
}

function csvCell(val) {
  let s = String(val ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

function csrfGuard(req, res, next) {
  if (process.env.NODE_ENV === 'test' || ['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return next();
  }
  if (req.path === '/sensor/readings' && req.headers['x-api-key']) {
    return next();
  }
  const origin = req.get('origin') || req.get('referer');
  if (origin) {
    try {
      const parsed = new URL(origin);
      const host = req.get('host');
      if (host && parsed.host !== host) {
        return res.status(403).json({ error: 'Cross-origin request blocked' });
      }
    } catch {
      return res.status(403).json({ error: 'Invalid origin' });
    }
  }
  next();
}

module.exports = {
  getClientIP,
  recordExists,
  isValidUserId,
  sanitizeMetricData,
  csvCell,
  csrfGuard,
};
