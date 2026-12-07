import crypto from 'crypto';
import { getDb, nowIso } from '../config/db.js';
import { AppError, asyncHandler } from '../utils/errors.js';
import { validateProjectPayload } from '../utils/validators.js';
import { emitToProject } from '../services/socketService.js';
import { syncDeadlineNotificationsForUser } from '../services/notificationService.js';

function enrichProjectsForUser(projectRows, userId) {
  if (!projectRows.length) return [];
  const db = getDb();

  const taskStmt = db.prepare(`SELECT id, status FROM tasks WHERE project_id = ?`);
  const memberStmt = db.prepare(
    `SELECT pm.user_id, pm.role, u.id, u.username, u.full_name, u.avatar_url
     FROM project_members pm
     JOIN users u ON u.id = pm.user_id
     WHERE pm.project_id = ? AND pm.invitation_status = 'accepted'`
  );

  return projectRows.map((project) => {
    const projectTasks = taskStmt.all(project.id);
    const totalTasks = projectTasks.length;
    const completedTasks = projectTasks.filter((t) => t.status === 'done').length;
    const completionPercentage = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

    const memberRows = memberStmt.all(project.id);
    const myMembership = memberRows.find((m) => m.user_id === userId);

    return {
      ...project,
      owner: {
        id: project.owner_id,
        username: project.owner_username,
        full_name: project.owner_full_name,
        avatar_url: project.owner_avatar_url
      },
      task_count: totalTasks,
      completed_task_count: completedTasks,
      completion_percentage: completionPercentage,
      member_count: memberRows.length,
      my_role: myMembership?.role || (project.owner_id === userId ? 'owner' : 'member'),
      members: memberRows.slice(0, 6).map((m) => ({
        user_id: m.user_id,
        role: m.role,
        id: m.id,
        username: m.username,
        full_name: m.full_name,
        avatar_url: m.avatar_url
      }))
    };
  });
}

