import express from 'express';
import { authenticateRequest } from '../middleware/auth.js';
import { requireProjectMember, requireTaskAccess } from '../middleware/rbac.js';
import {
  createTask,
  listProjectTasks,
  listMyTasks,
  getCalendarTasks,
  getTaskById,
  updateTask,
  updateTaskStatus,
  assignTask,
  deleteTask
} from '../controllers/taskController.js';

const router = express.Router();

router.use(authenticateRequest);

router.get('/tasks/my', listMyTasks);
router.get('/tasks/calendar', getCalendarTasks);

router.post('/projects/:projectId/tasks', requireProjectMember(['owner', 'admin', 'member']), createTask);
router.get('/projects/:projectId/tasks', requireProjectMember(['owner', 'admin', 'member']), listProjectTasks);

router.get('/tasks/:taskId', requireTaskAccess(['owner', 'admin', 'member']), getTaskById);
router.put('/tasks/:taskId', requireTaskAccess(['owner', 'admin', 'member']), updateTask);
router.patch('/tasks/:taskId/status', requireTaskAccess(['owner', 'admin', 'member']), updateTaskStatus);
router.patch('/tasks/:taskId/assign', requireTaskAccess(['owner', 'admin', 'member']), assignTask);
router.delete('/tasks/:taskId', requireTaskAccess(['owner', 'admin', 'member']), deleteTask);

export default router;
