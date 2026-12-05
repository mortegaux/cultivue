'use strict';

exports.up = function (db) {
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_tasks_due_date ON tasks(due_date);
  `);
};
