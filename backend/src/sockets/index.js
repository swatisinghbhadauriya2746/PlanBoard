import { Server } from 'socket.io';
import { getAllowedOrigins } from '../config/env.js';
import {
  parseCookies,
  SESSION_COOKIE_NAME,
  verifySocketToken,
  verifyUserSessionToken
} from '../middleware/auth.js';
import { getAcceptedMembership } from '../middleware/rbac.js';
import { setIO } from '../services/socketService.js';
import { isUuid } from '../utils/errors.js';

export function initSocketServer(httpServer) {
  const allowedOrigins = getAllowedOrigins();

  const io = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (allowedOrigins.includes(origin)) return callback(null, true);
        try {
          const parsed = new URL(origin);
          if (parsed.hostname.endsWith('.run.app')) return callback(null, true);
        } catch {
          // ignore malformed origin
        }
        return callback(new Error('Origin not allowed by CORS'));
      },
      credentials: true
    }
  });

  io.use((socket, next) => {
    try {
      const authToken = socket.handshake.auth?.token;
      if (authToken) {
        const userFromTicket = verifySocketToken(authToken);
        if (userFromTicket) {
          socket.user = userFromTicket;
          return next();
        }
      }

      const cookies = parseCookies(socket.handshake.headers?.cookie);
      const sessionToken = cookies[SESSION_COOKIE_NAME];
      if (sessionToken) {
        const { user } = verifyUserSessionToken(sessionToken);
        socket.user = user;
        return next();
      }

      return next(new Error('Authentication required'));
    } catch {
      return next(new Error('Invalid or expired authentication session'));
    }
  });

  io.on('connection', (socket) => {
    const userId = socket.user.id;
    socket.join(`user:${userId}`);

    socket.on('project:join', ({ projectId } = {}, ack) => {
      try {
        if (!isUuid(projectId)) {
          if (typeof ack === 'function') ack({ ok: false, error: 'Invalid project ID' });
          return;
        }
        const membership = getAcceptedMembership(projectId, userId);
        if (!membership) {
          if (typeof ack === 'function') ack({ ok: false, error: 'Access denied' });
          return;
        }
        socket.join(`project:${projectId}`);
        if (typeof ack === 'function') ack({ ok: true, projectId });
      } catch {
        if (typeof ack === 'function') ack({ ok: false, error: 'Failed to join project room' });
      }
    });

    socket.on('project:leave', ({ projectId } = {}) => {
      if (isUuid(projectId)) {
        socket.leave(`project:${projectId}`);
      }
    });
  });

  setIO(io);
  return io;
}
