import crypto from 'crypto';
import { getDb, nowIso } from '../config/db.js';
import { AppError, asyncHandler, assertUuid, isUuid } from '../utils/errors.js';
import { cleanText } from '../utils/validators.js';
import { createNotification } from '../services/notificationService.js';
import { emitToProject } from '../services/socketService.js';

function mapMemberRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    project_id: row.project_id,
    user_id: row.user_id,
    role: row.role,
    invitation_status: row.invitation_status,
    joined_at: row.joined_at,
    created_at: row.created_at,
    profile: {
      id: row.user_id,
      username: row.username,
      full_name: row.full_name,
      email: row.email,
      avatar_url: row.avatar_url
    }
  };
}

export const listProjectMembers = asyncHandler(async (req, res) => {
  const db = getDb();

  const rows = db
    .prepare(
      `SELECT pm.id, pm.project_id, pm.user_id, pm.role, pm.invitation_status, pm.joined_at, pm.created_at,
              u.username, u.full_name, u.email, u.avatar_url
       FROM project_members pm
       JOIN users u ON u.id = pm.user_id
       WHERE pm.project_id = ? AND pm.invitation_status IN ('accepted', 'pending')
       ORDER BY pm.created_at ASC`
    )
    .all(req.project.id);

  res.json({
    success: true,
    data: {
      members: rows.map(mapMemberRow),
      myRole: req.projectMember.role
    }
  });
});

export const inviteMember = asyncHandler(async (req, res) => {
  const db = getDb();
  const role = req.body.role || 'member';

  if (!['admin', 'member'].includes(role)) {
    throw new AppError('Invited role must be admin or member.', 400, 'VALIDATION_ERROR');
  }

  if (role === 'admin' && req.projectMember.role !== 'owner') {
    throw new AppError('Only the project owner can invite admins.', 403, 'FORBIDDEN');
  }

  let targetUser = null;
  if (req.body.userId && isUuid(req.body.userId)) {
    targetUser = db
      .prepare(`SELECT id, username, full_name, email, avatar_url FROM users WHERE id = ?`)
      .get(req.body.userId);
  } else if (req.body.identifier) {
    const identifier = cleanText(req.body.identifier, { maxLength: 120 }).toLowerCase();
    if (!identifier) {
      throw new AppError('Username or email is required.', 400, 'VALIDATION_ERROR');
    }
    targetUser = db
      .prepare(
        `SELECT id, username, full_name, email, avatar_url FROM users
         WHERE lower(username) = lower(?) OR lower(email) = lower(?)`
      )
      .get(identifier, identifier);
  } else {
    throw new AppError('Select a user or enter a username/email.', 400, 'VALIDATION_ERROR');
  }

  if (!targetUser) {
    throw new AppError('No registered user found with that username or email.', 404, 'USER_NOT_FOUND');
  }

  if (targetUser.id === req.user.id) {
    throw new AppError('You are already a member of this project.', 400, 'VALIDATION_ERROR');
  }

  const existingMember = db
    .prepare(`SELECT id, invitation_status FROM project_members WHERE project_id = ? AND user_id = ?`)
    .get(req.project.id, targetUser.id);

  if (existingMember && existingMember.invitation_status === 'accepted') {
    throw new AppError('User is already an accepted member of this project.', 409, 'ALREADY_MEMBER');
  }
  if (existingMember && existingMember.invitation_status === 'pending') {
    throw new AppError('User already has a pending invitation for this project.', 409, 'INVITE_PENDING');
  }

  let memberId;
  if (existingMember && existingMember.invitation_status === 'rejected') {
    memberId = existingMember.id;
    db.prepare(
      `UPDATE project_members
       SET role = ?, invitation_status = 'pending', invited_by = ?, joined_at = NULL
       WHERE id = ?`
    ).run(role, req.user.id, memberId);
  } else {
    memberId = crypto.randomUUID();
    db.prepare(
      `INSERT INTO project_members (id, project_id, user_id, role, invitation_status, invited_by, created_at)
       VALUES (?, ?, ?, ?, 'pending', ?, ?)`
    ).run(memberId, req.project.id, targetUser.id, role, req.user.id, nowIso());
  }

  const invitation = mapMemberRow(
    db
      .prepare(
        `SELECT pm.id, pm.project_id, pm.user_id, pm.role, pm.invitation_status, pm.joined_at, pm.created_at,
                u.username, u.full_name, u.email, u.avatar_url
         FROM project_members pm
         JOIN users u ON u.id = pm.user_id
         WHERE pm.id = ?`
      )
      .get(memberId)
  );

  createNotification({
    userId: targetUser.id,
    projectId: req.project.id,
    type: 'project_invite',
    message: `${req.user.full_name} invited you to join "${req.project.name}" as ${role}.`
  });

  emitToProject(req.project.id, 'project:updated', {
    projectId: req.project.id,
    memberInvited: invitation
  });

  res.status(201).json({
    success: true,
    data: { invitation }
  });
});

