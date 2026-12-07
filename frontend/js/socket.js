import { API_BASE_URL } from './config.js';
import { showToast, updateSidebarNotificationBadge } from './ui.js';

let socketInstance = null;
let inMemorySocketToken = null;
const activeProjectRooms = new Set();

export function setSocketToken(token) {
  inMemorySocketToken = token || null;
}

async function ensureSocketIoGlobal() {
  if (window.io) return window.io;
  await new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = `${API_BASE_URL || ''}/socket.io/socket.io.js`;
    script.onload = resolve;
    script.onerror = () => reject(new Error('Socket.IO client failed to load.'));
    document.head.appendChild(script);
  });
  return window.io;
}

export async function connectSocket() {
  if (socketInstance && socketInstance.connected) return socketInstance;

  try {
    const ioClient = await ensureSocketIoGlobal();
    if (!socketInstance) {
      socketInstance = ioClient(API_BASE_URL || undefined, {
        auth: inMemorySocketToken ? { token: inMemorySocketToken } : {},
        withCredentials: true,
        reconnection: true,
        reconnectionAttempts: 10,
        reconnectionDelay: 1000
      });

      socketInstance.on('connect', () => {
        for (const projectId of activeProjectRooms) {
          socketInstance.emit('project:join', { projectId });
        }
      });

      socketInstance.on('notification:new', ({ notification }) => {
        const badge = document.getElementById('sidebar-notif-badge');
        const current = badge && !badge.classList.contains('hidden') ? Number(badge.textContent) || 0 : 0;
        updateSidebarNotificationBadge(current + 1);
        if (notification?.message) {
          showToast(notification.message, 'info');
        }
      });
    } else {
      if (inMemorySocketToken) {
        socketInstance.auth = { token: inMemorySocketToken };
      }
      if (!socketInstance.connected) {
        socketInstance.connect();
      }
    }

    return socketInstance;
  } catch {
    return null;
  }
}

export async function joinProjectRoom(projectId) {
  if (!projectId) return;
  activeProjectRooms.add(projectId);
  const socket = await connectSocket();
  if (socket) {
    socket.emit('project:join', { projectId });
  }
}

export function leaveProjectRoom(projectId) {
  if (!projectId) return;
  activeProjectRooms.delete(projectId);
  if (socketInstance && socketInstance.connected) {
    socketInstance.emit('project:leave', { projectId });
  }
}

export async function onSocketEvent(eventName, handler) {
  const socket = await connectSocket();
  if (!socket) return;
  socket.on(eventName, handler);
}
