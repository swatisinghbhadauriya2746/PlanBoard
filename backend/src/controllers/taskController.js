import crypto from 'crypto';
import { getDb, nowIso } from '../config/db.js';
import { AppError, asyncHandler, isUuid } from '../utils/errors.js';
import { validateTaskPayload } from '../utils/validators.js';
import { getAcceptedMembership } from '../middleware/rbac.js';
import { createNotification } from '../services/notificationService.js';
import { emitToProject } from '../services/socketService.js';

function getHydratedTask(taskId) {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT t.*,
              p.name AS project_name, p.status AS project_status,
              a.username AS assignee_username, a.full_name AS assignee_full_name, a.avatar_url AS assignee_avatar_url,
              c.username AS creator_username, c.full_name AS creator_full_name, c.avatar_url AS creator_avatar_url,
              (SELECT COUNT(*) FROM task_comments tc WHERE tc.task_id = t.id) AS comment_count
       FROM tasks t
       JOIN projects p ON p.id = t.project_id
       LEFT JOIN users a ON a.id = t.assigned_to
       JOIN users c ON c.id = t.created_by
       WHERE t.id = ?`
    )
    .get(taskId);

  if (!row) return null;
  return mapTaskRow(row);
}

function mapTaskRow(row) {
  return {
    id: row.id,
    project_id: row.project_id,
    title: row.title,
    description: row.description,
    assigned_to: row.assigned_to,
    created_by: row.created_by,
    priority: row.priority,
    status: row.status,
    start_date: row.start_date,
    due_date: row.due_date,
    position: row.position,
    created_at: row.created_at,
    updated_at: row.updated_at,
    comment_count: row.comment_count || 0,
    project: {
      id: row.project_id,
      name: row.project_name,
      status: row.project_status
    },
    assignee: row.assigned_to
      ? {
          id: row.assigned_to,
          username: row.assignee_username,
          full_name: row.assignee_full_name,
          avatar_url: row.assignee_avatar_url
        }
      : null,
    creator: {
      id: row.created_by,
      username: row.creator_username,
      full_name: row.creator_full_name,
      avatar_url: row.creator_avatar_url
    }
  };
}

function assertAssigneeIsMember(projectId, userId) {
  if (!userId) return;
  const membership = getAcceptedMembership(projectId, userId);
  if (!membership) {
    throw new AppError(
      'Tasks can only be assigned to accepted members of the project.',
      400,
      'INVALID_ASSIGNEE'
    );
  }
}

export const createTask = asyncHandler(async (req, res) => {
  const payload = validateTaskPayload(req.body, false);
  const db = getDb();

  if (payload.assigned_to) {
    assertAssigneeIsMember(req.project.id, payload.assigned_to);
  }

  const maxRow = db
    .prepare(
      `SELECT COALESCE(MAX(position), -1) AS max_pos FROM tasks WHERE project_id = ? AND status = ?`
    )
    .get(req.project.id, payload.status);

  const nextPosition =
    payload.position !== undefined ? payload.position : (maxRow?.max_pos ?? -1) + 1;

  const taskId = crypto.randomUUID();
  const ts = nowIso();

  db.prepare(
    `INSERT INTO tasks
     (id, project_id, title, description, assigned_to, created_by, priority, status, start_date, due_date, position, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    taskId,
    req.project.id,
    payload.title,
    payload.description || '',
    payload.assigned_to || null,
    req.user.id,
    payload.priority,
    payload.status,
    payload.start_date || null,
    payload.due_date || null,
    nextPosition,
    ts,
    ts
  );

  db.prepare(`UPDATE projects SET updated_at = ? WHERE id = ?`).run(ts, req.project.id);

  const task = getHydratedTask(taskId);

  if (task.assigned_to && task.assigned_to !== req.user.id) {
    createNotification({
      userId: task.assigned_to,
      projectId: req.project.id,
      taskId: task.id,
      type: 'task_assigned',
      message: `${req.user.full_name} assigned you to "${task.title}" in ${req.project.name}.`
    });
  }

  emitToProject(req.project.id, 'task:created', { task });

  res.status(201).json({
    success: true,
    data: { task }
  });
});

