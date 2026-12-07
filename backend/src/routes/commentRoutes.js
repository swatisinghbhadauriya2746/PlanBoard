import express from 'express';
import { authenticateRequest } from '../middleware/auth.js';
import { requireTaskAccess, requireCommentAccess } from '../middleware/rbac.js';
import {
  listComments,
  createComment,
  updateComment,
  deleteComment
} from '../controllers/commentController.js';

const router = express.Router();

router.use(authenticateRequest);

router.get('/tasks/:taskId/comments', requireTaskAccess(['owner', 'admin', 'member']), listComments);
router.post('/tasks/:taskId/comments', requireTaskAccess(['owner', 'admin', 'member']), createComment);
router.put('/comments/:commentId', requireCommentAccess(), updateComment);
router.delete('/comments/:commentId', requireCommentAccess(), deleteComment);

export default router;
