'use strict';

const express = require('express');
const crypto = require('crypto');
const os = require('os');
const fs = require('fs');
const path = require('path');
const db = require('../database');
const V = require('../validate');
const {
  hasUsers, setupAdmin, createUser, loginUser, changePassword,
  requireAuth, requireAdmin, destroySession,
  listUsers, setUserActive, resetUserPassword, deleteUser
} = require('../auth');
const { logAudit } = require('../audit');
const { setSetting, isSetupCompleted } = require('../settings');
const { authLimiter } = require('../middleware/rateLimiters');
const { getClientIP, isValidUserId } = require('../middleware/helpers');

const router = express.Router();

function sessionCookieOpts(expires) {
  return {
    httpOnly: true,
    secure: process.env.COOKIE_SECURE === 'true',
    sameSite: 'lax',
    path: '/',
    expires,
  };
}

// === OOBE Setup Status ===
router.get('/setup/status', (req, res) => {
  res.json({ needs_setup: !hasUsers(), setup_completed: isSetupCompleted() });
});

// === OOBE Setup Wizard ===
router.post('/setup/wizard', authLimiter, async (req, res) => {
  try {
    const { admin, settings: wizardSettings, garden_types: enabledTypes } = req.body;
    if (!admin || !admin.username || !admin.password) {
      return res.status(400).json({ error: 'Admin account details required' });
    }

    const username = V.reqStr(admin.username, 30);
    const display_name = V.reqStr(admin.display_name, 50);
    if (!username || !display_name) {
      return res.status(400).json({ error: 'Invalid admin details' });
    }

    const adminResult = await setupAdmin(username, display_name, admin.password);
    if (adminResult.error) return res.status(400).json({ error: adminResult.error });

    if (wizardSettings) {
      if (wizardSettings.app_name) setSetting('app_name', V.str(wizardSettings.app_name, 100) || 'CultiVue', 'string');
      if (wizardSettings.default_units) setSetting('default_units', wizardSettings.default_units === 'imperial' ? 'imperial' : 'metric', 'string');
      if (wizardSettings.timezone) setSetting('timezone', V.str(wizardSettings.timezone, 100) || 'UTC', 'string');
    }

    if (Array.isArray(enabledTypes)) {
      const allTypes = db.prepare('SELECT id FROM garden_types').all().map(r => r.id);
      for (const typeId of allTypes) {
        const enabled = enabledTypes.includes(typeId) ? 1 : 0;
        db.prepare('UPDATE garden_types SET is_enabled = ? WHERE id = ?').run(enabled, typeId);
      }
    }

    setSetting('setup_completed', 'true', 'boolean');

    const loginResult = await loginUser(username, admin.password, getClientIP(req));
    if (loginResult.error) return res.status(500).json({ error: 'Setup succeeded but login failed' });

    res.cookie('session', loginResult.session.token, sessionCookieOpts(loginResult.session.expires));
    logAudit(adminResult.user, 'setup', 'user', adminResult.user.id, 'Initial setup completed via wizard', getClientIP(req));
    res.status(201).json({ user: loginResult.user });
  } catch (err) {
    console.error('Setup wizard error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// === Auth Routes ===
router.get('/auth/status', (req, res) => {
  res.json({ needs_setup: !hasUsers() });
});

router.post('/auth/setup', authLimiter, async (req, res) => {
  try {
    const username = V.reqStr(req.body.username, 30);
    const display_name = V.reqStr(req.body.display_name, 50);
    const password = req.body.password;

    if (!username || !display_name) {
      return res.status(400).json({ error: 'Invalid input' });
    }

    const result = await setupAdmin(username, display_name, password);
    if (result.error) return res.status(400).json({ error: result.error });

    const loginResult = await loginUser(username, password, getClientIP(req));
    if (loginResult.error) return res.status(500).json({ error: 'Setup succeeded but login failed' });

    setSetting('setup_completed', 'true', 'boolean');

    res.cookie('session', loginResult.session.token, sessionCookieOpts(loginResult.session.expires));
    logAudit(result.user, 'setup', 'user', result.user.id, 'Initial admin account created', getClientIP(req));
    res.status(201).json({ user: loginResult.user });
  } catch (err) {
    console.error('Setup error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/auth/login', authLimiter, async (req, res) => {
  try {
    const username = V.str(req.body.username, 30);
    const password = req.body.password;

    const result = await loginUser(username, password, getClientIP(req));
    if (result.error) return res.status(401).json({ error: result.error });

    res.cookie('session', result.session.token, sessionCookieOpts(result.session.expires));
    logAudit(result.user, 'login', 'user', result.user.id, null, getClientIP(req));
    res.json({ user: result.user });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.post('/auth/logout', (req, res) => {
  destroySession(req.cookies.session);
  res.clearCookie('session', sessionCookieOpts(new Date(0)));
  res.json({ success: true });
});

router.get('/auth/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

router.post('/auth/change-password', requireAuth, authLimiter, async (req, res) => {
  try {
    const result = await changePassword(req.user.id, req.body.current_password, req.body.new_password);
    if (result.error) return res.status(400).json({ error: result.error });

    const currentToken = req.cookies.session || req.cookies['better-auth.session_token'];
    if (currentToken) {
      const currentHash = crypto.createHash('sha256').update(currentToken).digest('hex');
      db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(req.user.id, currentHash);
      db.prepare('DELETE FROM "session" WHERE userId = ? AND token != ?').run(req.user.id, currentToken);
    }

    logAudit(req.user, 'update', 'user', req.user.id, 'Changed password', getClientIP(req));
    res.json({ success: true });
  } catch (err) {
    console.error('Change password error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// === Admin: User Management & Backup ===
router.get('/admin/users', requireAuth, requireAdmin, (req, res) => {
  res.json(listUsers());
});

router.post('/admin/users', requireAuth, requireAdmin, authLimiter, async (req, res) => {
  try {
    const username = V.reqStr(req.body.username, 30);
    const display_name = V.reqStr(req.body.display_name, 50);
    const password = req.body.password;
    const is_admin = !!req.body.is_admin;

    if (!username || !display_name) {
      return res.status(400).json({ error: 'Invalid input' });
    }

    const result = await createUser(username, display_name, password, is_admin, true);
    if (result.error) return res.status(400).json({ error: result.error });

    logAudit(req.user, 'create', 'user', result.user.id, `Created user "${username}"`, getClientIP(req));
    res.status(201).json(result.user);
  } catch (err) {
    console.error('Create user error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.patch('/admin/users/:id/active', requireAuth, requireAdmin, (req, res) => {
  if (!isValidUserId(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
  if (req.params.id === req.user.id) return res.status(400).json({ error: 'Cannot deactivate yourself' });

  const target = db.prepare('SELECT username FROM users WHERE id=?').get(req.params.id);
  if (!target) return res.status(404).json({ error: 'User not found' });

  const active = !!req.body.is_active;
  setUserActive(req.params.id, active);

  logAudit(req.user, 'update', 'user', req.params.id, `${active ? 'Activated' : 'Deactivated'} user "${target.username}"`, getClientIP(req));
  res.json({ success: true });
});

router.post('/admin/users/:id/reset-password', requireAuth, requireAdmin, authLimiter, async (req, res) => {
  try {
    if (!isValidUserId(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });

    const target = db.prepare('SELECT username FROM users WHERE id=?').get(req.params.id);
    if (!target) return res.status(404).json({ error: 'User not found' });

    const result = await resetUserPassword(req.params.id, req.body.password);
    if (result.error) return res.status(400).json({ error: result.error });

    logAudit(req.user, 'update', 'user', req.params.id, `Reset password for "${target.username}"`, getClientIP(req));
    res.json({ success: true });
  } catch (err) {
    console.error('Reset password error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

router.delete('/admin/users/:id', requireAuth, requireAdmin, (req, res) => {
  if (!isValidUserId(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
  if (req.params.id === req.user.id) return res.status(400).json({ error: 'Cannot delete yourself' });

  const target = db.prepare('SELECT id, username, is_admin FROM users WHERE id=?').get(req.params.id);
  if (!target) return res.status(404).json({ error: 'User not found' });
  if (target.is_admin) return res.status(400).json({ error: 'Cannot delete admin users' });

  const result = deleteUser(req.params.id);
  if (result.error) return res.status(400).json({ error: result.error });

  logAudit(req.user, 'delete', 'user', req.params.id, `Deleted user "${target.username}"`, getClientIP(req));
  res.json({ success: true });
});

router.get('/admin/backup', requireAuth, requireAdmin, async (req, res) => {
  const tmpFile = path.join(os.tmpdir(), `cultivue-backup-${Date.now()}.db`);
  try {
    await db.backup(tmpFile);
    res.download(tmpFile, `cultivue-backup-${new Date().toISOString().slice(0, 10)}.db`, () => {
      try { fs.unlinkSync(tmpFile); } catch { /* ok */ }
    });
  } catch (err) {
    try { fs.unlinkSync(tmpFile); } catch { /* ok */ }
    console.error('Backup error:', err);
    if (!res.headersSent) res.status(500).json({ error: 'Backup failed' });
  }
});

module.exports = router;
