import { apiRequest } from './api.js';
import { connectSocket, onSocketEvent } from './socket.js';
import {
  closeModal,
  el,
  formatDate,
  formatDateTime,
  openModal,
  priorityBadgeClass,
  priorityLabel,
  requireAuthenticatedShell,
  setAlert,
  showToast,
  statusBadgeClass,
  statusLabel,
  updateSidebarNotificationBadge
} from './ui.js';

const dashboardAlert = document.getElementById('dashboard-alert');

function renderEmpty(container, message) {
  container.replaceChildren(el('div', 'empty-state', message));
}

function renderInvitations(invitations) {
  const section = document.getElementById('invitations-section');
  const list = document.getElementById('pending-invites-list');

  if (!invitations || invitations.length === 0) {
    section.classList.add('hidden');
    list.replaceChildren();
    return;
  }

  section.classList.remove('hidden');
  const nodes = invitations.map((invite) => {
    const card = el('div', 'invite-card');
    const info = el('div');
    info.appendChild(el('div', 'list-item-title', invite.project?.name || 'Project Invitation'));
    const inviterName = invite.inviter?.full_name || invite.inviter?.username || 'A teammate';
    info.appendChild(
      el('div', 'list-item-sub', `Invited by ${inviterName} as ${invite.role}`)
    );

    const actions = el('div', 'invite-actions');
    const acceptBtn = el('button', 'btn btn-primary btn-sm', 'Accept');
    const rejectBtn = el('button', 'btn btn-secondary btn-sm', 'Reject');

    acceptBtn.addEventListener('click', async () => {
      acceptBtn.disabled = true;
      rejectBtn.disabled = true;
      try {
        await apiRequest(`/api/invitations/${invite.id}/accept`, { method: 'POST' });
        showToast('Invitation accepted!', 'success');
        await loadDashboard();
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
        await loadDashboard();
      } catch (err) {
        showToast(err.message, 'error');
        acceptBtn.disabled = false;
        rejectBtn.disabled = false;
      }
    });

    actions.append(acceptBtn, rejectBtn);
    card.append(info, actions);
    return card;
  });

  list.replaceChildren(...nodes);
}

function renderProjects(projects) {
  const container = document.getElementById('dashboard-projects-list');
  if (!projects || projects.length === 0) {
    renderEmpty(container, 'No projects yet. Create your first project to get started.');
    return;
  }

  const items = projects.map((proj) => {
    const href = `/project-board.html?id=${encodeURIComponent(proj.id)}`;
    const row = el('div', 'list-item');
    row.tabIndex = 0;
    row.dataset.href = href;
    const main = el('div', 'list-item-main');
    const link = el('a', 'list-item-title', proj.name);
    link.href = href;
    main.appendChild(link);
    main.appendChild(
      el(
        'span',
        'list-item-sub',
        `${proj.completed_task_count}/${proj.task_count} tasks done (${proj.completion_percentage}%) · ${proj.member_count} members`
      )
    );

    const badge = el('span', `badge ${statusBadgeClass(proj.status)}`, statusLabel(proj.status));
    row.append(main, badge);
    return row;
  });

  container.replaceChildren(...items);
}

function renderTaskList(container, tasks, emptyMessage) {
  if (!tasks || tasks.length === 0) {
    renderEmpty(container, emptyMessage);
    return;
  }

  const today = new Date().toISOString().slice(0, 10);

  const items = tasks.map((task) => {
    const href = `/task-details.html?id=${encodeURIComponent(task.id)}`;
    const row = el('div', 'list-item');
    row.tabIndex = 0;
    row.dataset.href = href;
    const main = el('div', 'list-item-main');
    const link = el('a', 'list-item-title', task.title);
    link.href = href;
    main.appendChild(link);

    const isOverdue = task.due_date && task.due_date < today && task.status !== 'done';
    const dueLabel = task.due_date ? (isOverdue ? `Overdue (${formatDate(task.due_date)})` : `Due ${formatDate(task.due_date)}`) : 'No due date';
    main.appendChild(
      el('span', 'list-item-sub', `${task.project?.name || 'Project'} · ${statusLabel(task.status)} · ${dueLabel}`)
    );

    const badge = el('span', `badge ${priorityBadgeClass(task.priority)}`, priorityLabel(task.priority));
    row.append(main, badge);
    return row;
  });

  container.replaceChildren(...items);
}

