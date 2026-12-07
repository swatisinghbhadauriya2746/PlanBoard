import { apiRequest } from './api.js';
import { connectSocket } from './socket.js';
import {
  closeModal,
  confirmDialog,
  el,
  formatDate,
  openModal,
  priorityBadgeClass,
  priorityLabel,
  requireAuthenticatedShell,
  setAlert,
  showToast,
  statusBadgeClass,
  statusLabel
} from './ui.js';

let allProjects = [];
let myTasks = [];

function getActiveTabFromUrl() {
  const params = new URLSearchParams(window.location.search);
  return params.get('tab') === 'my-tasks' ? 'my-tasks' : 'projects';
}

function switchTab(tab) {
  const isMyTasks = tab === 'my-tasks';
  document.getElementById('tab-projects-btn')?.classList.toggle('active', !isMyTasks);
  document.getElementById('tab-my-tasks-btn')?.classList.toggle('active', isMyTasks);
  document.getElementById('projects-view')?.classList.toggle('hidden', isMyTasks);
  document.getElementById('my-tasks-view')?.classList.toggle('hidden', !isMyTasks);
  document.getElementById('page-heading').textContent = isMyTasks ? 'My Tasks' : 'My Projects';

  document.querySelectorAll('.sidebar-nav .nav-link').forEach((link) => {
    link.classList.toggle('active', link.dataset.nav === (isMyTasks ? 'my-tasks' : 'projects'));
  });
}

function openCreateModal() {
  document.getElementById('project-modal-title').textContent = 'Create New Project';
  document.getElementById('edit-project-id').value = '';
  document.getElementById('project-form').reset();
  document.getElementById('proj-status-group').classList.add('hidden');
  setAlert(document.getElementById('project-modal-error'), '');
  openModal('project-modal');
}

function openEditModal(project) {
  document.getElementById('project-modal-title').textContent = 'Edit Project';
  document.getElementById('edit-project-id').value = project.id;
  document.getElementById('proj-name').value = project.name || '';
  document.getElementById('proj-desc').value = project.description || '';
  document.getElementById('proj-start').value = project.start_date || '';
  document.getElementById('proj-deadline').value = project.deadline || '';
  document.getElementById('proj-status').value = project.status || 'active';
  document.getElementById('proj-status-group').classList.remove('hidden');
  setAlert(document.getElementById('project-modal-error'), '');
  openModal('project-modal');
}

function renderPendingInvitations(invitations) {
  const card = document.getElementById('projects-invites-card');
  const list = document.getElementById('projects-invites-list');

  if (!invitations || invitations.length === 0) {
    card.classList.add('hidden');
    list.replaceChildren();
    return;
  }

  card.classList.remove('hidden');
  const rows = invitations.map((invite) => {
    const item = el('div', 'invite-card');
    const info = el('div');
    info.appendChild(el('div', 'list-item-title', invite.project?.name || 'Project'));
    const inviter = invite.inviter?.full_name || invite.inviter?.username || 'A teammate';
    info.appendChild(el('div', 'list-item-sub', `Invited by ${inviter} · Role: ${invite.role}`));

    const actions = el('div', 'invite-actions');
    const acceptBtn = el('button', 'btn btn-primary btn-sm', 'Accept');
    const rejectBtn = el('button', 'btn btn-secondary btn-sm', 'Reject');

    acceptBtn.addEventListener('click', async () => {
      acceptBtn.disabled = true;
      rejectBtn.disabled = true;
      try {
        await apiRequest(`/api/invitations/${invite.id}/accept`, { method: 'POST' });
        showToast('Joined project!', 'success');
        await loadProjects();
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
        await loadProjects();
      } catch (err) {
        showToast(err.message, 'error');
        acceptBtn.disabled = false;
        rejectBtn.disabled = false;
      }
    });

    actions.append(acceptBtn, rejectBtn);
    item.append(info, actions);
    return item;
  });

  list.replaceChildren(...rows);
}

