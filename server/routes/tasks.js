'use strict';

const express = require('express');
const { randomUUID: uuidv4 } = require('crypto');
const db = require('../database');
const V = require('../validate');
const recurrence = require('../recurrence');
const { requireAuth } = require('../auth');
const { logAudit } = require('../audit');
const { getClientIP, recordExists } = require('../middleware/helpers');

const router = express.Router();

function formatTask(t) {
  if (!t) return null;
  return {
    ...t,
    is_completed: !!t.is_completed,
    is_recurring: !!t.is_recurring,
    is_disabled: !!t.is_disabled,
    days_of_week: recurrence.parseDaysOfWeek(t.days_of_week),
    times_of_day: recurrence.parseTimesOfDay(t.times_of_day),
  };
}

function evaluateConditionTasks(tasks) {
  for (const t of tasks) {
    if (t.is_recurring && !t.is_disabled && t.end_type === 'condition' && t.end_condition) {
      const reason = recurrence.checkTerminationCondition(db, t, { due_date: t.due_date, due_time: t.due_time });
      if (reason) {
        db.prepare('UPDATE tasks SET is_disabled = 1, disabled_reason = ? WHERE id = ?').run(reason, t.id);
        t.is_disabled = 1;
        t.disabled_reason = reason;
      }
    }
  }
}

router.get('/gardens/:gardenId/tasks', requireAuth, (req, res) => {
  if (!V.isUUID(req.params.gardenId)) return res.status(400).json({ error: 'Invalid ID' });

  const tasks = db.prepare('SELECT * FROM tasks WHERE garden_id=? ORDER BY due_date ASC, due_time ASC')
    .all(req.params.gardenId);
  evaluateConditionTasks(tasks);
  res.json(tasks.map(formatTask));
});

router.get('/tasks', requireAuth, (req, res) => {
  const status = req.query.status;
  const priority = V.enumVal(req.query.priority, V.PRIORITIES);
  let sql = 'SELECT t.*, g.name as garden_name, p.name as plant_name FROM tasks t LEFT JOIN gardens g ON t.garden_id = g.id LEFT JOIN plants p ON t.plant_id = p.id';
  const conditions = [];
  const params = [];

  if (status === 'active') {
    conditions.push('t.is_completed = 0 AND t.is_disabled = 0');
  } else if (status === 'disabled') {
    conditions.push('t.is_disabled = 1');
  } else if (status === 'completed') {
    conditions.push('t.is_completed = 1');
  }

  if (priority) { conditions.push('t.priority = ?'); params.push(priority); }
  if (conditions.length) sql += ' WHERE ' + conditions.join(' AND ');
  sql += ' ORDER BY t.due_date ASC, t.due_time ASC';

  const tasks = db.prepare(sql).all(...params);
  evaluateConditionTasks(tasks);
  res.json(tasks.map(formatTask));
});

