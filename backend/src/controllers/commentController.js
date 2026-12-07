import crypto from 'crypto';
import { getDb, nowIso } from '../config/db.js';
import { AppError, asyncHandler } from '../utils/errors.js';
import { validateCommentPayload } from '../utils/validators.js';
import { createNotification } from '../services/notificationService.js';
import { emitToProject } from '../services/socketService.js';

function getHydratedComment(commentId) {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT c.*, u.username AS author_username, u.full_name AS author_full_name, u.avatar_url AS author_avatar_url
       FROM task_comments c
       JOIN users u ON u.id = c.user_id
       WHERE c.id = ?`
    )
    .get(commentId);

  if (!row) return null;
  return {
    id: row.id,
    task_id: row.task_id,
    user_id: row.user_id,
    content: row.content,
    created_at: row.created_at,
    updated_at: row.updated_at,
    author: {
      id: row.user_id,
      username: row.author_username,
      full_name: row.author_full_name,
      avatar_url: row.author_avatar_url
    }
  };
}

export const listComments = asyncHandler(async (req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT c.*, u.username AS author_username, u.full_name AS author_full_name, u.avatar_url AS author_avatar_url
       FROM task_comments c
       JOIN users u ON u.id = c.user_id
       WHERE c.task_id = ?
       ORDER BY c.created_at ASC`
    )
    .all(req.task.id);

  const comments = rows.map((row) => ({
    id: row.id,
    task_id: row.task_id,
    user_id: row.user_id,
    content: row.content,
    created_at: row.created_at,
    updated_at: row.updated_at,
    author: {
      id: row.user_id,
      username: row.author_username,
      full_name: row.author_full_name,
      avatar_url: row.author_avatar_url
    }
  }));

  res.json({
    success: true,
    data: { comments }
  });
});

export const createComment = asyncHandler(async (req, res) => {
  const { content } = validateCommentPayload(req.body);
  const db = getDb();
  const commentId = crypto.randomUUID();
  const ts = nowIso();

  db.prepare(
    `INSERT INTO task_comments (id, task_id, user_id, content, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(commentId, req.task.id, req.user.id, content, ts, ts);

  const comment = getHydratedComment(commentId);

  const recipients = new Set();
  if (req.task.assigned_to && req.task.assigned_to !== req.user.id) {
    recipients.add(req.task.assigned_to);
  }
  if (req.task.created_by && req.task.created_by !== req.user.id) {
    recipients.add(req.task.created_by);
  }

  for (const recipientId of recipients) {
    createNotification({
      userId: recipientId,
      projectId: req.task.project_id,
      taskId: req.task.id,
      type: 'task_comment',
      message: `${req.user.full_name} commented on "${req.task.title}".`
    });
  }

  emitToProject(req.task.project_id, 'comment:new', {
    taskId: req.task.id,
    comment
  });

  res.status(201).json({
    success: true,
    data: { comment }
  });
});

export const updateComment = asyncHandler(async (req, res) => {
  if (req.comment.user_id !== req.user.id) {
    throw new AppError('You can only edit your own comments.', 403, 'FORBIDDEN');
  }

  const { content } = validateCommentPayload(req.body);
  const db = getDb();

  db.prepare(`UPDATE task_comments SET content = ?, updated_at = ? WHERE id = ?`).run(
    content,
    nowIso(),
    req.comment.id
  );

  const updated = getHydratedComment(req.comment.id);
  emitToProject(req.task.project_id, 'comment:updated', {
    taskId: req.task.id,
    comment: updated
  });

  res.json({
    success: true,
    data: { comment: updated }
  });
});

export const deleteComment = asyncHandler(async (req, res) => {
  const isAuthor = req.comment.user_id === req.user.id;
  const isOwnerOrAdmin = ['owner', 'admin'].includes(req.projectMember.role);

  if (!isAuthor && !isOwnerOrAdmin) {
    throw new AppError('You can only delete your own comments.', 403, 'FORBIDDEN');
  }

  const db = getDb();
  db.prepare(`DELETE FROM task_comments WHERE id = ?`).run(req.comment.id);

  emitToProject(req.task.project_id, 'comment:deleted', {
    taskId: req.task.id,
    commentId: req.comment.id
  });

  res.json({
    success: true,
    data: { deletedId: req.comment.id }
  });
});
