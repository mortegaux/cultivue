'use strict';

// Due-date webhook notices (#21).
//
// There is no external scheduler in a self-hosted deployment, so this module
// runs a lightweight in-process interval that fires `task_due` webhooks for
// tasks whose due date has arrived. Deduplication is persisted on the task
// row itself (tasks.last_due_notified, migration 011) so a restart never
// re-fires a notice that already went out today, and completing/recurring a
// task naturally starts a fresh cycle (new row, column NULL).

const db = require('./database');
const { fireWebhook } = require('./webhooks');

let _running = false;

/**
 * Fire task_due webhooks for every task that is due (or overdue), not
 * completed, not disabled, and not already notified today.
 * Awaits all deliveries so callers (and tests) can assert afterwards.
 * Returns the number of tasks fired.
 */
async function checkDueTaskWebhooks(now = new Date()) {
  if (_running) return 0; // never overlap interval ticks
  _running = true;
  try {
    const today = now.toISOString().slice(0, 10);
    const due = db.prepare(`
      SELECT id, garden_id, title, due_date, due_time
      FROM tasks
      WHERE is_completed = 0 AND is_disabled = 0
        AND due_date <= ?
        AND (last_due_notified IS NULL OR last_due_notified <> ?)
    `).all(today, today);

    if (!due.length) return 0;

    const markNotified = db.prepare('UPDATE tasks SET last_due_notified = ? WHERE id = ?');
    const timestamp = now.toISOString();
    const deliveries = [];
    for (const t of due) {
      markNotified.run(today, t.id);
      deliveries.push(fireWebhook('task_due', {
        task_id: t.id,
        garden_id: t.garden_id,
        title: t.title,
        due_date: t.due_date,
        due_time: t.due_time || null,
        timestamp,
      }).catch(() => { /* delivery failure is logged in webhook_logs */ }));
    }
    await Promise.allSettled(deliveries);
    return due.length;
  } finally {
    _running = false;
  }
}

/**
 * Start the background notifier. Disabled under NODE_ENV=test so the suite
 * never grows a live interval (keeps mocha --exit semantics intact).
 * Returns the timer handle, or null when disabled.
 */
function startTaskDueNotifier(intervalMs = 15 * 60 * 1000) {
  if (process.env.NODE_ENV === 'test') return null;
  const timer = setInterval(() => {
    checkDueTaskWebhooks().catch(err => console.error('task_due check failed:', err));
  }, intervalMs);
  if (typeof timer.unref === 'function') timer.unref();
  return timer;
}

module.exports = { checkDueTaskWebhooks, startTaskDueNotifier };