export const listMyInvitations = asyncHandler(async (req, res) => {
  const db = getDb();

  const rows = db
    .prepare(
      `SELECT pm.id, pm.project_id, pm.role, pm.invitation_status, pm.created_at,
              p.name AS project_name, p.description AS project_description, p.deadline AS project_deadline,
              u.id AS inviter_id, u.username AS inviter_username, u.full_name AS inviter_full_name
       FROM project_members pm
       JOIN projects p ON p.id = pm.project_id
       LEFT JOIN users u ON u.id = pm.invited_by
       WHERE pm.user_id = ? AND pm.invitation_status = 'pending'
       ORDER BY pm.created_at DESC`
    )
    .all(req.user.id);

  const invitations = rows.map((r) => ({
    id: r.id,
    project_id: r.project_id,
    role: r.role,
    invitation_status: r.invitation_status,
    created_at: r.created_at,
    project: {
      id: r.project_id,
      name: r.project_name,
      description: r.project_description,
      deadline: r.project_deadline
    },
    inviter: {
      id: r.inviter_id,
      username: r.inviter_username,
      full_name: r.inviter_full_name
    }
  }));

  res.json({
    success: true,
    data: { invitations }
  });
});

export const acceptInvitation = asyncHandler(async (req, res) => {
  const { invitationId } = req.params;
  assertUuid(invitationId, 'invitation ID');

  const db = getDb();
  const invite = db
    .prepare(
      `SELECT pm.*, p.name AS project_name, p.owner_id AS project_owner_id
       FROM project_members pm
       JOIN projects p ON p.id = pm.project_id
       WHERE pm.id = ?`
    )
    .get(invitationId);

  if (!invite) {
    throw new AppError('Invitation not found.', 404, 'NOT_FOUND');
  }
  if (invite.user_id !== req.user.id) {
    throw new AppError('You are not authorized to respond to this invitation.', 403, 'FORBIDDEN');
  }
  if (invite.invitation_status !== 'pending') {
    throw new AppError(`Invitation has already been ${invite.invitation_status}.`, 400, 'INVALID_STATE');
  }

  const joinedAt = nowIso();
  db.prepare(
    `UPDATE project_members SET invitation_status = 'accepted', joined_at = ? WHERE id = ?`
  ).run(joinedAt, invitationId);

  const updated = db.prepare(`SELECT * FROM project_members WHERE id = ?`).get(invitationId);

  const notifyUserId = invite.invited_by || invite.project_owner_id;
  if (notifyUserId && notifyUserId !== req.user.id) {
    createNotification({
      userId: notifyUserId,
      projectId: invite.project_id,
      type: 'invite_accepted',
      message: `${req.user.full_name} accepted your invitation to "${invite.project_name || 'Project'}".`
    });
  }

  emitToProject(invite.project_id, 'project:updated', {
    projectId: invite.project_id,
    memberJoined: req.user.id
  });

  res.json({
    success: true,
    data: { membership: updated }
  });
});