export const listProjectTasks = asyncHandler(async (req, res) => {
  const db = getDb();

  let sql = `
    SELECT t.*,
           p.name AS project_name, p.status AS project_status,
           a.username AS assignee_username, a.full_name AS assignee_full_name, a.avatar_url AS assignee_avatar_url,
           c.username AS creator_username, c.full_name AS creator_full_name, c.avatar_url AS creator_avatar_url,
           (SELECT COUNT(*) FROM task_comments tc WHERE tc.task_id = t.id) AS comment_count
    FROM tasks t
    JOIN projects p ON p.id = t.project_id
    LEFT JOIN users a ON a.id = t.assigned_to
    JOIN users c ON c.id = t.created_by
    WHERE t.project_id = ?
  `;
  const params = [req.project.id];

  if (req.query.status && ['todo', 'in_progress', 'done'].includes(req.query.status)) {
    sql += ` AND t.status = ?`;
    params.push(req.query.status);
  }
  if (req.query.priority && ['low', 'medium', 'high', 'urgent'].includes(req.query.priority)) {
    sql += ` AND t.priority = ?`;
    params.push(req.query.priority);
  }
  if (req.query.assigned_to) {
    if (req.query.assigned_to === 'me') {
      sql += ` AND t.assigned_to = ?`;
      params.push(req.user.id);
    } else if (req.query.assigned_to === 'unassigned') {
      sql += ` AND t.assigned_to IS NULL`;
    } else if (isUuid(req.query.assigned_to)) {
      sql += ` AND t.assigned_to = ?`;
      params.push(req.query.assigned_to);
    }
  }

  if (req.query.sortBy === 'due_date') {
    sql += ` ORDER BY CASE WHEN t.due_date IS NULL THEN 1 ELSE 0 END, t.due_date ASC`;
  } else if (req.query.sortBy === 'created_at') {
    sql += ` ORDER BY t.created_at DESC`;
  } else {
    sql += ` ORDER BY t.position ASC, t.created_at ASC`;
  }

  let tasks = db.prepare(sql).all(...params).map(mapTaskRow);

  if (req.query.search) {
    const q = String(req.query.search).trim().toLowerCase();
    if (q) {
      tasks = tasks.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          (t.description && t.description.toLowerCase().includes(q))
      );
    }
  }

  res.json({
    success: true,
    data: { tasks }
  });
});

export const listMyTasks = asyncHandler(async (req, res) => {
  const db = getDb();

  let sql = `
    SELECT t.*,
           p.name AS project_name, p.status AS project_status,
           a.username AS assignee_username, a.full_name AS assignee_full_name, a.avatar_url AS assignee_avatar_url,
           c.username AS creator_username, c.full_name AS creator_full_name, c.avatar_url AS creator_avatar_url,
           (SELECT COUNT(*) FROM task_comments tc WHERE tc.task_id = t.id) AS comment_count
    FROM tasks t
    JOIN projects p ON p.id = t.project_id
    JOIN project_members pm ON pm.project_id = t.project_id AND pm.user_id = ? AND pm.invitation_status = 'accepted'
    LEFT JOIN users a ON a.id = t.assigned_to
    JOIN users c ON c.id = t.created_by
    WHERE t.assigned_to = ?
  `;
  const params = [req.user.id, req.user.id];

  if (req.query.status && ['todo', 'in_progress', 'done'].includes(req.query.status)) {
    sql += ` AND t.status = ?`;
    params.push(req.query.status);
  }
  if (req.query.priority && ['low', 'medium', 'high', 'urgent'].includes(req.query.priority)) {
    sql += ` AND t.priority = ?`;
    params.push(req.query.priority);
  }

  sql += ` ORDER BY CASE WHEN t.due_date IS NULL THEN 1 ELSE 0 END, t.due_date ASC`;

  const tasks = db.prepare(sql).all(...params).map(mapTaskRow);
  res.json({
    success: true,
    data: { tasks }
  });
});

