import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';

export function notFoundHandler(req, res) {
  res.status(404).json({
    success: false,
    error: {
      code: 'NOT_FOUND',
      message: `Route ${req.method} ${req.originalUrl} not found.`
    }
  });
}

export function errorHandler(err, _req, res, _next) {
  const isAppError = err instanceof AppError;
  const statusCode = isAppError ? err.statusCode : (err.status || 500);
  const code = isAppError ? err.code : 'INTERNAL_ERROR';

  if (statusCode >= 500 && env.nodeEnv !== 'test') {
    console.error('[Server Error]', err?.message || err);
  }

  const message =
    statusCode >= 500 && env.nodeEnv === 'production'
      ? 'An unexpected server error occurred.'
      : err?.message || 'Request failed.';

  res.status(statusCode).json({
    success: false,
    error: {
      code,
      message
    }
  });
}
