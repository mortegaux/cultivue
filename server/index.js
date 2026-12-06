'use strict';

const express = require('express');
const path = require('path');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const compression = require('compression');
const db = require('./database');
const { apiLimiter } = require('./middleware/rateLimiters');
const { csrfGuard } = require('./middleware/helpers');

const authRoutes = require('./routes/auth');
const settingsRoutes = require('./routes/settings');
const inventoryRoutes = require('./routes/inventory');
const gardensRoutes = require('./routes/gardens');
const logsRoutes = require('./routes/logs');
const tasksRoutes = require('./routes/tasks');
const plantsRoutes = require('./routes/plants');
const devicesRoutes = require('./routes/devices');
const webhooksRoutes = require('./routes/webhooks');
const calendarRoutes = require('./routes/calendar');
const { startTaskDueNotifier } = require('./taskDueNotices');

const app = express();

// === Security Headers ===
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      connectSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:'],
      fontSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
    },
    useDefaults: false,
  },
  crossOriginEmbedderPolicy: false,
  hsts: false,
}));

// === Core Middleware ===
app.use(compression());
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());
app.disable('x-powered-by');
app.set('trust proxy', 1);

// === Health & API Guardrails ===
app.get('/api/health', (req, res) => {
  try {
    db.prepare('SELECT 1').get();
    res.json({ status: 'ok' });
  } catch {
    res.status(503).json({ status: 'error' });
  }
});

app.use('/api', apiLimiter);
app.use('/api', csrfGuard);

// === API Routes ===
app.use('/api', authRoutes);
app.use('/api', settingsRoutes);
app.use('/api', inventoryRoutes);
app.use('/api', gardensRoutes);
app.use('/api', logsRoutes);
app.use('/api', tasksRoutes);
app.use('/api', plantsRoutes);
app.use('/api', devicesRoutes);
app.use('/api', webhooksRoutes);
app.use('/api', calendarRoutes);

// === Static files ===
app.use(express.static(path.join(__dirname, '..', 'public'), {
  setHeaders(res, filePath) {
    if (filePath.endsWith('.html') || filePath.endsWith('.js') || filePath.endsWith('.css')) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  }
}));

// Unknown API routes return JSON 404
app.all('/api/*', (req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// SPA fallback
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

// Global JSON error handler
app.use((err, req, res, _next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON payload' });
  }
  console.error('Unhandled error:', err);
  res.status(500).json({ error: 'Server error' });
});

const PORT = process.env.PORT || 3000;
if (require.main === module) {
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`CultiVue running on http://localhost:${PORT}`);
  });
  startTaskDueNotifier(); // #21: fires task_due webhooks for due tasks
  const shutdown = () => {
    server.close(() => {
      try { db.close(); } catch { /* ok */ }
      process.exit(0);
    });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

module.exports = app;
