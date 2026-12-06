'use strict';

// #21: track the last date a task_due webhook fired for a task so the
// due-date notifier stays idempotent across restarts.
exports.up = function (db) {
  const cols = db.prepare('PRAGMA table_info(tasks)').all().map(c => c.name);
  if (!cols.includes('last_due_notified')) {
    db.exec('ALTER TABLE tasks ADD COLUMN last_due_notified TEXT;');
  }
};

exports.down = function (db) {
  const cols = db.prepare('PRAGMA table_info(tasks)').all().map(c => c.name);
  if (cols.includes('last_due_notified')) {
    db.exec('ALTER TABLE tasks DROP COLUMN last_due_notified;');
  }
};