export const getCalendarTasks = asyncHandler(async (req, res) => {
  const db = getDb();

  const projects = db
    .prepare(
      `SELECT p.id, p.name
       FROM projects p
       JOIN project_members pm ON pm.project_id = p.id
       WHERE pm.user_id = ? AND pm.invitation_status = 'accepted'
       ORDER BY p.name ASC`
    )
    .all(req.user.id);

  if (projects.length === 0) {
    return res.json({ success: true, data: { tasks: [], projects: [] } });
  }

  const projectIdSet = new Set(projects.map((p) => p.id));

  let sql = `
    SELECT t.*,
           p.name AS project_name, p.status AS project_status,
           a.username AS assignee_username, a.full_name AS assignee_full_name, a.avatar_url AS assignee_avatar_url,
           c.username AS creator_username, c.full_name AS creator_full_name, c.avatar_url AS creator_avatar_url,
           0 AS comment_count
    FROM tasks t
    JOIN projects p ON p.id = t.project_id
    JOIN project_members pm ON pm.project_id = t.project_id AND pm.user_id = ? AND pm.invitation_status = 'accepted'
    LEFT JOIN users a ON a.id = t.assigned_to
    JOIN users c ON c.id = t.created_by
    WHERE 1=1
  `;
  const params = [req.user.id];

  if (req.query.projectId && isUuid(req.query.projectId)) {
    if (!projectIdSet.has(req.query.projectId)) {
      throw new AppError('You do not have access to this project.', 403, 'FORBIDDEN');
    }
    sql += ` AND t.project_id = ?`;
    params.push(req.query.projectId);
  }

  if (req.query.status && ['todo', 'in_progress', 'done'].includes(req.query.status)) {
    sql += ` AND t.status = ?`;
    params.push(req.query.status);
  }

  if (req.query.priority && ['low', 'medium', 'high', 'urgent'].includes(req.query.priority)) {
    sql += ` AND t.priority = ?`;
    params.push(req.query.priority);
  }

  if (req.query.onlyMine === 'true') {
    sql += ` AND t.assigned_to = ?`;
    params.push(req.user.id);
  }

  const today = new Date().toISOString().slice(0, 10);
  if (req.query.deadline === 'overdue') {
    sql += ` AND t.status != 'done' AND t.due_date IS NOT NULL AND t.due_date < ?`;
    params.push(today);
  } else if (req.query.deadline === 'upcoming') {
    sql += ` AND t.status != 'done' AND t.due_date IS NOT NULL AND t.due_date >= ?`;
    params.push(today);
  } else if (req.query.deadline === 'has_date') {
    sql += ` AND t.due_date IS NOT NULL`;
  }

  sql += ` ORDER BY CASE WHEN t.due_date IS NULL THEN 1 ELSE 0 END, t.due_date ASC`;

  const tasks = db.prepare(sql).all(...params).map(mapTaskRow);
  res.json({
    success: true,
    data: { tasks, projects }
  });
});

export const getTaskById = asyncHandler(async (req, res) => {
  const db = getDb();
  const task = getHydratedTask(req.task.id);
  if (!task) {
    throw new AppError('Task not found.', 404, 'NOT_FOUND');
  }

  const members = db
    .prepare(
      `SELECT pm.user_id, pm.role, u.id, u.username, u.full_name, u.avatar_url
       FROM project_members pm
       JOIN users u ON u.id = pm.user_id
       WHERE pm.project_id = ? AND pm.invitation_status = 'accepted'`
    )
    .all(task.project_id);

  const comments = db
    .prepare(
      `SELECT c.*, u.username AS author_username, u.full_name AS author_full_name, u.avatar_url AS author_avatar_url
       FROM task_comments c
       JOIN users u ON u.id = c.user_id
       WHERE c.task_id = ?
       ORDER BY c.created_at ASC`
    )
    .all(task.id)
    .map((c) => ({
      id: c.id,
      task_id: c.task_id,
      user_id: c.user_id,
      content: c.content,
      created_at: c.created_at,
      updated_at: c.updated_at,
      author: {
        id: c.user_id,
        username: c.author_username,
        full_name: c.author_full_name,
        avatar_url: c.author_avatar_url
      }
    }));

  res.json({
    success: true,
    data: {
      task,
      myRole: req.projectMember.role,
      members,
      comments
    }
  });
});

export const updateTask = asyncHandler(async (req, res) => {
  const payload = validateTaskPayload(req.body, true);
  if (Object.keys(payload).length === 0) {
    throw new AppError('No task fields provided to update.', 400, 'VALIDATION_ERROR');
  }

  const effectiveStart = payload.start_date !== undefined ? payload.start_date : req.task.start_date;
  const effectiveDue = payload.due_date !== undefined ? payload.due_date : req.task.due_date;
  if (effectiveStart && effectiveDue && effectiveDue < effectiveStart) {
    throw new AppError('Task due date cannot be earlier than start date.', 400, 'VALIDATION_ERROR');
  }

  if (payload.assigned_to !== undefined && payload.assigned_to) {
    assertAssigneeIsMember(req.task.project_id, payload.assigned_to);
  }

  const fields = [];
  const values = [];
  for (const key of ['title', 'description', 'priority', 'status', 'assigned_to', 'start_date', 'due_date', 'position']) {
    if (payload[key] !== undefined) {
      fields.push(`${key} = ?`);
      values.push(payload[key]);
    }
  }
  const ts = nowIso();
  fields.push('updated_at = ?');
  values.push(ts, req.task.id);

  const db = getDb();
  db.prepare(`UPDATE tasks SET ${fields.join(', ')} WHERE id = ?`).run(...values);
  db.prepare(`UPDATE projects SET updated_at = ? WHERE id = ?`).run(ts, req.task.project_id);

  const updated = getHydratedTask(req.task.id);

  const assigneeChanged =
    payload.assigned_to !== undefined && payload.assigned_to !== req.task.assigned_to;

  if (assigneeChanged && updated.assigned_to && updated.assigned_to !== req.user.id) {
    const type = req.task.assigned_to ? 'task_reassigned' : 'task_assigned';
    createNotification({
      userId: updated.assigned_to,
      projectId: updated.project_id,
      taskId: updated.id,
      type,
      message: `${req.user.full_name} ${req.task.assigned_to ? 'reassigned' : 'assigned'} "${updated.title}" to you.`
    });
  }

  emitToProject(updated.project_id, 'task:updated', { task: updated });
  if (assigneeChanged) {
    emitToProject(updated.project_id, 'task:assigned', { task: updated });
  }

  res.json({
    success: true,
    data: { task: updated }
  });
});

