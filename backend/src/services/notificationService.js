import crypto from 'crypto';
import { getDb, nowIso } from '../config/db.js';
import { emitToUser } from './socketService.js';

function mapNotificationRow(row) {
  if (!row) return null;
  return {
    ...row,
    is_read: Boolean(row.is_read)
  };
}

export function createNotification({ userId, projectId = null, taskId = null, type, message }) {
  if (!userId || !type || !message) return null;
  const db = getDb();
  const id = crypto.randomUUID();
  const createdAt = nowIso();

  db.prepare(
    `INSERT INTO notifications (id, user_id, project_id, task_id, type, message, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(id, userId, projectId, taskId, type, message, createdAt);

  const notification = mapNotificationRow(
    db.prepare(`SELECT * FROM notifications WHERE id = ?`).get(id)
  );

  emitToUser(userId, 'notification:new', { notification });
  return notification;
}

export function syncDeadlineNotificationsForUser(userId) {
  if (!userId) return;
  const db = getDb();

  const today = new Date();
  const inTwoDays = new Date(today.getTime() + 2 * 24 * 60 * 60 * 1000);
  const cutoffDate = inTwoDays.toISOString().slice(0, 10);

  const tasks = db
    .prepare(
      `SELECT id, project_id, title, due_date, status
       FROM tasks
       WHERE assigned_to = ? AND status != 'done' AND due_date IS NOT NULL AND due_date <= ?`
    )
    .all(userId, cutoffDate);

  if (!tasks.length) return;

  const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const recentRows = db
    .prepare(
      `SELECT task_id FROM notifications
       WHERE user_id = ? AND type = 'task_deadline' AND created_at >= ?`
    )
    .all(userId, sinceIso);

  const alreadyNotified = new Set(recentRows.map((r) => r.task_id));
  const todayStr = today.toISOString().slice(0, 10);

  for (const task of tasks) {
    if (alreadyNotified.has(task.id)) continue;
    const isOverdue = task.due_date < todayStr;
    const message = isOverdue
      ? `Task "${task.title}" is overdue (was due ${task.due_date}).`
      : `Task "${task.title}" is due soon (${task.due_date}).`;

    createNotification({
      userId,
      projectId: task.project_id,
      taskId: task.id,
      type: 'task_deadline',
      message
    });
  }
}
