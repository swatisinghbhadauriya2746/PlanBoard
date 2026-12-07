import { apiRequest } from './api.js';
import { setSocketToken } from './socket.js';

export function el(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null && text !== '') {
    node.textContent = String(text);
  }
  return node;
}

export function setAlert(element, message, type = 'error') {
  if (!element) return;
  if (!message) {
    element.className = 'alert hidden';
    element.textContent = '';
    return;
  }
  element.className = `alert alert-${type}`;
  element.textContent = message;
}

export function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container || !message) return;
  const toast = el('div', `toast toast-${type}`, message);
  container.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 4000);
}

function syncModalScrollLock() {
  const hasOpenModal = Boolean(document.querySelector('.modal-overlay:not(.hidden)'));
  document.body.classList.toggle('modal-open', hasOpenModal);
}

export function openModal(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) {
    modal.classList.remove('hidden');
    modal.scrollTop = 0;
    const body = modal.querySelector('.modal-body');
    if (body) body.scrollTop = 0;
    syncModalScrollLock();
  }
}

export function closeModal(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) {
    modal.classList.add('hidden');
    syncModalScrollLock();
  }
}

let feedbackInitialized = false;

const INTERACTIVE_SELECTOR =
  'button:not(:disabled), a.btn, label.btn, .nav-link, .tab-btn, .mobile-menu-btn, .modal-close, .search-result-item, .calendar-event, a.stat-card, [data-href]';

export function initInteractiveFeedback() {
  if (feedbackInitialized) return;
  feedbackInitialized = true;

  let activeEl = null;
  let startX = 0;
  let startY = 0;

  const clearPressed = () => {
    if (activeEl) {
      activeEl.classList.remove('is-pressed');
      activeEl = null;
    }
  };

  document.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button !== undefined && event.button !== 0) return;
      const target = event.target instanceof Element ? event.target.closest(INTERACTIVE_SELECTOR) : null;
      if (!target) return;
      clearPressed();
      activeEl = target;
      startX = event.clientX;
      startY = event.clientY;
      activeEl.classList.add('is-pressed');
    },
    { passive: true }
  );

  document.addEventListener(
    'pointermove',
    (event) => {
      if (!activeEl) return;
      if (Math.abs(event.clientX - startX) > 10 || Math.abs(event.clientY - startY) > 10) {
        clearPressed();
      }
    },
    { passive: true }
  );

  document.addEventListener('pointerup', clearPressed, { passive: true });
  document.addEventListener('pointercancel', clearPressed, { passive: true });
  window.addEventListener('scroll', clearPressed, { passive: true, capture: true });
  window.addEventListener('blur', clearPressed);

  document.addEventListener('click', (event) => {
    const card = event.target instanceof Element ? event.target.closest('[data-href]') : null;
    if (!card) return;
    if (event.target.closest('button, a, select, input, textarea, label, [role="button"]')) {
      return;
    }
    const selection = window.getSelection?.();
    if (selection && selection.toString().length > 0) {
      return;
    }
    const href = card.getAttribute('data-href');
    if (href) {
      window.location.href = href;
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target || !target.hasAttribute('data-href')) return;
    if (target.closest('button, a, select, input, textarea, label')) return;
    event.preventDefault();
    const href = target.getAttribute('data-href');
    if (href) {
      window.location.href = href;
    }
  });
}

export function initModals() {
  initInteractiveFeedback();
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      closeModal(btn.getAttribute('data-close-modal'));
    });
  });

  document.querySelectorAll('.modal-overlay').forEach((overlay) => {
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) {
        overlay.classList.add('hidden');
        syncModalScrollLock();
      }
    });
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    const openModals = document.querySelectorAll('.modal-overlay:not(.hidden)');
    if (openModals.length > 0) {
      openModals[openModals.length - 1].classList.add('hidden');
      syncModalScrollLock();
    }
  });
}

export function confirmDialog({ title = 'Confirm Action', message = 'Are you sure?', confirmText = 'Confirm' } = {}) {
  return new Promise((resolve) => {
    const modal = document.getElementById('confirm-modal');
    if (!modal) {
      resolve(false);
      return;
    }

    const titleEl = document.getElementById('confirm-modal-title');
    const msgEl = document.getElementById('confirm-modal-message');
    const okBtn = document.getElementById('confirm-modal-ok');

    if (titleEl) titleEl.textContent = title;
    if (msgEl) msgEl.textContent = message;
    if (okBtn) okBtn.textContent = confirmText;

    const cancelBtns = modal.querySelectorAll('[data-close-modal="confirm-modal"]');

    const cleanup = (result) => {
      modal.classList.add('hidden');
      syncModalScrollLock();
      okBtn?.removeEventListener('click', onConfirm);
      modal.removeEventListener('click', onOverlay);
      cancelBtns.forEach((b) => b.removeEventListener('click', onCancel));
      resolve(result);
    };

    const onConfirm = () => cleanup(true);
    const onCancel = () => cleanup(false);
    const onOverlay = (e) => {
      if (e.target === modal) cleanup(false);
    };

    cancelBtns.forEach((b) => b.addEventListener('click', onCancel));
    okBtn?.addEventListener('click', onConfirm);
    modal.addEventListener('click', onOverlay);
    modal.classList.remove('hidden');
    syncModalScrollLock();
  });
}

