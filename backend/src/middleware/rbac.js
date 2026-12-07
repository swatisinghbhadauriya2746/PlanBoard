import { getDb } from '../config/db.js';
import { AppError, assertUuid } from '../utils/errors.js';

export function getAcceptedMembership(projectId, userId) {
  assertUuid(projectId, 'project ID');
  const db = getDb();

  return (
    db
      .prepare(
        `SELECT id, project_id, user_id, role, invitation_status, joined_at
         FROM project_members
         WHERE project_id = ? AND user_id = ? AND invitation_status = 'accepted'`
      )
      .get(projectId, userId) || null
  );
}

export function requireProjectMember(allowedRoles = ['owner', 'admin', 'member']) {
  return function projectMemberGuard(req, _res, next) {
    try {
      const projectId = req.params.projectId;
      assertUuid(projectId, 'project ID');

      const db = getDb();
      const project = db.prepare(`SELECT * FROM projects WHERE id = ?`).get(projectId);

      if (!project) {
        throw new AppError('Project not found.', 404, 'NOT_FOUND');
      }

      const membership = getAcceptedMembership(projectId, req.user.id);
      if (!membership) {
        throw new AppError('You do not have access to this project.', 403, 'FORBIDDEN');
      }

      if (!allowedRoles.includes(membership.role)) {
        throw new AppError('You do not have permission to perform this action.', 403, 'FORBIDDEN');
      }

      req.project = project;
      req.projectMember = membership;
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireTaskAccess(allowedRoles = ['owner', 'admin', 'member']) {
  return function taskAccessGuard(req, _res, next) {
    try {
      const taskId = req.params.taskId;
      assertUuid(taskId, 'task ID');

      const db = getDb();
      const task = db.prepare(`SELECT * FROM tasks WHERE id = ?`).get(taskId);

      if (!task) {
        throw new AppError('Task not found.', 404, 'NOT_FOUND');
      }

      const membership = getAcceptedMembership(task.project_id, req.user.id);
      if (!membership) {
        throw new AppError('You do not have access to this task.', 403, 'FORBIDDEN');
      }

      if (!allowedRoles.includes(membership.role)) {
        throw new AppError('You do not have permission for this action.', 403, 'FORBIDDEN');
      }

      req.task = task;
      req.projectMember = membership;
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireCommentAccess() {
  return function commentAccessGuard(req, _res, next) {
    try {
      const commentId = req.params.commentId;
      assertUuid(commentId, 'comment ID');

      const db = getDb();
      const comment = db.prepare(`SELECT * FROM task_comments WHERE id = ?`).get(commentId);
      if (!comment) {
        throw new AppError('Comment not found.', 404, 'NOT_FOUND');
      }

      const task = db
        .prepare(`SELECT id, project_id, title, assigned_to FROM tasks WHERE id = ?`)
        .get(comment.task_id);

      if (!task) {
        throw new AppError('Task not found.', 404, 'NOT_FOUND');
      }

      const membership = getAcceptedMembership(task.project_id, req.user.id);
      if (!membership) {
        throw new AppError('You do not have access to this comment.', 403, 'FORBIDDEN');
      }

      req.comment = comment;
      req.task = task;
      req.projectMember = membership;
      next();
    } catch (err) {
      next(err);
    }
  };
}
