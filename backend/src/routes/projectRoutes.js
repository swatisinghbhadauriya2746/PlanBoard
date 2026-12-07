import express from 'express';
import { authenticateRequest } from '../middleware/auth.js';
import { requireProjectMember } from '../middleware/rbac.js';
import {
  getDashboard,
  createProject,
  listProjects,
  getProjectById,
  updateProject,
  deleteProject
} from '../controllers/projectController.js';
import {
  listProjectMembers,
  inviteMember,
  listMyInvitations,
  acceptInvitation,
  rejectInvitation,
  updateMemberRole,
  removeMember
} from '../controllers/memberController.js';

const router = express.Router();

router.use(authenticateRequest);

router.get('/dashboard', getDashboard);

router.post('/projects', createProject);
router.get('/projects', listProjects);
router.get('/projects/:projectId', requireProjectMember(['owner', 'admin', 'member']), getProjectById);
router.put('/projects/:projectId', requireProjectMember(['owner', 'admin']), updateProject);
router.delete('/projects/:projectId', requireProjectMember(['owner']), deleteProject);

router.get('/projects/:projectId/members', requireProjectMember(['owner', 'admin', 'member']), listProjectMembers);
router.post('/projects/:projectId/invitations', requireProjectMember(['owner', 'admin']), inviteMember);
router.patch('/projects/:projectId/members/:userId', requireProjectMember(['owner']), updateMemberRole);
router.delete('/projects/:projectId/members/:userId', requireProjectMember(['owner', 'admin', 'member']), removeMember);

router.get('/invitations', listMyInvitations);
router.post('/invitations/:invitationId/accept', acceptInvitation);
router.post('/invitations/:invitationId/reject', rejectInvitation);

export default router;
