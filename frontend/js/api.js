import { API_BASE_URL } from './config.js';

export class ApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiRequest(path, options = {}) {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'PlanBoard');

  let body = options.body;
  if (body && !(body instanceof FormData) && typeof body !== 'string') {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(body);
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: options.method || 'GET',
    headers,
    body,
    credentials: 'include'
  });

  const payload = await response.json().catch(() => ({}));

  if (response.status === 401 && !options.skipAuthRedirect) {
    window.location.replace('/login.html');
    throw new ApiError(payload?.error?.message || 'Session expired.', 401, 'UNAUTHORIZED');
  }

  if (!response.ok || payload.success === false) {
    throw new ApiError(
      payload?.error?.message || `Request failed (${response.status})`,
      response.status,
      payload?.error?.code || 'REQUEST_FAILED'
    );
  }

  return payload.data;
}