export const updateTaskStatus = asyncHandler(async (req, res) => {
  const { status, position } = req.body;
  if (!['todo', 'in_progress', 'done'].includes(status)) {
    throw new AppError('Invalid task status.', 400, 'VALIDATION_ERROR');
  }

  const db = getDb();
  const targetPosition =
    Number.isInteger(Number(position)) && Number(position) >= 0 ? Number(position) : 0;

  const columnTasks = db
    .prepare(
      `SELECT id FROM tasks WHERE project_id = ? AND status = ? AND id != ? ORDER BY position ASC`
    )
    .all(req.task.project_id, status, req.task.id);

  const orderedIds = columnTasks.map((t) => t.id);
  const clampedPos = Math.min(targetPosition, orderedIds.length);
  orderedIds.splice(clampedPos, 0, req.task.id);

  const ts = nowIso();
  const updatePosStmt = db.prepare(
    `UPDATE tasks SET status = ?, position = ?, updated_at = ? WHERE id = ?`
  );
  orderedIds.forEach((id, idx) => {
    updatePosStmt.run(status, idx, ts, id);
  });

  db.prepare(`UPDATE projects SET updated_at = ? WHERE id = ?`).run(ts, req.task.project_id);

  const updated = getHydratedTask(req.task.id);
  emitToProject(updated.project_id, 'task:statusChanged', {
    task: updated,
    previousStatus: req.task.status
  });

  res.json({
    success: true,
    data: { task: updated }
  });
});

export const assignTask = asyncHandler(async (req, res) => {
  const assignedTo = req.body.assigned_to ? String(req.body.assigned_to).trim() : null;
  if (assignedTo && !isUuid(assignedTo)) {
    throw new AppError('Invalid assignee user ID.', 400, 'VALIDATION_ERROR');
  }

  if (assignedTo) {
    assertAssigneeIsMember(req.task.project_id, assignedTo);
  }

  const db = getDb();
  const ts = nowIso();
  db.prepare(`UPDATE tasks SET assigned_to = ?, updated_at = ? WHERE id = ?`).run(
    assignedTo,
    ts,
    req.task.id
  );

  const updated = getHydratedTask(req.task.id);

  if (assignedTo && assignedTo !== req.user.id) {
    const isReassign = Boolean(req.task.assigned_to && req.task.assigned_to !== assignedTo);
    createNotification({
      userId: assignedTo,
      projectId: updated.project_id,
      taskId: updated.id,
      type: isReassign ? 'task_reassigned' : 'task_assigned',
      message: `${req.user.full_name} ${isReassign ? 'reassigned' : 'assigned'} "${updated.title}" to you.`
    });
  }

  emitToProject(updated.project_id, 'task:assigned', { task: updated });

  res.json({
    success: true,
    data: { task: updated }
  });
});

export const deleteTask = asyncHandler(async (req, res) => {
  const isCreator = req.task.created_by === req.user.id;
  const isAdminOrOwner = ['owner', 'admin'].includes(req.projectMember.role);

  if (!isCreator && !isAdminOrOwner) {
    throw new AppError(
      'Only the task creator, project admins, or owner can delete this task.',
      403,
      'FORBIDDEN'
    );
  }

  const db = getDb();
  db.prepare(`DELETE FROM tasks WHERE id = ?`).run(req.task.id);

  emitToProject(req.task.project_id, 'task:deleted', {
    taskId: req.task.id,
    projectId: req.task.project_id
  });

  res.json({
    success: true,
    data: { deletedId: req.task.id }
  });
});
