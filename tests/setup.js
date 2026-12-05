'use strict';

const path = require('path');
const fs = require('fs');

// Set test environment
process.env.NODE_ENV = 'test';

// Use a temp DB for tests
const testDbPath = path.join(__dirname, '..', 'data', 'test.db');

function cleanupDbFiles(basePath) {
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(basePath + suffix); } catch { /* ok */ }
  }
}

before(function () {
  process.env.DB_PATH = testDbPath;
  cleanupDbFiles(testDbPath);
});

after(function () {
  try {
    const dbPath = require.resolve('../server/database');
    if (require.cache[dbPath]) {
      require.cache[dbPath].exports.close();
    }
  } catch { /* ok */ }
  cleanupDbFiles(testDbPath);
});
