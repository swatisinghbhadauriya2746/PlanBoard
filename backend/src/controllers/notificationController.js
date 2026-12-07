import { getDb } from '../config/db.js';
import { AppError, asyncHandler, assertUuid } from '../utils/errors.js';
import { syncDeadlineNotificationsForUser } from '../services/notificationService.js';

export const listNotifications = asyncHandler(async (req, res) => {
  const db = getDb();
  syncDeadlineNotificationsForUser(req.user.id);

  let sql = `SELECT * FROM notifications WHERE user_id = ?`;
  if (req.query.unreadOnly === 'true') {
    sql += ` AND is_read = 0`;
  }
  sql += ` ORDER BY created_at DESC LIMIT 50`;

  const notifications = db
    .prepare(sql)
    .all(req.user.id)
    .map((n) => ({ ...n, is_read: Boolean(n.is_read) }));

  const unreadRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = ? AND is_read = 0`)
    .get(req.user.id);

  res.json({
    success: true,
    data: {
      notifications,
      unreadCount: unreadRow?.cnt || 0
    }
  });
});

export const markNotificationRead = asyncHandler(async (req, res) => {
  const { notificationId } = req.params;
  assertUuid(notificationId, 'notification ID');

  const db = getDb();
  const result = db
    .prepare(`UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?`)
    .run(notificationId, req.user.id);

  if (result.changes === 0) {
    throw new AppError('Notification not found.', 404, 'NOT_FOUND');
  }

  const updated = db.prepare(`SELECT * FROM notifications WHERE id = ?`).get(notificationId);

  res.json({
    success: true,
    data: {
      notification: { ...updated, is_read: Boolean(updated.is_read) }
    }
  });
});

export const markAllNotificationsRead = asyncHandler(async (req, res) => {
  const db = getDb();
  db.prepare(`UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0`).run(
    req.user.id
  );

  res.json({
    success: true,
    data: { updated: true }
  });
});