export const getDashboard = asyncHandler(async (req, res) => {
  const db = getDb();
  syncDeadlineNotificationsForUser(req.user.id);

  const projectRows = db
    .prepare(
      `SELECT p.*, u.username AS owner_username, u.full_name AS owner_full_name, u.avatar_url AS owner_avatar_url
       FROM projects p
       JOIN project_members pm ON pm.project_id = p.id
       JOIN users u ON u.id = p.owner_id
       WHERE pm.user_id = ? AND pm.invitation_status = 'accepted'
       ORDER BY p.updated_at DESC`
    )
    .all(req.user.id);

  const projects = enrichProjectsForUser(projectRows, req.user.id);

  const assignedTasks = db
    .prepare(
      `SELECT t.*, p.name AS project_name
       FROM tasks t
       JOIN projects p ON p.id = t.project_id
       JOIN project_members pm ON pm.project_id = t.project_id AND pm.user_id = ? AND pm.invitation_status = 'accepted'
       WHERE t.assigned_to = ?
       ORDER BY CASE WHEN t.due_date IS NULL THEN 1 ELSE 0 END, t.due_date ASC`
    )
    .all(req.user.id, req.user.id)
    .map((t) => ({
      ...t,
      project: { id: t.project_id, name: t.project_name }
    }));

  const recentTasks = db
    .prepare(
      `SELECT t.id, t.title, t.status, t.updated_at, t.project_id, p.name AS project_name,
              u.full_name AS creator_full_name, u.username AS creator_username
       FROM tasks t
       JOIN projects p ON p.id = t.project_id
       JOIN project_members pm ON pm.project_id = t.project_id AND pm.user_id = ? AND pm.invitation_status = 'accepted'
       JOIN users u ON u.id = t.created_by
       ORDER BY t.updated_at DESC
       LIMIT 8`
    )
    .all(req.user.id);

  const recentComments = db
    .prepare(
      `SELECT c.id, c.content, c.created_at, t.id AS task_id, t.title AS task_title, t.project_id,
              u.full_name AS author_full_name, u.username AS author_username
       FROM task_comments c
       JOIN tasks t ON t.id = c.task_id
       JOIN project_members pm ON pm.project_id = t.project_id AND pm.user_id = ? AND pm.invitation_status = 'accepted'
       JOIN users u ON u.id = c.user_id
       ORDER BY c.created_at DESC
       LIMIT 6`
    )
    .all(req.user.id);

  const today = new Date().toISOString().slice(0, 10);
  const dueSoonLimit = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const completedTasks = assignedTasks.filter((t) => t.status === 'done');
  const pendingTasks = assignedTasks.filter((t) => t.status !== 'done');
  const dueSoonTasks = pendingTasks.filter(
    (t) => t.due_date && t.due_date >= today && t.due_date <= dueSoonLimit
  );
  const overdueTasks = pendingTasks.filter((t) => t.due_date && t.due_date < today);

  const notifications = db
    .prepare(
      `SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 6`
    )
    .all(req.user.id)
    .map((n) => ({ ...n, is_read: Boolean(n.is_read) }));

  const unreadRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM notifications WHERE user_id = ? AND is_read = 0`)
    .get(req.user.id);

  const pendingInvites = db
    .prepare(
      `SELECT pm.id, pm.role, pm.created_at, pm.project_id,
              p.name AS project_name, p.description AS project_description,
              u.full_name AS inviter_full_name, u.username AS inviter_username
       FROM project_members pm
       JOIN projects p ON p.id = pm.project_id
       LEFT JOIN users u ON u.id = pm.invited_by
       WHERE pm.user_id = ? AND pm.invitation_status = 'pending'
       ORDER BY pm.created_at DESC`
    )
    .all(req.user.id)
    .map((inv) => ({
      id: inv.id,
      role: inv.role,
      created_at: inv.created_at,
      project: { id: inv.project_id, name: inv.project_name, description: inv.project_description },
      inviter: { full_name: inv.inviter_full_name, username: inv.inviter_username }
    }));

  const recentActivity = [
    ...recentTasks.map((t) => ({
      type: 'task',
      timestamp: t.updated_at,
      title: t.title,
      projectName: t.project_name || 'Project',
      projectId: t.project_id,
      taskId: t.id,
      actorName: t.creator_full_name || t.creator_username || 'Member',
      status: t.status
    })),
    ...recentComments.map((c) => ({
      type: 'comment',
      timestamp: c.created_at,
      title: c.task_title || 'Task',
      projectId: c.project_id,
      taskId: c.task_id,
      actorName: c.author_full_name || c.author_username || 'Member',
      snippet: c.content
    }))
  ]
    .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
    .slice(0, 10);

  res.json({
    success: true,
    data: {
      stats: {
        totalProjects: projects.length,
        assignedCount: assignedTasks.length,
        dueSoonCount: dueSoonTasks.length,
        completedCount: completedTasks.length,
        pendingCount: pendingTasks.length,
        overdueCount: overdueTasks.length,
        unreadNotifications: unreadRow?.cnt || 0
      },
      projects: projects.slice(0, 6),
      assignedTasks: pendingTasks.slice(0, 8),
      dueSoonTasks: [...overdueTasks, ...dueSoonTasks].slice(0, 8),
      recentActivity,
      notifications,
      pendingInvitations: pendingInvites
    }
  });
});

export const createProject = asyncHandler(async (req, res) => {
  const payload = validateProjectPayload(req.body, false);
  const db = getDb();
  const projectId = crypto.randomUUID();
  const ts = nowIso();

  db.prepare(
    `INSERT INTO projects (id, name, description, owner_id, start_date, deadline, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    projectId,
    payload.name,
    payload.description || '',
    req.user.id,
    payload.start_date || null,
    payload.deadline || null,
    payload.status || 'active',
    ts,
    ts
  );

  db.prepare(
    `INSERT INTO project_members (id, project_id, user_id, role, invitation_status, invited_by, joined_at, created_at)
     VALUES (?, ?, ?, 'owner', 'accepted', ?, ?, ?)`
  ).run(crypto.randomUUID(), projectId, req.user.id, req.user.id, ts, ts);

  const row = db
    .prepare(
      `SELECT p.*, u.username AS owner_username, u.full_name AS owner_full_name, u.avatar_url AS owner_avatar_url
       FROM projects p
       JOIN users u ON u.id = p.owner_id
       WHERE p.id = ?`
    )
    .get(projectId);

  const [enriched] = enrichProjectsForUser([row], req.user.id);

  res.status(201).json({
    success: true,
    data: {
      project: enriched
    }
  });
});