router.post('/tasks', requireAuth, (req, res) => {
  const garden_id = req.body.garden_id && V.isUUID(req.body.garden_id) ? req.body.garden_id : null;
  const plant_id = req.body.plant_id && V.isUUID(req.body.plant_id) ? req.body.plant_id : null;
  const title = V.reqStr(req.body.title, 200);
  const description = V.str(req.body.description, 2000);
  const due_date = V.dateOnly(req.body.due_date);
  const due_time = V.timeOnly(req.body.due_time);
  const priority = V.enumVal(req.body.priority, V.PRIORITIES) || 'medium';
  const is_recurring = req.body.is_recurring ? 1 : 0;
  const recurring_days = V.int(req.body.recurring_days, 1, 365) || (is_recurring ? 7 : null);
  const recurrence_type = V.enumVal(req.body.recurrence_type, V.RECURRENCE_TYPES) || 'interval';
  const days_of_week = recurrence.parseDaysOfWeek(req.body.days_of_week);
  const times_of_day = recurrence.parseTimesOfDay(req.body.times_of_day);
  const end_type = V.enumVal(req.body.end_type, V.END_TYPES) || 'never';
  const end_date = V.dateOnly(req.body.end_date);
  const end_occurrences = V.int(req.body.end_occurrences, 1, 1000);
  const end_condition = V.enumVal(req.body.end_condition, V.END_CONDITIONS);
  const is_disabled = req.body.is_disabled ? 1 : 0;
  const disabled_reason = V.str(req.body.disabled_reason, 200);

  if (!title || !due_date) {
    return res.status(400).json({ error: 'Title and due date are required' });
  }
  if (req.body.garden_id != null && req.body.garden_id !== '') {
    if (!garden_id || !recordExists('gardens', garden_id)) {
      return res.status(400).json({ error: 'Invalid garden_id' });
    }
  }
  if (req.body.plant_id != null && req.body.plant_id !== '') {
    if (!plant_id || !recordExists('plants', plant_id)) {
      return res.status(400).json({ error: 'Invalid plant_id' });
    }
  }

  const effectiveDueTime = due_time || (times_of_day.length ? times_of_day[0] : null);
  const id = uuidv4();

  db.prepare(`
    INSERT INTO tasks (
      id, garden_id, plant_id, title, description, due_date, due_time, priority,
      is_recurring, recurring_days, recurrence_type, days_of_week, times_of_day,
      end_type, end_date, end_occurrences, occurrence_count, end_condition, is_disabled, disabled_reason
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
  `).run(
    id, garden_id, plant_id, title, description, due_date, effectiveDueTime, priority,
    is_recurring, recurring_days, recurrence_type,
    days_of_week.length ? JSON.stringify(days_of_week) : null,
    times_of_day.length ? JSON.stringify(times_of_day) : null,
    end_type, end_date, end_occurrences, end_condition, is_disabled, disabled_reason
  );

  logAudit(req.user, 'create', 'task', id, `Created task "${title}"`, getClientIP(req));
  const created = db.prepare('SELECT t.*, g.name as garden_name, p.name as plant_name FROM tasks t LEFT JOIN gardens g ON t.garden_id = g.id LEFT JOIN plants p ON t.plant_id = p.id WHERE t.id = ?').get(id);
  res.status(201).json(formatTask(created));
});

router.post('/gardens/:gardenId/tasks', requireAuth, (req, res) => {
  if (!V.isUUID(req.params.gardenId)) return res.status(400).json({ error: 'Invalid ID' });
  if (!recordExists('gardens', req.params.gardenId)) return res.status(404).json({ error: 'Garden not found' });

  const title = V.reqStr(req.body.title, 200);
  const description = V.str(req.body.description, 2000);
  const due_date = V.dateOnly(req.body.due_date);
  const due_time = V.timeOnly(req.body.due_time);
  const priority = V.enumVal(req.body.priority, V.PRIORITIES) || 'medium';
  const is_recurring = req.body.is_recurring ? 1 : 0;
  const recurring_days = V.int(req.body.recurring_days, 1, 365) || (is_recurring ? 7 : null);
  const recurrence_type = V.enumVal(req.body.recurrence_type, V.RECURRENCE_TYPES) || 'interval';
  const days_of_week = recurrence.parseDaysOfWeek(req.body.days_of_week);
  const times_of_day = recurrence.parseTimesOfDay(req.body.times_of_day);
  const end_type = V.enumVal(req.body.end_type, V.END_TYPES) || 'never';
  const end_date = V.dateOnly(req.body.end_date);
  const end_occurrences = V.int(req.body.end_occurrences, 1, 1000);
  const end_condition = V.enumVal(req.body.end_condition, V.END_CONDITIONS);
  const is_disabled = req.body.is_disabled ? 1 : 0;
  const disabled_reason = V.str(req.body.disabled_reason, 200);

  if (!title || !due_date) {
    return res.status(400).json({ error: 'Title and due date are required' });
  }

  const effectiveDueTime = due_time || (times_of_day.length ? times_of_day[0] : null);
  const id = uuidv4();

  db.prepare(`
    INSERT INTO tasks (
      id, garden_id, plant_id, title, description, due_date, due_time, priority,
      is_recurring, recurring_days, recurrence_type, days_of_week, times_of_day,
      end_type, end_date, end_occurrences, occurrence_count, end_condition, is_disabled, disabled_reason
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
  `).run(
    id, req.params.gardenId, null, title, description, due_date, effectiveDueTime, priority,
    is_recurring, recurring_days, recurrence_type,
    days_of_week.length ? JSON.stringify(days_of_week) : null,
    times_of_day.length ? JSON.stringify(times_of_day) : null,
    end_type, end_date, end_occurrences, end_condition, is_disabled, disabled_reason
  );

  logAudit(req.user, 'create', 'task', id, `Created task "${title}"`, getClientIP(req));
  const created = db.prepare('SELECT t.*, g.name as garden_name, p.name as plant_name FROM tasks t LEFT JOIN gardens g ON t.garden_id = g.id LEFT JOIN plants p ON t.plant_id = p.id WHERE t.id = ?').get(id);
  res.status(201).json(formatTask(created));
});

