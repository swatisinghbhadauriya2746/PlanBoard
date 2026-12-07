import { apiRequest } from './api.js';
import { connectSocket } from './socket.js';
import {
  el,
  formatDate,
  priorityBadgeClass,
  priorityLabel,
  requireAuthenticatedShell,
  setAlert,
  statusLabel
} from './ui.js';

let currentMonthDate = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let calendarTasks = [];
let projectsLoaded = false;

function toDateKey(year, monthIndex, day) {
  const m = String(monthIndex + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${year}-${m}-${d}`;
}

function renderCalendarGrid() {
  const grid = document.getElementById('calendar-grid');
  const label = document.getElementById('cal-month-label');

  const year = currentMonthDate.getFullYear();
  const month = currentMonthDate.getMonth();

  label.textContent = currentMonthDate.toLocaleDateString(undefined, {
    month: 'long',
    year: 'numeric'
  });

  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const cells = weekdays.map((w) => el('div', 'calendar-weekday', w));

  const firstDayOfWeek = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const todayStr = new Date().toISOString().slice(0, 10);

  const tasksByDate = new Map();
  for (const task of calendarTasks) {
    if (!task.due_date) continue;
    const list = tasksByDate.get(task.due_date) || [];
    list.push(task);
    tasksByDate.set(task.due_date, list);
  }

  for (let i = 0; i < firstDayOfWeek; i += 1) {
    cells.push(el('div', 'calendar-cell other-month'));
  }

  for (let day = 1; day <= daysInMonth; day += 1) {
    const dateKey = toDateKey(year, month, day);
    const cellClass = dateKey === todayStr ? 'calendar-cell today' : 'calendar-cell';
    const cell = el('div', cellClass);
    cell.appendChild(el('div', 'calendar-day-num', String(day)));

    const dayTasks = tasksByDate.get(dateKey) || [];
    dayTasks.slice(0, 3).forEach((task) => {
      const isOverdue = task.due_date < todayStr && task.status !== 'done';
      const eventClass =
        task.status === 'done'
          ? 'calendar-event done'
          : isOverdue
          ? 'calendar-event overdue'
          : 'calendar-event';
      const link = el('a', eventClass, task.title);
      link.href = `/task-details.html?id=${encodeURIComponent(task.id)}`;
      link.title = `${task.title} (${task.project?.name || 'Project'})`;
      cell.appendChild(link);
    });

    if (dayTasks.length > 3) {
      cell.appendChild(el('div', 'list-item-sub', `+${dayTasks.length - 3} more`));
    }

    cells.push(cell);
  }

  const totalCells = firstDayOfWeek + daysInMonth;
  const trailing = (7 - (totalCells % 7)) % 7;
  for (let i = 0; i < trailing; i += 1) {
    cells.push(el('div', 'calendar-cell other-month'));
  }

  grid.replaceChildren(...cells);
}

function renderTaskSummaryLists() {
  const overdueContainer = document.getElementById('cal-overdue-list');
  const upcomingContainer = document.getElementById('cal-upcoming-list');
  const todayStr = new Date().toISOString().slice(0, 10);

  const overdue = calendarTasks.filter(
    (t) => t.due_date && t.due_date < todayStr && t.status !== 'done'
  );
  const upcoming = calendarTasks.filter(
    (t) => t.due_date && t.due_date >= todayStr && t.status !== 'done'
  );

  const buildList = (container, list, emptyMsg) => {
    if (list.length === 0) {
      container.replaceChildren(el('div', 'empty-state', emptyMsg));
      return;
    }
    const items = list.slice(0, 12).map((task) => {
      const href = `/task-details.html?id=${encodeURIComponent(task.id)}`;
      const row = el('div', 'list-item');
      row.tabIndex = 0;
      row.dataset.href = href;
      const main = el('div', 'list-item-main');
      const link = el('a', 'list-item-title', task.title);
      link.href = href;
      main.appendChild(link);
      main.appendChild(
        el(
          'span',
          'list-item-sub',
          `${task.project?.name || 'Project'} · ${statusLabel(task.status)} · Due ${formatDate(task.due_date)}`
        )
      );
      row.append(main, el('span', `badge ${priorityBadgeClass(task.priority)}`, priorityLabel(task.priority)));
      return row;
    });
    container.replaceChildren(...items);
  };

  buildList(overdueContainer, overdue, 'No overdue tasks.');
  buildList(upcomingContainer, upcoming, 'No upcoming deadlines.');
}

async function loadCalendar() {
  const params = new URLSearchParams();
  const projectId = document.getElementById('cal-project-filter')?.value;
  const status = document.getElementById('cal-status-filter')?.value;
  const priority = document.getElementById('cal-priority-filter')?.value;
  const deadline = document.getElementById('cal-deadline-filter')?.value;
  const onlyMine = document.getElementById('cal-only-mine')?.checked;

  if (projectId) params.set('projectId', projectId);
  if (status) params.set('status', status);
  if (priority) params.set('priority', priority);
  if (deadline) params.set('deadline', deadline);
  if (onlyMine) params.set('onlyMine', 'true');

  try {
    const data = await apiRequest(`/api/tasks/calendar?${params.toString()}`);
    calendarTasks = data.tasks || [];

    if (!projectsLoaded) {
      const projSelect = document.getElementById('cal-project-filter');
      (data.projects || []).forEach((p) => {
        projSelect.appendChild(new Option(p.name, p.id));
      });
      projectsLoaded = true;
    }

    renderCalendarGrid();
    renderTaskSummaryLists();
  } catch (err) {
    setAlert(document.getElementById('calendar-alert'), err.message);
  }
}

async function initCalendarPage() {
  const user = await requireAuthenticatedShell('calendar');
  if (!user) return;

  document.getElementById('cal-prev-month')?.addEventListener('click', () => {
    currentMonthDate = new Date(currentMonthDate.getFullYear(), currentMonthDate.getMonth() - 1, 1);
    renderCalendarGrid();
  });

  document.getElementById('cal-next-month')?.addEventListener('click', () => {
    currentMonthDate = new Date(currentMonthDate.getFullYear(), currentMonthDate.getMonth() + 1, 1);
    renderCalendarGrid();
  });

  [
    'cal-project-filter',
    'cal-status-filter',
    'cal-priority-filter',
    'cal-deadline-filter',
    'cal-only-mine'
  ].forEach((id) => {
    document.getElementById(id)?.addEventListener('change', loadCalendar);
  });

  await connectSocket();
  await loadCalendar();
}

initCalendarPage();
