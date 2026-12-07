import { apiRequest } from './api.js';
import { initTaskComments } from './comments.js';
import { joinProjectRoom, onSocketEvent } from './socket.js';
import {
  confirmDialog,
  formatDateTime,
  requireAuthenticatedShell,
  setAlert,
  showToast
} from './ui.js';

const params = new URLSearchParams(window.location.search);
const taskId = params.get('id');

let currentTask = null;
let currentUser = null;
let myRole = 'member';

function populateTaskForm(task, members) {
  currentTask = task;

  document.getElementById('task-project-badge').textContent = task.project?.name || 'Project';
  const backLink = document.getElementById('back-to-board-link');
  if (backLink && task.project_id) {
    backLink.href = `/project-board.html?id=${encodeURIComponent(task.project_id)}`;
  }

  document.getElementById('detail-title').value = task.title || '';
  document.getElementById('detail-description').value = task.description || '';
  document.getElementById('detail-status').value = task.status || 'todo';
  document.getElementById('detail-priority').value = task.priority || 'medium';
  document.getElementById('detail-start-date').value = task.start_date || '';
  document.getElementById('detail-due-date').value = task.due_date || '';

  const assigneeSelect = document.getElementById('detail-assignee');
  if (members && assigneeSelect) {
    assigneeSelect.replaceChildren(new Option('Unassigned', ''));
    members.forEach((m) => {
      assigneeSelect.appendChild(
        new Option(`${m.full_name || m.username} (@${m.username})`, m.user_id)
      );
    });
  }
  if (assigneeSelect) {
    assigneeSelect.value = task.assigned_to || '';
  }

  const creatorName = task.creator?.full_name || task.creator?.username || 'Member';
  document.getElementById('detail-meta-info').textContent =
    `Created by ${creatorName} on ${formatDateTime(task.created_at)} · Last updated ${formatDateTime(task.updated_at)}`;

  const canDelete = task.created_by === currentUser.id || myRole === 'owner' || myRole === 'admin';
  document.getElementById('delete-task-btn')?.classList.toggle('hidden', !canDelete);
}

async function initTaskDetailsPage() {
  if (!taskId) {
    window.location.replace('/projects.html');
    return;
  }

  currentUser = await requireAuthenticatedShell('projects');
  if (!currentUser) return;

  const alertBox = document.getElementById('task-detail-alert');

  try {
    const data = await apiRequest(`/api/tasks/${taskId}`);
    myRole = data.myRole;
    populateTaskForm(data.task, data.members);

    initTaskComments({
      taskId,
      currentUser,
      myRole,
      initialComments: data.comments || []
    });

    await joinProjectRoom(data.task.project_id);

    await onSocketEvent('task:updated', ({ task }) => {
      if (task?.id === taskId) populateTaskForm(task);
    });
    await onSocketEvent('task:assigned', ({ task }) => {
      if (task?.id === taskId) populateTaskForm(task);
    });
    await onSocketEvent('task:statusChanged', ({ task }) => {
      if (task?.id === taskId) populateTaskForm(task);
    });
    await onSocketEvent('task:deleted', ({ taskId: deletedId }) => {
      if (deletedId === taskId) {
        window.location.replace(`/project-board.html?id=${encodeURIComponent(currentTask.project_id)}`);
      }
    });
  } catch (err) {
    setAlert(alertBox, err.message || 'Unable to load task details.');
    return;
  }

  document.getElementById('task-detail-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    setAlert(alertBox, '');
    const saveBtn = document.getElementById('save-task-btn');
    saveBtn.disabled = true;

    try {
      const { task } = await apiRequest(`/api/tasks/${taskId}`, {
        method: 'PUT',
        body: {
          title: document.getElementById('detail-title').value.trim(),
          description: document.getElementById('detail-description').value.trim(),
          status: document.getElementById('detail-status').value,
          priority: document.getElementById('detail-priority').value,
          assigned_to: document.getElementById('detail-assignee').value || null,
          start_date: document.getElementById('detail-start-date').value || null,
          due_date: document.getElementById('detail-due-date').value || null
        }
      });
      populateTaskForm(task);
      showToast('Task updated successfully.', 'success');
    } catch (err) {
      setAlert(alertBox, err.message);
    } finally {
      saveBtn.disabled = false;
    }
  });

  document.getElementById('delete-task-btn')?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Delete Task',
      message: 'Are you sure you want to delete this task and all its comments?',
      confirmText: 'Delete Task'
    });
    if (!ok) return;

    try {
      await apiRequest(`/api/tasks/${taskId}`, { method: 'DELETE' });
      window.location.replace(`/project-board.html?id=${encodeURIComponent(currentTask.project_id)}`);
    } catch (err) {
      setAlert(alertBox, err.message);
    }
  });
}

initTaskDetailsPage();