router.put('/tasks/:id', requireAuth, (req, res) => {
  if (!V.isUUID(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });

  const existing = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Task not found' });

  const title = V.reqStr(req.body.title, 200);
  const description = V.str(req.body.description, 2000);
  const due_date = V.dateOnly(req.body.due_date);
  const due_time = V.timeOnly(req.body.due_time);
  const priority = V.enumVal(req.body.priority, V.PRIORITIES) || 'medium';
  const is_completed = req.body.is_completed ? 1 : 0;
  const completed_at = is_completed ? (existing.completed_at || new Date().toISOString()) : null;
  const is_recurring = req.body.is_recurring ? 1 : 0;
  const recurring_days = V.int(req.body.recurring_days, 1, 365) || (is_recurring ? 7 : null);
  const recurrence_type = V.enumVal(req.body.recurrence_type, V.RECURRENCE_TYPES) || 'interval';
  const days_of_week = recurrence.parseDaysOfWeek(req.body.days_of_week);
  const times_of_day = recurrence.parseTimesOfDay(req.body.times_of_day);
  const end_type = V.enumVal(req.body.end_type, V.END_TYPES) || 'never';
  const end_date = V.dateOnly(req.body.end_date);
  const end_occurrences = V.int(req.body.end_occurrences, 1, 1000);
  const end_condition = V.enumVal(req.body.end_condition, V.END_CONDITIONS);
  const is_disabled = req.body.is_disabled ? 1 : 0;
  const disabled_reason = is_disabled ? (V.str(req.body.disabled_reason, 200) || existing.disabled_reason || 'Manually disabled') : null;

  if (!title || !due_date) {
    return res.status(400).json({ error: 'Invalid input' });
  }

  const effectiveDueTime = due_time !== undefined ? due_time : existing.due_time;

  db.prepare(`
    UPDATE tasks SET
      title=?, description=?, due_date=?, due_time=?, priority=?,
      is_completed=?, completed_at=?, is_recurring=?, recurring_days=?,
      recurrence_type=?, days_of_week=?, times_of_day=?,
      end_type=?, end_date=?, end_occurrences=?, end_condition=?,
      is_disabled=?, disabled_reason=?
    WHERE id=?
  `).run(
    title, description, due_date, effectiveDueTime, priority,
    is_completed, completed_at, is_recurring, recurring_days,
    recurrence_type,
    days_of_week.length ? JSON.stringify(days_of_week) : null,
    times_of_day.length ? JSON.stringify(times_of_day) : null,
    end_type, end_date, end_occurrences, end_condition,
    is_disabled, disabled_reason,
    req.params.id
  );

  logAudit(req.user, 'update', 'task', req.params.id, `Updated task "${title}"`, getClientIP(req));
  const updated = db.prepare('SELECT t.*, g.name as garden_name, p.name as plant_name FROM tasks t LEFT JOIN gardens g ON t.garden_id = g.id LEFT JOIN plants p ON t.plant_id = p.id WHERE t.id = ?').get(req.params.id);
  res.json({ success: true, task: formatTask(updated) });
});

