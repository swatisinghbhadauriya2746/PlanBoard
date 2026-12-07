import crypto from 'crypto';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootEnvPath = path.resolve(__dirname, '../../../.env');
const backendEnvPath = path.resolve(__dirname, '../../.env');

dotenv.config({ path: backendEnvPath });
dotenv.config({ path: rootEnvPath });

const parsedPort = Number.parseInt(process.env.PORT || '3000', 10);
const nodeEnv = process.env.NODE_ENV || 'development';
const configuredSessionSecret = (process.env.SESSION_SECRET || '').trim();

// A random fallback is convenient locally, but would invalidate every session
// after a production restart. Production deployments must provide a stable secret.
if (nodeEnv === 'production' && configuredSessionSecret.length < 32) {
  throw new Error('SESSION_SECRET must be set to a stable value of at least 32 characters in production.');
}

const fallbackSocketSecret = crypto.randomBytes(32).toString('hex');

export const env = {
  port: Number.isNaN(parsedPort) ? 3000 : parsedPort,
  nodeEnv,
  appUrl: process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || '',
  frontendOrigin: process.env.FRONTEND_ORIGIN || '',
  sqliteDbPath:
    (process.env.SQLITE_DB_PATH || '').trim() ||
    path.resolve(__dirname, '../../data/planboard.db'),
  uploadDir:
    (process.env.UPLOAD_DIR || '').trim() ||
    path.resolve(__dirname, '../../uploads/avatars'),
  sessionSecret: configuredSessionSecret || fallbackSocketSecret
};

export function getAllowedOrigins() {
  const origins = new Set([
    'http://localhost:3000',
    'http://127.0.0.1:3000'
  ]);

  for (const raw of [env.appUrl, env.frontendOrigin]) {
    if (!raw) continue;
    for (const part of raw.split(',')) {
      const trimmed = part.trim().replace(/\/+$/, '');
      if (trimmed && !trimmed.startsWith('MY_')) {
        origins.add(trimmed);
      }
    }
  }

  return Array.from(origins);
}
