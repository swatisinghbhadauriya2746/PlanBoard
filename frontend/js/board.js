import { apiRequest } from './api.js';
import { initMembersManager } from './members.js';
import { joinProjectRoom, onSocketEvent } from './socket.js';
import {
  closeModal,
  confirmDialog,
  createAvatarElement,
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

const params = new URLSearchParams(window.location.search);
const projectId = params.get('id');

let currentUser = null;
let currentProject = null;
let myRole = 'member';
let allTasks = [];
let acceptedMembers = [];
let draggedTaskId = null;

function updateHeaderAndProgress() {
  if (!currentProject) return;

  document.getElementById('board-topbar-title').textContent = currentProject.name;
  document.getElementById('project-title').textContent = currentProject.name;
  document.getElementById('project-description').textContent =
    currentProject.description || 'No description added.';

  const statusBadge = document.getElementById('project-status-badge');
  statusBadge.textContent = statusLabel(currentProject.status);
  statusBadge.className = `badge ${statusBadgeClass(currentProject.status)}`;

  const roleBadge = document.getElementById('my-role-badge');
  roleBadge.textContent = myRole;

  const canEditProject = myRole === 'owner' || myRole === 'admin';
  document.getElementById('edit-project-btn')?.classList.toggle('hidden', !canEditProject);

  const startStr = currentProject.start_date ? formatDate(currentProject.start_date) : 'N/A';
  const deadStr = currentProject.deadline ? formatDate(currentProject.deadline) : 'No deadline';
  document.getElementById('project-dates-label').textContent = `Start: ${startStr} · Deadline: ${deadStr}`;

  const total = allTasks.length;
  const done = allTasks.filter((t) => t.status === 'done').length;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;

  document.getElementById('project-progress-label').textContent = `${done}/${total} tasks done (${pct}%)`;
  document.getElementById('project-progress-bar').style.width = `${pct}%`;
}

function populateAssigneeSelects() {
  const modalSelect = document.getElementById('task-assignee');
  const filterSelect = document.getElementById('task-assignee-filter');

  if (modalSelect) {
    const prev = modalSelect.value;
    modalSelect.replaceChildren(new Option('Unassigned', ''));
    acceptedMembers.forEach((m) => {
      const name = m.profile?.full_name || m.profile?.username || 'Member';
      modalSelect.appendChild(new Option(`${name} (@${m.profile?.username || 'user'})`, m.user_id));
    });
    modalSelect.value = prev;
  }

  if (filterSelect) {
    const prev = filterSelect.value;
    filterSelect.replaceChildren(
      new Option('All Assignees', ''),
      new Option('Assigned to Me', 'me'),
      new Option('Unassigned', 'unassigned')
    );
    acceptedMembers.forEach((m) => {
      const name = m.profile?.full_name || m.profile?.username || 'Member';
      filterSelect.appendChild(new Option(name, m.user_id));
    });
    filterSelect.value = prev;
  }
}

function getFilteredSortedTasks() {
  const search = (document.getElementById('task-search-input')?.value || '').trim().toLowerCase();
  const priorityFilter = document.getElementById('task-priority-filter')?.value || '';
  const assigneeFilter = document.getElementById('task-assignee-filter')?.value || '';
  const sortBy = document.getElementById('task-sort-select')?.value || 'position';

  const filtered = allTasks.filter((t) => {
    if (priorityFilter && t.priority !== priorityFilter) return false;
    if (assigneeFilter === 'me' && t.assigned_to !== currentUser.id) return false;
    if (assigneeFilter === 'unassigned' && t.assigned_to) return false;
    if (
      assigneeFilter &&
      assigneeFilter !== 'me' &&
      assigneeFilter !== 'unassigned' &&
      t.assigned_to !== assigneeFilter
    ) {
      return false;
    }
    if (search) {
      const matchTitle = t.title.toLowerCase().includes(search);
      const matchDesc = (t.description || '').toLowerCase().includes(search);
      if (!matchTitle && !matchDesc) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    if (sortBy === 'due_date') {
      if (!a.due_date && !b.due_date) return 0;
      if (!a.due_date) return 1;
      if (!b.due_date) return -1;
      return a.due_date.localeCompare(b.due_date);
    }
    if (sortBy === 'created_at') {
      return new Date(b.created_at) - new Date(a.created_at);
    }
    return (a.position || 0) - (b.position || 0);
  });

  return filtered;
}

async function moveTaskToColumn(taskId, targetStatus, position = 0) {
  const task = allTasks.find((t) => t.id === taskId);
  if (!task) return;

  const prevStatus = task.status;
  const prevPosition = task.position;

  task.status = targetStatus;
  task.position = position;
  renderBoard();

  try {
    const { task: updated } = await apiRequest(`/api/tasks/${taskId}/status`, {
      method: 'PATCH',
      body: { status: targetStatus, position }
    });
    upsertTaskLocal(updated);
  } catch (err) {
    task.status = prevStatus;
    task.position = prevPosition;
    renderBoard();
    showToast(err.message || 'Failed to move task.', 'error');
  }
}

function buildTaskCard(task) {
  const card = el('article', 'task-card');
  card.draggable = true;
  card.tabIndex = 0;
  card.dataset.taskId = task.id;
  card.dataset.href = `/task-details.html?id=${encodeURIComponent(task.id)}`;

  card.addEventListener('dragstart', (event) => {
    draggedTaskId = task.id;
    card.classList.add('dragging');
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', task.id);
    }
  });

  card.addEventListener('dragend', () => {
    draggedTaskId = null;
    card.classList.remove('dragging');
    document.querySelectorAll('.kanban-column').forEach((c) => c.classList.remove('drag-over'));
  });

  const top = el('div', 'task-card-top');
  top.appendChild(el('span', `badge ${priorityBadgeClass(task.priority)}`, priorityLabel(task.priority)));

  const actionGroup = el('div', 'task-card-actions');

  const editBtn = el('button', 'btn btn-ghost btn-sm', 'Edit');
  editBtn.type = 'button';
  editBtn.addEventListener('click', () => openTaskModal(task.status, task));
  actionGroup.appendChild(editBtn);

  if (task.created_by === currentUser.id || myRole === 'owner' || myRole === 'admin') {
    const delBtn = el('button', 'btn btn-ghost btn-sm text-danger', 'Del');
    delBtn.type = 'button';
    delBtn.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'Delete Task',
        message: `Delete task "${task.title}"?`,
        confirmText: 'Delete'
      });
      if (!ok) return;
      try {
        await apiRequest(`/api/tasks/${task.id}`, { method: 'DELETE' });
        allTasks = allTasks.filter((t) => t.id !== task.id);
        renderBoard();
        showToast('Task deleted.', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
    actionGroup.appendChild(delBtn);
  }

  top.appendChild(actionGroup);

  const titleLink = el('a', 'task-card-title', task.title);
  titleLink.href = `/task-details.html?id=${encodeURIComponent(task.id)}`;

  const meta = el('div', 'task-card-meta');
  const today = new Date().toISOString().slice(0, 10);
  const isOverdue = task.due_date && task.due_date < today && task.status !== 'done';
  const dueSpan = el(
    'span',
    isOverdue ? 'text-danger' : '',
    task.due_date ? `${isOverdue ? 'Overdue: ' : 'Due: '}${formatDate(task.due_date)}` : 'No due date'
  );
  const commentSpan = el('span', '', `${task.comment_count || 0} comments`);
  meta.append(dueSpan, commentSpan);

  const footer = el('div', 'task-card-footer');
  const assigneeWrap = el('div', '');
  assigneeWrap.style.display = 'flex';
  assigneeWrap.style.alignItems = 'center';
  assigneeWrap.style.gap = '6px';
  if (task.assignee) {
    assigneeWrap.appendChild(createAvatarElement(task.assignee, 'avatar-sm'));
    assigneeWrap.appendChild(el('span', 'list-item-sub', task.assignee.full_name));
  } else {
    assigneeWrap.appendChild(el('span', 'list-item-sub', 'Unassigned'));
  }

  const quickSelect = el('select', 'task-quick-move');
  quickSelect.setAttribute('aria-label', 'Move task status');
  [
    { value: 'todo', label: 'To Do' },
    { value: 'in_progress', label: 'In Progress' },
    { value: 'done', label: 'Done' }
  ].forEach((opt) => {
    const o = document.createElement('option');
    o.value = opt.value;
    o.textContent = opt.label;
    if (task.status === opt.value) o.selected = true;
    quickSelect.appendChild(o);
  });
  quickSelect.addEventListener('change', () => {
    moveTaskToColumn(task.id, quickSelect.value, 0);
  });

  footer.append(assigneeWrap, quickSelect);
  card.append(top, titleLink, meta, footer);
  return card;
}

function renderBoard() {
  updateHeaderAndProgress();
  const visibleTasks = getFilteredSortedTasks();

  ['todo', 'in_progress', 'done'].forEach((status) => {
    const listEl = document.getElementById(`col-${status}`);
    const countEl = document.getElementById(`count-${status}`);
    const colTasks = visibleTasks.filter((t) => t.status === status);

    if (countEl) countEl.textContent = String(colTasks.length);
    if (!listEl) return;

    if (colTasks.length === 0) {
      const empty = el('div', 'empty-state', 'No tasks here.');
      empty.style.padding = '20px 10px';
      listEl.replaceChildren(empty);
    } else {
      listEl.replaceChildren(...colTasks.map(buildTaskCard));
    }
  });
}

function setupDragAndDrop() {
  document.querySelectorAll('.kanban-column').forEach((column) => {
    const targetStatus = column.dataset.status;

    column.addEventListener('dragover', (event) => {
      event.preventDefault();
      column.classList.add('drag-over');
    });

    column.addEventListener('dragleave', (event) => {
      if (!column.contains(event.relatedTarget)) {
        column.classList.remove('drag-over');
      }
    });

    column.addEventListener('drop', async (event) => {
      event.preventDefault();
      column.classList.remove('drag-over');

      const taskId = draggedTaskId || event.dataTransfer?.getData('text/plain');
      if (!taskId || !targetStatus) return;

      const listEl = column.querySelector('.kanban-task-list');
      const cards = listEl ? Array.from(listEl.querySelectorAll('.task-card')) : [];
      let insertIndex = cards.length;

      for (let i = 0; i < cards.length; i += 1) {
        const rect = cards[i].getBoundingClientRect();
        if (event.clientY < rect.top + rect.height / 2) {
          insertIndex = i;
          break;
        }
      }

      await moveTaskToColumn(taskId, targetStatus, insertIndex);
    });
  });
}

function openTaskModal(defaultStatus = 'todo', taskToEdit = null) {
  setAlert(document.getElementById('task-modal-error'), '');
  document.getElementById('task-modal-title').textContent = taskToEdit ? 'Edit Task' : 'Create Task';
  document.getElementById('task-edit-id').value = taskToEdit?.id || '';
  document.getElementById('task-title').value = taskToEdit?.title || '';
  document.getElementById('task-description').value = taskToEdit?.description || '';
  document.getElementById('task-status').value = taskToEdit?.status || defaultStatus;
  document.getElementById('task-priority').value = taskToEdit?.priority || 'medium';
  document.getElementById('task-assignee').value = taskToEdit?.assigned_to || '';
  document.getElementById('task-start-date').value = taskToEdit?.start_date || '';
  document.getElementById('task-due-date').value = taskToEdit?.due_date || '';
  openModal('task-modal');
}

function upsertTaskLocal(task) {
  if (!task || task.project_id !== projectId) return;
  const idx = allTasks.findIndex((t) => t.id === task.id);
  if (idx >= 0) {
    allTasks[idx] = { ...allTasks[idx], ...task };
  } else {
    allTasks.push(task);
  }
  renderBoard();
}

async function loadBoardData() {
  const [projData, tasksData] = await Promise.all([
    apiRequest(`/api/projects/${projectId}`),
    apiRequest(`/api/projects/${projectId}/tasks`)
  ]);

  currentProject = projData.project;
  myRole = projData.myRole;
  allTasks = tasksData.tasks || [];
  renderBoard();
}

async function initBoardPage() {
  if (!projectId) {
    window.location.replace('/projects.html');
    return;
  }

  currentUser = await requireAuthenticatedShell('projects');
  if (!currentUser) return;

  const membersMgr = initMembersManager({
    projectId,
    currentUser,
    getMyRole: () => myRole,
    onRosterUpdated: (list) => {
      acceptedMembers = list;
      populateAssigneeSelects();
    }
  });

  setupDragAndDrop();

  document.getElementById('add-task-btn')?.addEventListener('click', () => openTaskModal('todo'));
  document.querySelectorAll('.quick-add-col').forEach((btn) => {
    btn.addEventListener('click', () => openTaskModal(btn.dataset.status || 'todo'));
  });

  document.getElementById('task-search-input')?.addEventListener('input', renderBoard);
  document.getElementById('task-priority-filter')?.addEventListener('change', renderBoard);
  document.getElementById('task-assignee-filter')?.addEventListener('change', renderBoard);
  document.getElementById('task-sort-select')?.addEventListener('change', renderBoard);

  document.getElementById('task-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const errBox = document.getElementById('task-modal-error');
    const submitBtn = document.getElementById('task-submit-btn');
    setAlert(errBox, '');

    const editId = document.getElementById('task-edit-id').value;
    const body = {
      title: document.getElementById('task-title').value.trim(),
      description: document.getElementById('task-description').value.trim(),
      status: document.getElementById('task-status').value,
      priority: document.getElementById('task-priority').value,
      assigned_to: document.getElementById('task-assignee').value || null,
      start_date: document.getElementById('task-start-date').value || null,
      due_date: document.getElementById('task-due-date').value || null
    };

    submitBtn.disabled = true;
    try {
      if (editId) {
        const { task } = await apiRequest(`/api/tasks/${editId}`, { method: 'PUT', body });
        upsertTaskLocal(task);
        showToast('Task updated.', 'success');
      } else {
        const { task } = await apiRequest(`/api/projects/${projectId}/tasks`, { method: 'POST', body });
        upsertTaskLocal(task);
        showToast('Task created.', 'success');
      }
      closeModal('task-modal');
    } catch (err) {
      setAlert(errBox, err.message);
    } finally {
      submitBtn.disabled = false;
    }
  });

  document.getElementById('edit-project-btn')?.addEventListener('click', () => {
    if (!currentProject) return;
    setAlert(document.getElementById('edit-project-error'), '');
    document.getElementById('edit-proj-name').value = currentProject.name || '';
    document.getElementById('edit-proj-desc').value = currentProject.description || '';
    document.getElementById('edit-proj-start').value = currentProject.start_date || '';
    document.getElementById('edit-proj-deadline').value = currentProject.deadline || '';
    document.getElementById('edit-proj-status').value = currentProject.status || 'active';
    openModal('edit-project-modal');
  });

  document.getElementById('edit-project-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const submitBtn = form?.querySelector('button[type="submit"]');
    const errBox = document.getElementById('edit-project-error');
    setAlert(errBox, '');

    if (submitBtn) submitBtn.disabled = true;
    try {
      const { project } = await apiRequest(`/api/projects/${projectId}`, {
        method: 'PUT',
        body: {
          name: document.getElementById('edit-proj-name').value.trim(),
          description: document.getElementById('edit-proj-desc').value.trim(),
          start_date: document.getElementById('edit-proj-start').value || null,
          deadline: document.getElementById('edit-proj-deadline').value || null,
          status: document.getElementById('edit-proj-status').value
        }
      });
      currentProject = project;
      updateHeaderAndProgress();
      closeModal('edit-project-modal');
      showToast('Project updated.', 'success');
    } catch (err) {
      setAlert(errBox, err.message);
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  try {
    await Promise.all([loadBoardData(), membersMgr.loadMembers()]);
  } catch (err) {
    setAlert(document.getElementById('board-alert'), err.message);
    return;
  }

  await joinProjectRoom(projectId);

  await onSocketEvent('task:created', ({ task }) => upsertTaskLocal(task));
  await onSocketEvent('task:updated', ({ task }) => upsertTaskLocal(task));
  await onSocketEvent('task:assigned', ({ task }) => upsertTaskLocal(task));
  await onSocketEvent('task:statusChanged', ({ task }) => upsertTaskLocal(task));
  await onSocketEvent('task:deleted', ({ taskId }) => {
    allTasks = allTasks.filter((t) => t.id !== taskId);
    renderBoard();
  });
  await onSocketEvent('comment:new', ({ taskId }) => {
    const task = allTasks.find((t) => t.id === taskId);
    if (task) {
      task.comment_count = (task.comment_count || 0) + 1;
      renderBoard();
    }
  });
  await onSocketEvent('project:updated', async ({ project, deletedProjectId }) => {
    if (deletedProjectId === projectId) {
      window.location.replace('/projects.html');
      return;
    }
    if (project && project.id === projectId) {
      currentProject = project;
      updateHeaderAndProgress();
    } else {
      await membersMgr.loadMembers();
    }
  });
}

initBoardPage();
