import { apiRequest } from './api.js';
import { connectSocket, onSocketEvent } from './socket.js';
import {
  el,
  formatDateTime,
  requireAuthenticatedShell,
  setAlert,
  showToast,
  updateSidebarNotificationBadge
} from './ui.js';

let notifications = [];

function renderInvitations(invitations) {
  const card = document.getElementById('notif-invites-card');
  const list = document.getElementById('notif-invites-list');

  if (!invitations || invitations.length === 0) {
    card.classList.add('hidden');
    list.replaceChildren();
    return;
  }

  card.classList.remove('hidden');
  const items = invitations.map((invite) => {
    const row = el('div', 'invite-card');
    const info = el('div');
    info.appendChild(el('div', 'list-item-title', invite.project?.name || 'Project'));
    const inviter = invite.inviter?.full_name || invite.inviter?.username || 'A teammate';
    info.appendChild(el('div', 'list-item-sub', `Invited by ${inviter} as ${invite.role}`));

    const actions = el('div', 'invite-actions');
    const acceptBtn = el('button', 'btn btn-primary btn-sm', 'Accept');
    const rejectBtn = el('button', 'btn btn-secondary btn-sm', 'Reject');

    acceptBtn.addEventListener('click', async () => {
      acceptBtn.disabled = true;
      rejectBtn.disabled = true;
      try {
        await apiRequest(`/api/invitations/${invite.id}/accept`, { method: 'POST' });
        showToast('Invitation accepted.', 'success');
        await loadAll();
      } catch (err) {
        showToast(err.message, 'error');
        acceptBtn.disabled = false;
        rejectBtn.disabled = false;
      }
    });

    rejectBtn.addEventListener('click', async () => {
      acceptBtn.disabled = true;
      rejectBtn.disabled = true;
      try {
        await apiRequest(`/api/invitations/${invite.id}/reject`, { method: 'POST' });
        showToast('Invitation declined.', 'info');
        await loadAll();
      } catch (err) {
        showToast(err.message, 'error');
        acceptBtn.disabled = false;
        rejectBtn.disabled = false;
      }
    });

    actions.append(acceptBtn, rejectBtn);
    row.append(info, actions);
    return row;
  });

  list.replaceChildren(...items);
}

function renderNotifications() {
  const list = document.getElementById('notifications-list');
  const filter = document.getElementById('notif-filter-select')?.value || 'all';
  const unreadTotal = notifications.filter((n) => !n.is_read).length;

  document.getElementById('unread-total').textContent = String(unreadTotal);
  updateSidebarNotificationBadge(unreadTotal);

  const visible = filter === 'unread' ? notifications.filter((n) => !n.is_read) : notifications;

  if (visible.length === 0) {
    list.replaceChildren(el('div', 'empty-state', 'No notifications to display.'));
    return;
  }

  const rows = visible.map((notif) => {
    const row = el('div', 'list-item');
    const main = el('div', 'list-item-main');

    const title = el('div', 'list-item-title', notif.message);
    if (!notif.is_read) {
      title.style.color = 'var(--accent)';
    }
    main.appendChild(title);

    const meta = el('div', '');
    meta.style.display = 'flex';
    meta.style.gap = '12px';
    meta.style.alignItems = 'center';
    meta.appendChild(el('span', 'list-item-sub', formatDateTime(notif.created_at)));

    if (notif.task_id) {
      const href = `/task-details.html?id=${encodeURIComponent(notif.task_id)}`;
      row.tabIndex = 0;
      row.dataset.href = href;
      const link = el('a', 'list-item-sub', 'Open Task');
      link.href = href;
      meta.appendChild(link);
    } else if (notif.project_id) {
      const href = `/project-board.html?id=${encodeURIComponent(notif.project_id)}`;
      row.tabIndex = 0;
      row.dataset.href = href;
      const link = el('a', 'list-item-sub', 'Open Project');
      link.href = href;
      meta.appendChild(link);
    }

    main.appendChild(meta);
    row.appendChild(main);

    if (!notif.is_read) {
      const readBtn = el('button', 'btn btn-secondary btn-sm', 'Mark Read');
      readBtn.addEventListener('click', async () => {
        readBtn.disabled = true;
        try {
          await apiRequest(`/api/notifications/${notif.id}/read`, { method: 'PATCH' });
          notif.is_read = true;
          renderNotifications();
        } catch (err) {
          showToast(err.message, 'error');
          readBtn.disabled = false;
        }
      });
      row.appendChild(readBtn);
    } else {
      row.appendChild(el('span', 'badge badge-neutral', 'Read'));
    }

    return row;
  });

  list.replaceChildren(...rows);
}

async function loadAll() {
  try {
    const [notifData, inviteData] = await Promise.all([
      apiRequest('/api/notifications'),
      apiRequest('/api/invitations')
    ]);
    notifications = notifData.notifications || [];
    renderInvitations(inviteData.invitations || []);
    renderNotifications();
  } catch (err) {
    setAlert(document.getElementById('notifications-alert'), err.message);
  }
}

async function initNotificationsPage() {
  const user = await requireAuthenticatedShell('notifications');
  if (!user) return;

  document.getElementById('notif-filter-select')?.addEventListener('change', renderNotifications);

  const markAllBtn = document.getElementById('mark-all-read-btn');
  markAllBtn?.addEventListener('click', async () => {
    markAllBtn.disabled = true;
    try {
      await apiRequest('/api/notifications/read-all', { method: 'PATCH' });
      notifications = notifications.map((n) => ({ ...n, is_read: true }));
      renderNotifications();
      showToast('All notifications marked as read.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      markAllBtn.disabled = false;
    }
  });

  await connectSocket();
  await onSocketEvent('notification:new', ({ notification }) => {
    if (notification && !notifications.some((n) => n.id === notification.id)) {
      notifications.unshift(notification);
      renderNotifications();
    }
  });

  await loadAll();
}

initNotificationsPage();