router.patch('/tasks/:id/toggle', requireAuth, (req, res) => {
  if (!V.isUUID(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });

  const task = db.prepare('SELECT * FROM tasks WHERE id=?').get(req.params.id);
  if (!task) return res.status(404).json({ error: 'Not found' });

  const newCompleted = task.is_completed ? 0 : 1;
  const completed_at = newCompleted ? new Date().toISOString() : null;
  const newCount = newCompleted ? ((task.occurrence_count || 0) + 1) : task.occurrence_count;

  db.prepare('UPDATE tasks SET is_completed=?, completed_at=?, occurrence_count=? WHERE id=?')
    .run(newCompleted, completed_at, newCount, req.params.id);

  let scheduleEnded = false;
  let disabledReason = null;
  let nextSpawned = false;

  if (newCompleted && task.is_recurring && !task.is_disabled) {
    const next = recurrence.calculateNextOccurrence(task);
    if (next) {
      const updatedTaskObj = { ...task, occurrence_count: newCount };
      const termReason = recurrence.checkTerminationCondition(db, updatedTaskObj, next);

      if (termReason) {
        scheduleEnded = true;
        disabledReason = termReason;
        db.prepare('UPDATE tasks SET is_disabled=1, disabled_reason=? WHERE id=?').run(termReason, task.id);
      } else {
        const newId = uuidv4();
        db.prepare(`
          INSERT INTO tasks (
            id, garden_id, plant_id, title, description, due_date, due_time, priority,
            is_recurring, recurring_days, recurrence_type, days_of_week, times_of_day,
            end_type, end_date, end_occurrences, occurrence_count, end_condition, is_disabled, disabled_reason
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL)
        `).run(
          newId, task.garden_id, task.plant_id, task.title, task.description,
          next.due_date, next.due_time, task.priority,
          task.recurring_days, task.recurrence_type,
          task.days_of_week, task.times_of_day,
          task.end_type, task.end_date, task.end_occurrences,
          newCount, task.end_condition
        );
        nextSpawned = true;
      }
    }
  }

  logAudit(req.user, 'update', 'task', req.params.id, newCompleted ? `Completed task "${task.title}"` : `Reopened task "${task.title}"`, getClientIP(req));
  res.json({
    success: true,
    is_completed: !!newCompleted,
    schedule_ended: scheduleEnded,
    disabled_reason: disabledReason,
    next_spawned: nextSpawned
  });
});

router.patch('/tasks/:id/re-enable', requireAuth, (req, res) => {
  if (!V.isUUID(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.id);
  if (!task) return res.status(404).json({ error: 'Task not found' });
  db.prepare('UPDATE tasks SET is_disabled = 0, disabled_reason = NULL WHERE id = ?').run(req.params.id);
  logAudit(req.user, 'update', 'task', req.params.id, `Re-enabled task schedule "${task.title}"`, getClientIP(req));
  res.json({ success: true });
});

router.patch('/tasks/:id/disable', requireAuth, (req, res) => {
  if (!V.isUUID(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(req.params.id);
  if (!task) return res.status(404).json({ error: 'Task not found' });
  const reason = V.str(req.body.reason, 200) || 'Manually paused';
  db.prepare('UPDATE tasks SET is_disabled = 1, disabled_reason = ? WHERE id = ?').run(reason, req.params.id);
  logAudit(req.user, 'update', 'task', req.params.id, `Disabled task schedule "${task.title}"`, getClientIP(req));
  res.json({ success: true, disabled_reason: reason });
});

router.delete('/tasks/:id', requireAuth, (req, res) => {
  if (!V.isUUID(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });

  const task = db.prepare('SELECT title FROM tasks WHERE id=?').get(req.params.id);
  const result = db.prepare('DELETE FROM tasks WHERE id=?').run(req.params.id);
  if (result.changes === 0) return res.status(404).json({ error: 'Not found' });

  logAudit(req.user, 'delete', 'task', req.params.id, `Deleted task "${task?.title || 'unknown'}"`, getClientIP(req));
  res.json({ success: true });
});

module.exports = router;