function renderActivity(activities) {
  const container = document.getElementById('dashboard-activity-list');
  if (!activities || activities.length === 0) {
    renderEmpty(container, 'No recent activity across your projects yet.');
    return;
  }

  const items = activities.map((act) => {
    const href = act.taskId ? `/task-details.html?id=${encodeURIComponent(act.taskId)}` : '/projects.html';
    const row = el('div', 'list-item');
    row.tabIndex = 0;
    row.dataset.href = href;
    const main = el('div', 'list-item-main');
    const label =
      act.type === 'comment'
        ? `${act.actorName} commented on "${act.title}"`
        : `${act.actorName} updated "${act.title}" (${statusLabel(act.status)})`;
    const link = el('a', 'list-item-title', label);
    link.href = href;
    main.appendChild(link);
    main.appendChild(el('span', 'list-item-sub', formatDateTime(act.timestamp)));
    row.appendChild(main);
    return row;
  });

  container.replaceChildren(...items);
}

function renderNotifications(notifications) {
  const container = document.getElementById('dashboard-notifications-list');
  if (!notifications || notifications.length === 0) {
    renderEmpty(container, 'No notifications yet.');
    return;
  }

  const items = notifications.map((notif) => {
    const row = el('div', 'list-item');
    const main = el('div', 'list-item-main');
    main.appendChild(el('div', 'list-item-title', notif.message));
    main.appendChild(el('span', 'list-item-sub', formatDateTime(notif.created_at)));
    row.appendChild(main);
    if (!notif.is_read) {
      row.appendChild(el('span', 'badge badge-accent', 'New'));
    }
    return row;
  });

  container.replaceChildren(...items);
}

async function loadDashboard() {
  try {
    const data = await apiRequest('/api/dashboard');

    document.getElementById('stat-projects').textContent = String(data.stats.totalProjects);
    document.getElementById('stat-assigned').textContent = String(data.stats.assignedCount);
    document.getElementById('stat-due-soon').textContent = String(data.stats.dueSoonCount);
    document.getElementById('stat-completed').textContent = String(data.stats.completedCount);
    document.getElementById('stat-pending').textContent = String(data.stats.pendingCount);

    updateSidebarNotificationBadge(data.stats.unreadNotifications);
    renderInvitations(data.pendingInvitations);
    renderProjects(data.projects);
    renderTaskList(document.getElementById('dashboard-assigned-list'), data.assignedTasks, 'No pending tasks assigned to you.');
    renderTaskList(document.getElementById('dashboard-due-list'), data.dueSoonTasks, 'No upcoming or overdue tasks.');
    renderActivity(data.recentActivity);
    renderNotifications(data.notifications);
  } catch (err) {
    setAlert(dashboardAlert, err.message || 'Failed to load dashboard data.');
  }
}

async function initDashboard() {
  const user = await requireAuthenticatedShell('dashboard');
  if (!user) return;

  const welcomeHeading = document.getElementById('welcome-heading');
  if (welcomeHeading) {
    welcomeHeading.textContent = `Welcome back, ${user.full_name}`;
  }

  document.getElementById('new-project-btn')?.addEventListener('click', () => {
    setAlert(document.getElementById('project-modal-error'), '');
    document.getElementById('create-project-form')?.reset();
    openModal('project-modal');
  });

  document.getElementById('create-project-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const errBox = document.getElementById('project-modal-error');
    const submitBtn = document.getElementById('create-project-submit');
    setAlert(errBox, '');

    const name = document.getElementById('proj-name').value.trim();
    const description = document.getElementById('proj-desc').value.trim();
    const start_date = document.getElementById('proj-start').value || null;
    const deadline = document.getElementById('proj-deadline').value || null;

    submitBtn.disabled = true;
    try {
      const { project } = await apiRequest('/api/projects', {
        method: 'POST',
        body: { name, description, start_date, deadline }
      });
      closeModal('project-modal');
      showToast(`Project "${project.name}" created.`, 'success');
      await loadDashboard();
    } catch (err) {
      setAlert(errBox, err.message);
    } finally {
      submitBtn.disabled = false;
    }
  });

  await connectSocket();
  await onSocketEvent('notification:new', () => {
    loadDashboard();
  });

  await loadDashboard();
}

initDashboard();
