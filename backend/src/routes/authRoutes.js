import express from 'express';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import { authenticateRequest } from '../middleware/auth.js';
import {
  changePassword,
  forgotPassword,
  getMe,
  login,
  logout,
  resetPassword,
  searchUsers,
  signup,
  updateProfile,
  uploadAvatar
} from '../controllers/authController.js';

const router = express.Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many authentication attempts, please wait a few minutes.'
    }
  }
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 2 * 1024 * 1024
  }
});

router.post('/auth/signup', authLimiter, signup);
router.post('/auth/login', authLimiter, login);
router.post('/auth/logout', logout);
router.post('/auth/forgot-password', authLimiter, forgotPassword);
router.post('/auth/reset-password', authLimiter, resetPassword);

router.get('/auth/me', authenticateRequest, getMe);
router.put('/auth/me', authenticateRequest, updateProfile);
router.put('/auth/password', authenticateRequest, changePassword);
router.post('/auth/avatar', authenticateRequest, upload.single('avatar'), uploadAvatar);
router.get('/users/search', authenticateRequest, searchUsers);

export default router;
