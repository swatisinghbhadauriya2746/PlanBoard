import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { getDb, nowIso } from '../config/db.js';
import { env } from '../config/env.js';
import {
  clearSessionCookie,
  createSession,
  createSocketToken,
  deleteSessionByHash,
  hashPassword,
  hashToken,
  parseCookies,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  verifyPassword
} from '../middleware/auth.js';
import { AppError, asyncHandler } from '../utils/errors.js';
import { cleanText, isValidFullName, validateProfilePayload } from '../utils/validators.js';

const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,30}$/;
const FULL_NAME_REGEX = /^[A-Za-z]+(?:\s+[A-Za-z]+)*$/;
const FULL_NAME_ERROR_MSG =
  'Please enter a valid full name using alphabets only. Numbers and special characters are not allowed.';

function sanitizePublicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    full_name: row.full_name,
    email: row.email,
    avatar_url: row.avatar_url || null,
    created_at: row.created_at
  };
}

export const signup = asyncHandler(async (req, res) => {
  const fullName = typeof req.body.full_name === 'string' ? req.body.full_name.trim() : '';
  const username = cleanText(req.body.username, { maxLength: 30 }).toLowerCase();
  const email = cleanText(req.body.email, { maxLength: 160 }).toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const confirmPassword =
    typeof req.body.confirm_password === 'string' ? req.body.confirm_password : password;

  if (
    !fullName ||
    fullName.length > 100 ||
    /[\r\n\t]/.test(fullName) ||
    !FULL_NAME_REGEX.test(fullName)
  ) {
    throw new AppError(FULL_NAME_ERROR_MSG, 400, 'VALIDATION_ERROR');
  }
  if (!USERNAME_REGEX.test(username)) {
    throw new AppError(
      'Username must be 3-30 characters using only letters, numbers, and underscores.',
      400,
      'VALIDATION_ERROR'
    );
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError('Please enter a valid email address.', 400, 'VALIDATION_ERROR');
  }
  if (password.length < 6 || password.length > 128) {
    throw new AppError('Password must be between 6 and 128 characters.', 400, 'VALIDATION_ERROR');
  }
  if (password !== confirmPassword) {
    throw new AppError('Password and confirm password do not match.', 400, 'VALIDATION_ERROR');
  }

  const db = getDb();
  const existingUsername = db
    .prepare(`SELECT id FROM users WHERE lower(username) = lower(?)`)
    .get(username);
  if (existingUsername) {
    throw new AppError('That username is already taken.', 409, 'USERNAME_TAKEN');
  }

  const existingEmail = db
    .prepare(`SELECT id FROM users WHERE lower(email) = lower(?)`)
    .get(email);
  if (existingEmail) {
    throw new AppError('An account with that email already exists.', 409, 'EMAIL_TAKEN');
  }

  const userId = crypto.randomUUID();
  const passwordHash = hashPassword(password);
  const createdAt = nowIso();

  db.prepare(
    `INSERT INTO users (id, username, full_name, email, password_hash, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(userId, username, fullName, email, passwordHash, createdAt);

  const user = sanitizePublicUser(
    db
      .prepare(`SELECT id, username, full_name, email, avatar_url, created_at FROM users WHERE id = ?`)
      .get(userId)
  );

  const { rawToken } = createSession(user.id);
  setSessionCookie(req, res, rawToken);

  res.status(201).json({
    success: true,
    data: {
      user,
      socketToken: createSocketToken(user.id)
    }
  });
});

export const login = asyncHandler(async (req, res) => {
  const identifier = cleanText(req.body.email || req.body.identifier || '', {
    maxLength: 160
  }).toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';

  if (!identifier || !password) {
    throw new AppError('Email/username and password are required.', 400, 'VALIDATION_ERROR');
  }

  const db = getDb();
  const userRow = db
    .prepare(
      `SELECT * FROM users WHERE lower(email) = lower(?) OR lower(username) = lower(?)`
    )
    .get(identifier, identifier);

  if (!userRow || !verifyPassword(password, userRow.password_hash)) {
    throw new AppError('Invalid email/username or password.', 401, 'INVALID_CREDENTIALS');
  }

  const { rawToken } = createSession(userRow.id);
  setSessionCookie(req, res, rawToken);

  const user = sanitizePublicUser(userRow);
  res.json({
    success: true,
    data: {
      user,
      socketToken: createSocketToken(user.id)
    }
  });
});

export const logout = asyncHandler(async (req, res) => {
  const cookies = parseCookies(req.headers.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  if (rawToken) {
    deleteSessionByHash(hashToken(rawToken));
  }
  clearSessionCookie(req, res);

  res.json({
    success: true,
    data: { loggedOut: true }
  });
});

export const forgotPassword = asyncHandler(async (req, res) => {
  const email = cleanText(req.body.email, { maxLength: 160 }).toLowerCase();
  const username = cleanText(req.body.username, { maxLength: 30 }).toLowerCase();

  if (!email || !username) {
    throw new AppError(
      'Enter both your registered email and username to verify your account.',
      400,
      'VALIDATION_ERROR'
    );
  }

  const db = getDb();
  const userRow = db
    .prepare(
      `SELECT id FROM users WHERE lower(email) = lower(?) AND lower(username) = lower(?)`
    )
    .get(email, username);

  if (!userRow) {
    throw new AppError(
      'No account matched that email and username combination.',
      404,
      'NOT_FOUND'
    );
  }

  const rawResetToken = crypto.randomBytes(24).toString('hex');
  const tokenHash = hashToken(rawResetToken);
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

  db.prepare(`DELETE FROM password_resets WHERE user_id = ?`).run(userRow.id);
  db.prepare(
    `INSERT INTO password_resets (id, user_id, token_hash, expires_at)
     VALUES (?, ?, ?, ?)`
  ).run(crypto.randomUUID(), userRow.id, tokenHash, expiresAt);

  res.json({
    success: true,
    data: {
      resetToken: rawResetToken
    }
  });
});

export const resetPassword = asyncHandler(async (req, res) => {
  const token = cleanText(req.body.token, { maxLength: 128 });
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const confirmPassword =
    typeof req.body.confirm_password === 'string' ? req.body.confirm_password : password;

  if (!token) {
    throw new AppError('Password reset token is required.', 400, 'VALIDATION_ERROR');
  }
  if (password.length < 6 || password.length > 128) {
    throw new AppError('Password must be between 6 and 128 characters.', 400, 'VALIDATION_ERROR');
  }
  if (password !== confirmPassword) {
    throw new AppError('Passwords do not match.', 400, 'VALIDATION_ERROR');
  }

  const db = getDb();
  const tokenHash = hashToken(token);
  const resetRow = db
    .prepare(
      `SELECT id, user_id, expires_at, used_at FROM password_resets WHERE token_hash = ?`
    )
    .get(tokenHash);

  if (!resetRow || resetRow.used_at || resetRow.expires_at <= nowIso()) {
    throw new AppError('Reset link or token is invalid or expired.', 400, 'INVALID_TOKEN');
  }

  const newHash = hashPassword(password);
  db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(newHash, resetRow.user_id);
  db.prepare(`UPDATE password_resets SET used_at = ? WHERE id = ?`).run(nowIso(), resetRow.id);
  db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(resetRow.user_id);

  const user = sanitizePublicUser(
    db
      .prepare(`SELECT id, username, full_name, email, avatar_url, created_at FROM users WHERE id = ?`)
      .get(resetRow.user_id)
  );

  const { rawToken } = createSession(user.id);
  setSessionCookie(req, res, rawToken);

  res.json({
    success: true,
    data: {
      user,
      socketToken: createSocketToken(user.id)
    }
  });
});

export const getMe = asyncHandler(async (req, res) => {
  res.json({
    success: true,
    data: {
      user: req.user,
      socketToken: createSocketToken(req.user.id)
    }
  });
});

export const updateProfile = asyncHandler(async (req, res) => {
  const updates = validateProfilePayload(req.body);
  if (Object.keys(updates).length === 0) {
    throw new AppError('No profile fields provided to update.', 400, 'VALIDATION_ERROR');
  }
  if (updates.full_name === undefined && !isValidFullName(req.user.full_name)) {
    throw new AppError(FULL_NAME_ERROR_MSG, 400, 'VALIDATION_ERROR');
  }

  const db = getDb();

  if (updates.username) {
    const existing = db
      .prepare(`SELECT id FROM users WHERE lower(username) = lower(?) AND id != ?`)
      .get(updates.username, req.user.id);
    if (existing) {
      throw new AppError('That username is already taken.', 409, 'USERNAME_TAKEN');
    }
  }

  const fields = [];
  const values = [];
  if (updates.full_name !== undefined) {
    fields.push('full_name = ?');
    values.push(updates.full_name);
  }
  if (updates.username !== undefined) {
    fields.push('username = ?');
    values.push(updates.username);
  }
  values.push(req.user.id);

  db.prepare(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`).run(...values);

  const updated = sanitizePublicUser(
    db
      .prepare(`SELECT id, username, full_name, email, avatar_url, created_at FROM users WHERE id = ?`)
      .get(req.user.id)
  );

  res.json({
    success: true,
    data: {
      user: updated
    }
  });
});