export function initialsFor(name) {
  const clean = String(name || 'U').trim();
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

export function createAvatarElement(profile, sizeClass = '') {
  if (profile?.avatar_url) {
    const img = document.createElement('img');
    img.className = `avatar ${sizeClass}`.trim();
    img.src = profile.avatar_url;
    img.alt = profile.full_name || profile.username || 'User avatar';
    return img;
  }
  return el('span', `avatar ${sizeClass}`.trim(), initialsFor(profile?.full_name || profile?.username));
}

export function formatDate(dateStr) {
  if (!dateStr) return 'No date';
  const parsed = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatDateTime(isoStr) {
  if (!isoStr) return '';
  const parsed = new Date(isoStr);
  if (Number.isNaN(parsed.getTime())) return isoStr;
  return parsed.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  });
}

export function statusLabel(status) {
  const map = {
    todo: 'To Do',
    in_progress: 'In Progress',
    done: 'Done',
    active: 'Active',
    completed: 'Completed',
    archived: 'Archived'
  };
  return map[status] || status;
}

export function statusBadgeClass(status) {
  if (status === 'done' || status === 'completed') return 'badge-success';
  if (status === 'in_progress' || status === 'active') return 'badge-blue';
  return 'badge-neutral';
}

export function priorityLabel(priority) {
  const map = {
    low: 'Low',
    medium: 'Medium',
    high: 'High',
    urgent: 'Urgent'
  };
  return map[priority] || priority;
}

export function priorityBadgeClass(priority) {
  if (priority === 'urgent') return 'badge-danger';
  if (priority === 'high') return 'badge-warning';
  if (priority === 'medium') return 'badge-blue';
  return 'badge-neutral';
}

export function updateSidebarNotificationBadge(count) {
  const badge = document.getElementById('sidebar-notif-badge');
  if (!badge) return;
  const num = Number(count) || 0;
  badge.textContent = String(num);
  badge.classList.toggle('hidden', num <= 0);
}

export async function requireAuthenticatedShell(activeNavKey) {
  initModals();

  const sidebar = document.getElementById('sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  const menuBtn = document.getElementById('mobile-menu-btn');

  const closeSidebar = () => {
    sidebar?.classList.remove('open');
    backdrop?.classList.remove('open');
    menuBtn?.setAttribute('aria-expanded', 'false');
  };

  menuBtn?.setAttribute('aria-expanded', 'false');
  menuBtn?.addEventListener('click', () => {
    const isOpen = sidebar?.classList.toggle('open');
    backdrop?.classList.toggle('open', Boolean(isOpen));
    menuBtn?.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
  });
  backdrop?.addEventListener('click', closeSidebar);
  sidebar?.querySelectorAll('.nav-link').forEach((link) => {
    link.addEventListener('click', closeSidebar);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && sidebar?.classList.contains('open')) {
      closeSidebar();
    }
  });

  document.getElementById('logout-btn')?.addEventListener('click', async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST', skipAuthRedirect: true });
    } catch {
      // ignore logout request errors
    }
    setSocketToken(null);
    window.location.replace('/login.html');
  });

  if (activeNavKey) {
    document.querySelectorAll('.sidebar-nav .nav-link').forEach((link) => {
      link.classList.toggle('active', link.dataset.nav === activeNavKey);
    });
  }

  try {
    const [{ user, socketToken }, notifData] = await Promise.all([
      apiRequest('/api/auth/me'),
      apiRequest('/api/notifications?unreadOnly=true').catch(() => ({ unreadCount: 0 }))
    ]);

    setSocketToken(socketToken);

    const nameEl = document.getElementById('sidebar-user-name');
    const handleEl = document.getElementById('sidebar-user-handle');
    const avatarImg = document.getElementById('sidebar-avatar-img');
    const avatarInit = document.getElementById('sidebar-avatar-initials');

    if (nameEl) nameEl.textContent = user.full_name;
    if (handleEl) handleEl.textContent = `@${user.username}`;
    if (user.avatar_url && avatarImg && avatarInit) {
      avatarImg.src = user.avatar_url;
      avatarImg.classList.remove('hidden');
      avatarInit.classList.add('hidden');
    } else if (avatarInit) {
      avatarInit.textContent = initialsFor(user.full_name);
    }

    updateSidebarNotificationBadge(notifData?.unreadCount || 0);
    return user;
  } catch {
    return null;
  }
}
