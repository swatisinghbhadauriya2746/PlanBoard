import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';

import { getDb } from './config/db.js';
import { env, getAllowedOrigins } from './config/env.js';
import authRoutes from './routes/authRoutes.js';
import projectRoutes from './routes/projectRoutes.js';
import taskRoutes from './routes/taskRoutes.js';
import commentRoutes from './routes/commentRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const frontendDir = path.resolve(__dirname, '../../frontend');

export function createApp() {
  getDb();

  const app = express();
  const allowedOrigins = getAllowedOrigins();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      xFrameOptions: false,
      crossOriginEmbedderPolicy: false
    })
  );

  app.use((req, res, next) => {
    const corsMiddleware = cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (allowedOrigins.includes(origin)) return callback(null, true);
        try {
          const parsed = new URL(origin);
          if (parsed.host === req.headers.host || parsed.hostname.endsWith('.run.app')) {
            return callback(null, true);
          }
        } catch {
          // ignore malformed origin
        }
        return callback(new Error('Origin not allowed by CORS'));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With']
    });
    corsMiddleware(req, res, next);
  });

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 400,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many requests, please try again shortly.'
      }
    }
  });

  app.use('/api', apiLimiter);

  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'planboard-api',
      storage: 'sqlite',
      timestamp: new Date().toISOString()
    });
  });

  app.get('/api/config', (_req, res) => {
    res.json({
      success: true,
      data: {
        configured: true,
        authMode: 'local-session'
      }
    });
  });

  app.use('/api', authRoutes);
  app.use('/api', projectRoutes);
  app.use('/api', taskRoutes);
  app.use('/api', commentRoutes);
  app.use('/api', notificationRoutes);

  app.use('/api', notFoundHandler);

  if (fs.existsSync(env.uploadDir)) {
    app.use('/uploads/avatars', express.static(env.uploadDir));
  }

  if (fs.existsSync(frontendDir)) {
    app.use(express.static(frontendDir));
    app.get('/', (_req, res) => {
      res.sendFile(path.join(frontendDir, 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}