function renderProjectsGrid() {
  const grid = document.getElementById('projects-grid');
  const search = (document.getElementById('project-search-input')?.value || '').trim().toLowerCase();
  const statusFilter = document.getElementById('project-status-filter')?.value || '';

  const filtered = allProjects.filter((p) => {
    if (statusFilter && p.status !== statusFilter) return false;
    if (search && !p.name.toLowerCase().includes(search) && !(p.description || '').toLowerCase().includes(search)) {
      return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    grid.replaceChildren(
      el('div', 'card empty-state', 'No matching projects found. Click "+ New Project" to create one.')
    );
    return;
  }

  const cards = filtered.map((proj) => {
    const boardHref = `/project-board.html?id=${encodeURIComponent(proj.id)}`;
    const card = el('article', 'project-card');
    card.tabIndex = 0;
    card.dataset.href = boardHref;

    const top = el('div', 'project-card-top');
    const titleWrap = el('div');
    const titleLink = el('a', 'project-card-title', proj.name);
    titleLink.href = boardHref;
    titleWrap.appendChild(titleLink);
    top.appendChild(titleWrap);
    top.appendChild(el('span', `badge ${statusBadgeClass(proj.status)}`, statusLabel(proj.status)));

    const desc = el('p', 'project-card-desc', proj.description || 'No project description provided.');

    const progressWrap = el('div');
    const track = el('div', 'progress-track');
    const fill = el('div', 'progress-fill');
    fill.style.width = `${proj.completion_percentage}%`;
    track.appendChild(fill);
    progressWrap.appendChild(track);

    const meta1 = el('div', 'project-meta-row');
    meta1.appendChild(el('span', '', `${proj.completed_task_count}/${proj.task_count} tasks (${proj.completion_percentage}%)`));
    meta1.appendChild(el('span', '', `${proj.member_count} members · ${proj.my_role}`));

    const meta2 = el('div', 'project-meta-row');
    meta2.appendChild(el('span', '', proj.deadline ? `Deadline: ${formatDate(proj.deadline)}` : 'No deadline'));
    meta2.appendChild(el('span', '', `Owner: ${proj.owner?.full_name || 'Owner'}`));

    const actions = el('div', 'project-card-actions');
    const openBtn = el('a', 'btn btn-primary btn-sm', 'Open Board');
    openBtn.href = `/project-board.html?id=${encodeURIComponent(proj.id)}`;
    actions.appendChild(openBtn);

    const btnGroup = el('div', '');
    btnGroup.style.display = 'flex';
    btnGroup.style.gap = '6px';

    if (proj.my_role === 'owner' || proj.my_role === 'admin') {
      const editBtn = el('button', 'btn btn-secondary btn-sm', 'Edit');
      editBtn.addEventListener('click', () => openEditModal(proj));
      btnGroup.appendChild(editBtn);
    }

    if (proj.my_role === 'owner') {
      const deleteBtn = el('button', 'btn btn-ghost btn-sm text-danger', 'Delete');
      deleteBtn.addEventListener('click', async () => {
        const ok = await confirmDialog({
          title: 'Delete Project',
          message: `Are you sure you want to permanently delete "${proj.name}" and all its tasks?`,
          confirmText: 'Delete Project'
        });
        if (!ok) return;
        try {
          await apiRequest(`/api/projects/${proj.id}`, { method: 'DELETE' });
          showToast('Project deleted.', 'success');
          await loadProjects();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
      btnGroup.appendChild(deleteBtn);
    }

    actions.appendChild(btnGroup);
    card.append(top, desc, progressWrap, meta1, meta2, actions);
    return card;
  });

  grid.replaceChildren(...cards);
}

function renderMyTasksTable() {
  const tbody = document.getElementById('my-tasks-tbody');
  const emptyBox = document.getElementById('my-tasks-empty');
  const statusFilter = document.getElementById('mytask-status-filter')?.value || '';
  const priorityFilter = document.getElementById('mytask-priority-filter')?.value || '';

  const filtered = myTasks.filter((t) => {
    if (statusFilter && t.status !== statusFilter) return false;
    if (priorityFilter && t.priority !== priorityFilter) return false;
    return true;
  });

  if (filtered.length === 0) {
    tbody.replaceChildren();
    emptyBox.classList.remove('hidden');
    return;
  }

  emptyBox.classList.add('hidden');
  const rows = filtered.map((task) => {
    const tr = document.createElement('tr');

    const titleTd = document.createElement('td');
    const titleLink = el('a', '', task.title);
    titleLink.href = `/task-details.html?id=${encodeURIComponent(task.id)}`;
    titleLink.style.fontWeight = '600';
    titleTd.appendChild(titleLink);

    const projTd = document.createElement('td');
    const projLink = el('a', 'text-secondary', task.project?.name || 'Project');
    projLink.href = `/project-board.html?id=${encodeURIComponent(task.project_id)}`;
    projTd.appendChild(projLink);

    const prioTd = document.createElement('td');
    prioTd.appendChild(el('span', `badge ${priorityBadgeClass(task.priority)}`, priorityLabel(task.priority)));

    const statusTd = document.createElement('td');
    const statusSelect = el('select', 'task-quick-move');
    [
      { value: 'todo', label: 'To Do' },
      { value: 'in_progress', label: 'In Progress' },
      { value: 'done', label: 'Done' }
    ].forEach((opt) => {
      const o = document.createElement('option');
      o.value = opt.value;
      o.textContent = opt.label;
      if (task.status === opt.value) o.selected = true;
      statusSelect.appendChild(o);
    });
    statusSelect.addEventListener('change', async () => {
      try {
        await apiRequest(`/api/tasks/${task.id}/status`, {
          method: 'PATCH',
          body: { status: statusSelect.value, position: 0 }
        });
        task.status = statusSelect.value;
        showToast('Task status updated.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
        statusSelect.value = task.status;
      }
    });
    statusTd.appendChild(statusSelect);

    const dueTd = el('td', '', task.due_date ? formatDate(task.due_date) : 'No due date');

    const actionTd = document.createElement('td');
    const detailsLink = el('a', 'btn btn-secondary btn-sm', 'Details');
    detailsLink.href = `/task-details.html?id=${encodeURIComponent(task.id)}`;
    actionTd.appendChild(detailsLink);

    tr.append(titleTd, projTd, prioTd, statusTd, dueTd, actionTd);
    return tr;
  });

  tbody.replaceChildren(...rows);
}

async function loadProjects() {
  try {
    const data = await apiRequest('/api/projects');
    allProjects = data.projects || [];
    renderPendingInvitations(data.pendingInvitations || []);
    renderProjectsGrid();
  } catch (err) {
    setAlert(document.getElementById('projects-alert'), err.message);
  }
}

async function loadMyTasks() {
  try {
    const data = await apiRequest('/api/tasks/my');
    myTasks = data.tasks || [];
    renderMyTasksTable();
  } catch (err) {
    setAlert(document.getElementById('projects-alert'), err.message);
  }
}

async function initProjectsPage() {
  const user = await requireAuthenticatedShell(getActiveTabFromUrl() === 'my-tasks' ? 'my-tasks' : 'projects');
  if (!user) return;

  switchTab(getActiveTabFromUrl());

  document.getElementById('tab-projects-btn')?.addEventListener('click', () => {
    switchTab('projects');
  });
  document.getElementById('tab-my-tasks-btn')?.addEventListener('click', () => {
    switchTab('my-tasks');
    loadMyTasks();
  });

  document.getElementById('new-project-btn')?.addEventListener('click', openCreateModal);
  document.getElementById('project-search-input')?.addEventListener('input', renderProjectsGrid);
  document.getElementById('project-status-filter')?.addEventListener('change', renderProjectsGrid);
  document.getElementById('mytask-status-filter')?.addEventListener('change', renderMyTasksTable);
  document.getElementById('mytask-priority-filter')?.addEventListener('change', renderMyTasksTable);

  document.getElementById('project-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const errBox = document.getElementById('project-modal-error');
    const submitBtn = document.getElementById('project-submit-btn');
    setAlert(errBox, '');

    const editId = document.getElementById('edit-project-id').value;
    const body = {
      name: document.getElementById('proj-name').value.trim(),
      description: document.getElementById('proj-desc').value.trim(),
      start_date: document.getElementById('proj-start').value || null,
      deadline: document.getElementById('proj-deadline').value || null
    };

    if (editId) {
      body.status = document.getElementById('proj-status').value;
    }

    submitBtn.disabled = true;
    try {
      if (editId) {
        await apiRequest(`/api/projects/${editId}`, { method: 'PUT', body });
        showToast('Project updated.', 'success');
      } else {
        await apiRequest('/api/projects', { method: 'POST', body });
        showToast('Project created.', 'success');
      }
      closeModal('project-modal');
      await loadProjects();
    } catch (err) {
      setAlert(errBox, err.message);
    } finally {
      submitBtn.disabled = false;
    }
  });

  await connectSocket();
  await Promise.all([loadProjects(), loadMyTasks()]);
}

initProjectsPage();
