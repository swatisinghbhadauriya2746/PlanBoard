import crypto from 'crypto';
import { getDb, nowIso } from '../config/db.js';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';

export const SESSION_COOKIE_NAME = 'pb_session';
const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const actualBuf = crypto.scryptSync(password, salt, 64);
  if (expectedBuf.length !== actualBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, actualBuf);
}

export function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

export function createSession(userId) {
  const db = getDb();
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const sessionId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + SESSION_MAX_AGE_SECONDS * 1000).toISOString();

  db.prepare(
    `INSERT INTO sessions (id, user_id, token_hash, expires_at) VALUES (?, ?, ?, ?)`
  ).run(sessionId, userId, tokenHash, expiresAt);

  return { rawToken, sessionId, expiresAt };
}

export function deleteSessionByHash(tokenHash) {
  if (!tokenHash) return;
  const db = getDb();
  db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(tokenHash);
}

export function createSocketToken(userId) {
  const exp = Date.now() + 12 * 60 * 60 * 1000;
  const payload = `${userId}.${exp}`;
  const sig = crypto.createHmac('sha256', env.sessionSecret).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

export function verifySocketToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [userId, expStr, sigHex] = parts;
  const exp = Number(expStr);
  if (!userId || !Number.isFinite(exp) || exp < Date.now()) return null;

  const expectedSig = crypto
    .createHmac('sha256', env.sessionSecret)
    .update(`${userId}.${expStr}`)
    .digest('hex');

  const sigBuf = Buffer.from(sigHex, 'hex');
  const expectedBuf = Buffer.from(expectedSig, 'hex');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  const db = getDb();
  const user = db
    .prepare(`SELECT id, username, full_name, email, avatar_url, created_at FROM users WHERE id = ?`)
    .get(userId);
  return user || null;
}

export function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  }
  return cookies;
}

function isHttpsRequest(req) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  return Boolean(req.secure || proto === 'https');
}

export function setSessionCookie(req, res, rawToken) {
  const secure = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    `Max-Age=${SESSION_MAX_AGE_SECONDS}`,
    'HttpOnly'
  ];

  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }

  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req, res) {
  const secure = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly'
  ];

  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }

  res.setHeader('Set-Cookie', parts.join('; '));
}

export function verifyUserSessionToken(rawToken) {
  if (!rawToken || typeof rawToken !== 'string') {
    throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
  }

  const db = getDb();
  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(
      `SELECT s.id AS session_id, s.expires_at, u.id, u.username, u.full_name, u.email, u.avatar_url, u.created_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash);

  if (!row) {
    throw new AppError('Invalid or expired session. Please log in again.', 401, 'UNAUTHORIZED');
  }

  if (row.expires_at <= nowIso()) {
    deleteSessionByHash(tokenHash);
    throw new AppError('Session expired. Please log in again.', 401, 'UNAUTHORIZED');
  }

  return {
    sessionId: row.session_id,
    tokenHash,
    user: {
      id: row.id,
      username: row.username,
      full_name: row.full_name,
      email: row.email,
      avatar_url: row.avatar_url,
      created_at: row.created_at
    }
  };
}

function assertCsrfIfCookieAuth(req) {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return;

  if (req.headers['x-requested-with'] === 'PlanBoard') return;

  const origin = req.headers.origin;
  const expectedHost = req.headers['x-forwarded-host'] || req.headers.host;
  if (origin && expectedHost) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === expectedHost) return;
    } catch {
      // fall through
    }
  }

  throw new AppError('CSRF validation failed.', 403, 'CSRF_FORBIDDEN');
}

export function authenticateRequest(req, _res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    let rawToken = '';
    let usingCookie = false;

    if (authHeader.startsWith('Bearer ')) {
      rawToken = authHeader.slice(7).trim();
    } else {
      const cookies = parseCookies(req.headers.cookie);
      if (cookies[SESSION_COOKIE_NAME]) {
        rawToken = cookies[SESSION_COOKIE_NAME];
        usingCookie = true;
      }
    }

    if (!rawToken) {
      throw new AppError('Authentication required.', 401, 'UNAUTHORIZED');
    }

    if (usingCookie) {
      assertCsrfIfCookieAuth(req);
    }

    const { sessionId, tokenHash, user } = verifyUserSessionToken(rawToken);
    req.user = user;
    req.sessionId = sessionId;
    req.sessionTokenHash = tokenHash;
    next();
  } catch (err) {
    next(err);
  }
}