export const changePassword = asyncHandler(async (req, res) => {
  const currentPassword =
    typeof req.body.current_password === 'string' ? req.body.current_password : '';
  const newPassword = typeof req.body.new_password === 'string' ? req.body.new_password : '';
  const confirmPassword =
    typeof req.body.confirm_password === 'string' ? req.body.confirm_password : newPassword;

  if (!currentPassword) {
    throw new AppError('Current password is required.', 400, 'VALIDATION_ERROR');
  }
  if (newPassword.length < 6 || newPassword.length > 128) {
    throw new AppError('New password must be between 6 and 128 characters.', 400, 'VALIDATION_ERROR');
  }
  if (newPassword !== confirmPassword) {
    throw new AppError('New password and confirmation do not match.', 400, 'VALIDATION_ERROR');
  }

  const db = getDb();
  const userRow = db.prepare(`SELECT password_hash FROM users WHERE id = ?`).get(req.user.id);
  if (!userRow || !verifyPassword(currentPassword, userRow.password_hash)) {
    throw new AppError('Current password is incorrect.', 401, 'INVALID_CREDENTIALS');
  }

  const newHash = hashPassword(newPassword);
  db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(newHash, req.user.id);

  res.json({
    success: true,
    data: { updated: true }
  });
});

export const uploadAvatar = asyncHandler(async (req, res) => {
  if (!req.file) {
    throw new AppError('Please choose an image file to upload.', 400, 'VALIDATION_ERROR');
  }

  const extMap = {
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/gif': '.gif'
  };

  const ext = extMap[req.file.mimetype];
  if (!ext) {
    throw new AppError('Only JPEG, PNG, WebP, and GIF images are allowed.', 400, 'VALIDATION_ERROR');
  }

  if (!fs.existsSync(env.uploadDir)) {
    fs.mkdirSync(env.uploadDir, { recursive: true });
  }

  const baseDir = path.resolve(env.uploadDir);
  const safeFilename = `${req.user.id}-${Date.now()}${ext}`;
  const targetPath = path.resolve(baseDir, safeFilename);

  if (!targetPath.startsWith(baseDir + path.sep)) {
    throw new AppError('Invalid upload path.', 400, 'INVALID_PATH');
  }

  fs.writeFileSync(targetPath, req.file.buffer);
  const avatarUrl = `/uploads/avatars/${safeFilename}`;

  const db = getDb();
  db.prepare(`UPDATE users SET avatar_url = ? WHERE id = ?`).run(avatarUrl, req.user.id);

  const updated = sanitizePublicUser(
    db
      .prepare(`SELECT id, username, full_name, email, avatar_url, created_at FROM users WHERE id = ?`)
      .get(req.user.id)
  );

  res.json({
    success: true,
    data: {
      user: updated
    }
  });
});

export const searchUsers = asyncHandler(async (req, res) => {
  const query = cleanText(req.query.q || '', { maxLength: 80 });
  if (query.length < 2) {
    return res.json({
      success: true,
      data: { users: [] }
    });
  }

  const escaped = query.replace(/[\\%_]/g, '\\$&');
  const pattern = `%${escaped}%`;

  const db = getDb();
  const users = db
    .prepare(
      `SELECT id, username, full_name, email, avatar_url
       FROM users
       WHERE id != ?
         AND (username LIKE ? ESCAPE '\\' OR email LIKE ? ESCAPE '\\' OR full_name LIKE ? ESCAPE '\\')
       ORDER BY full_name ASC
       LIMIT 10`
    )
    .all(req.user.id, pattern, pattern, pattern);

  res.json({
    success: true,
    data: { users }
  });
});