export const listProjects = asyncHandler(async (req, res) => {
  const db = getDb();

  let sql = `
    SELECT p.*, u.username AS owner_username, u.full_name AS owner_full_name, u.avatar_url AS owner_avatar_url
    FROM projects p
    JOIN project_members pm ON pm.project_id = p.id
    JOIN users u ON u.id = p.owner_id
    WHERE pm.user_id = ? AND pm.invitation_status = 'accepted'
  `;
  const params = [req.user.id];

  if (req.query.status && ['active', 'completed', 'archived'].includes(req.query.status)) {
    sql += ` AND p.status = ?`;
    params.push(req.query.status);
  }
  sql += ` ORDER BY p.updated_at DESC`;

  const projectRows = db.prepare(sql).all(...params);
  const projects = enrichProjectsForUser(projectRows, req.user.id);

  const pendingInvitations = db
    .prepare(
      `SELECT pm.id, pm.role, pm.created_at, pm.project_id,
              p.name AS project_name, p.description AS project_description, p.deadline AS project_deadline,
              u.id AS inviter_id, u.username AS inviter_username, u.full_name AS inviter_full_name
       FROM project_members pm
       JOIN projects p ON p.id = pm.project_id
       LEFT JOIN users u ON u.id = pm.invited_by
       WHERE pm.user_id = ? AND pm.invitation_status = 'pending'
       ORDER BY pm.created_at DESC`
    )
    .all(req.user.id)
    .map((inv) => ({
      id: inv.id,
      role: inv.role,
      created_at: inv.created_at,
      project: {
        id: inv.project_id,
        name: inv.project_name,
        description: inv.project_description,
        deadline: inv.project_deadline
      },
      inviter: {
        id: inv.inviter_id,
        username: inv.inviter_username,
        full_name: inv.inviter_full_name
      }
    }));

  res.json({
    success: true,
    data: {
      projects,
      pendingInvitations
    }
  });
});

export const getProjectById = asyncHandler(async (req, res) => {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT p.*, u.username AS owner_username, u.full_name AS owner_full_name, u.avatar_url AS owner_avatar_url
       FROM projects p
       JOIN users u ON u.id = p.owner_id
       WHERE p.id = ?`
    )
    .get(req.project.id);

  if (!row) {
    throw new AppError('Project not found.', 404, 'NOT_FOUND');
  }

  const [enriched] = enrichProjectsForUser([row], req.user.id);

  res.json({
    success: true,
    data: {
      project: enriched,
      myRole: req.projectMember.role
    }
  });
});

export const updateProject = asyncHandler(async (req, res) => {
  const payload = validateProjectPayload(req.body, true);
  if (Object.keys(payload).length === 0) {
    throw new AppError('No project fields provided to update.', 400, 'VALIDATION_ERROR');
  }

  const effectiveStart = payload.start_date !== undefined ? payload.start_date : req.project.start_date;
  const effectiveDeadline = payload.deadline !== undefined ? payload.deadline : req.project.deadline;
  if (effectiveStart && effectiveDeadline && effectiveDeadline < effectiveStart) {
    throw new AppError('Project deadline cannot be earlier than start date.', 400, 'VALIDATION_ERROR');
  }

  const fields = [];
  const values = [];
  for (const key of ['name', 'description', 'start_date', 'deadline', 'status']) {
    if (payload[key] !== undefined) {
      fields.push(`${key} = ?`);
      values.push(payload[key]);
    }
  }
  fields.push('updated_at = ?');
  values.push(nowIso(), req.project.id);

  const db = getDb();
  db.prepare(`UPDATE projects SET ${fields.join(', ')} WHERE id = ?`).run(...values);

  const row = db
    .prepare(
      `SELECT p.*, u.username AS owner_username, u.full_name AS owner_full_name, u.avatar_url AS owner_avatar_url
       FROM projects p
       JOIN users u ON u.id = p.owner_id
       WHERE p.id = ?`
    )
    .get(req.project.id);

  const [enriched] = enrichProjectsForUser([row], req.user.id);
  emitToProject(req.project.id, 'project:updated', { project: enriched });

  res.json({
    success: true,
    data: {
      project: enriched
    }
  });
});

export const deleteProject = asyncHandler(async (req, res) => {
  const db = getDb();
  db.prepare(`DELETE FROM projects WHERE id = ?`).run(req.project.id);

  emitToProject(req.project.id, 'project:updated', {
    deletedProjectId: req.project.id
  });

  res.json({
    success: true,
    data: {
      deletedId: req.project.id
    }
  });
});