export const rejectInvitation = asyncHandler(async (req, res) => {
  const { invitationId } = req.params;
  assertUuid(invitationId, 'invitation ID');

  const db = getDb();
  const invite = db
    .prepare(
      `SELECT pm.*, p.name AS project_name, p.owner_id AS project_owner_id
       FROM project_members pm
       JOIN projects p ON p.id = pm.project_id
       WHERE pm.id = ?`
    )
    .get(invitationId);

  if (!invite) {
    throw new AppError('Invitation not found.', 404, 'NOT_FOUND');
  }
  if (invite.user_id !== req.user.id) {
    throw new AppError('You are not authorized to respond to this invitation.', 403, 'FORBIDDEN');
  }
  if (invite.invitation_status !== 'pending') {
    throw new AppError(`Invitation has already been ${invite.invitation_status}.`, 400, 'INVALID_STATE');
  }

  db.prepare(`UPDATE project_members SET invitation_status = 'rejected' WHERE id = ?`).run(invitationId);
  const updated = db.prepare(`SELECT * FROM project_members WHERE id = ?`).get(invitationId);

  const notifyUserId = invite.invited_by || invite.project_owner_id;
  if (notifyUserId && notifyUserId !== req.user.id) {
    createNotification({
      userId: notifyUserId,
      projectId: invite.project_id,
      type: 'invite_rejected',
      message: `${req.user.full_name} declined the invitation to "${invite.project_name || 'Project'}".`
    });
  }

  res.json({
    success: true,
    data: { membership: updated }
  });
});

export const updateMemberRole = asyncHandler(async (req, res) => {
  const { userId } = req.params;
  assertUuid(userId, 'user ID');

  const newRole = req.body.role;
  if (!['admin', 'member'].includes(newRole)) {
    throw new AppError('Role must be admin or member.', 400, 'VALIDATION_ERROR');
  }

  if (req.projectMember.role !== 'owner') {
    throw new AppError('Only the project owner can change member roles.', 403, 'FORBIDDEN');
  }
  if (userId === req.project.owner_id) {
    throw new AppError('Cannot change the project owner role.', 400, 'VALIDATION_ERROR');
  }

  const db = getDb();
  const result = db
    .prepare(`UPDATE project_members SET role = ? WHERE project_id = ? AND user_id = ?`)
    .run(newRole, req.project.id, userId);

  if (result.changes === 0) {
    throw new AppError('Member not found in this project.', 404, 'NOT_FOUND');
  }

  const updated = db
    .prepare(`SELECT * FROM project_members WHERE project_id = ? AND user_id = ?`)
    .get(req.project.id, userId);

  emitToProject(req.project.id, 'project:updated', {
    projectId: req.project.id,
    memberUpdated: updated
  });

  res.json({
    success: true,
    data: { member: updated }
  });
});

export const removeMember = asyncHandler(async (req, res) => {
  const { userId } = req.params;
  assertUuid(userId, 'user ID');

  if (userId === req.project.owner_id) {
    throw new AppError('The project owner cannot be removed from the project.', 400, 'VALIDATION_ERROR');
  }

  const db = getDb();
  const targetMember = db
    .prepare(`SELECT * FROM project_members WHERE project_id = ? AND user_id = ?`)
    .get(req.project.id, userId);

  if (!targetMember) {
    throw new AppError('Member not found in this project.', 404, 'NOT_FOUND');
  }

  const isSelfLeave = userId === req.user.id;
  const isOwner = req.projectMember.role === 'owner';
  const isAdmin = req.projectMember.role === 'admin';

  if (!isSelfLeave && !isOwner && !(isAdmin && targetMember.role === 'member')) {
    throw new AppError('You do not have permission to remove this member.', 403, 'FORBIDDEN');
  }

  db.prepare(`UPDATE tasks SET assigned_to = NULL WHERE project_id = ? AND assigned_to = ?`).run(
    req.project.id,
    userId
  );
  db.prepare(`DELETE FROM project_members WHERE id = ?`).run(targetMember.id);

  emitToProject(req.project.id, 'project:updated', {
    projectId: req.project.id,
    memberRemoved: userId
  });

  res.json({
    success: true,
    data: { removedUserId: userId }
  });
});
