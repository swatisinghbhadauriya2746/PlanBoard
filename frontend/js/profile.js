import { apiRequest } from './api.js';
import { connectSocket } from './socket.js';
import {
  initialsFor,
  requireAuthenticatedShell,
  setAlert,
  showToast
} from './ui.js';

function applyAvatarToPage(user) {
  const img = document.getElementById('profile-avatar-img');
  const init = document.getElementById('profile-avatar-initials');
  const sideImg = document.getElementById('sidebar-avatar-img');
  const sideInit = document.getElementById('sidebar-avatar-initials');

  if (user.avatar_url) {
    img.src = user.avatar_url;
    img.classList.remove('hidden');
    init.classList.add('hidden');
    if (sideImg && sideInit) {
      sideImg.src = user.avatar_url;
      sideImg.classList.remove('hidden');
      sideInit.classList.add('hidden');
    }
  } else {
    init.textContent = initialsFor(user.full_name);
    init.classList.remove('hidden');
    img.classList.add('hidden');
  }
}

async function initProfilePage() {
  const isSettingsTab = new URLSearchParams(window.location.search).get('tab') === 'settings';
  const user = await requireAuthenticatedShell(isSettingsTab ? 'settings' : 'profile');
  if (!user) return;

  const alertBox = document.getElementById('profile-alert');

  const fullNameInput = document.getElementById('profile-fullname');
  const fullNameError = document.getElementById('profile-fullname-error');
  const FULL_NAME_REGEX = /^[A-Za-z]+(?:\s+[A-Za-z]+)*$/;
  const FULL_NAME_ERROR_MSG =
    'Please enter a valid full name using alphabets only. Numbers and special characters are not allowed.';
  let fullNameTouched = false;

  const validateFullName = (forceShow = false) => {
    const trimmed = (fullNameInput?.value || '').trim();
    const isValid =
      trimmed.length > 0 &&
      trimmed.length <= 100 &&
      !/[\r\n\t]/.test(trimmed) &&
      FULL_NAME_REGEX.test(trimmed);

    if (isValid) {
      if (fullNameError) {
        fullNameError.textContent = '';
        fullNameError.classList.add('hidden');
      }
      fullNameInput?.setAttribute('aria-invalid', 'false');
      return true;
    }

    if (forceShow || fullNameTouched || (fullNameInput?.value || '').length > 0) {
      if (fullNameError) {
        fullNameError.textContent = FULL_NAME_ERROR_MSG;
        fullNameError.classList.remove('hidden');
      }
      fullNameInput?.setAttribute('aria-invalid', 'true');
    }
    return false;
  };

  if (fullNameInput) {
    fullNameInput.value = user.full_name || '';
  }
  document.getElementById('profile-username').value = user.username || '';
  document.getElementById('profile-email').value = user.email || '';
  applyAvatarToPage(user);
  validateFullName(false);

  fullNameInput?.addEventListener('input', () => {
    fullNameTouched = true;
    validateFullName(true);
  });

  fullNameInput?.addEventListener('change', () => {
    fullNameTouched = true;
    if (fullNameInput) {
      fullNameInput.value = fullNameInput.value.trim();
    }
    validateFullName(true);
  });

  fullNameInput?.addEventListener('blur', () => {
    fullNameTouched = true;
    if (fullNameInput) {
      fullNameInput.value = fullNameInput.value.trim();
    }
    validateFullName(true);
  });

  document.getElementById('avatar-file-input')?.addEventListener('change', async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setAlert(alertBox, '');

    if (file.size > 2 * 1024 * 1024) {
      setAlert(alertBox, 'Image file must be 2 MB or smaller.');
      return;
    }

    const formData = new FormData();
    formData.append('avatar', file);

    try {
      const { user: updated } = await apiRequest('/api/auth/avatar', {
        method: 'POST',
        body: formData
      });
      applyAvatarToPage(updated);
      showToast('Profile photo updated.', 'success');
    } catch (err) {
      setAlert(alertBox, err.message);
    }
  });

  document.getElementById('profile-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    setAlert(alertBox, '');

    const full_name = (fullNameInput?.value || '').trim();
    if (fullNameInput) {
      fullNameInput.value = full_name;
    }

    if (!validateFullName(true)) {
      fullNameInput?.focus();
      return;
    }

    const username = document.getElementById('profile-username').value.trim().toLowerCase();
    const btn = document.getElementById('save-profile-btn');
    btn.disabled = true;

    try {
      const { user: updated } = await apiRequest('/api/auth/me', {
        method: 'PUT',
        body: {
          full_name,
          username
        }
      });
      document.getElementById('sidebar-user-name').textContent = updated.full_name;
      document.getElementById('sidebar-user-handle').textContent = `@${updated.username}`;
      showToast('Profile updated successfully.', 'success');
    } catch (err) {
      if (err.message === FULL_NAME_ERROR_MSG && fullNameError) {
        fullNameError.textContent = err.message;
        fullNameError.classList.remove('hidden');
        fullNameInput?.setAttribute('aria-invalid', 'true');
        fullNameInput?.focus();
      } else {
        setAlert(alertBox, err.message);
      }
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById('password-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    setAlert(alertBox, '');

    const current_password = document.getElementById('current-password').value;
    const new_password = document.getElementById('new-password').value;
    const confirm_password = document.getElementById('confirm-new-password').value;

    if (!current_password) {
      setAlert(alertBox, 'Please enter your current password.');
      return;
    }
    if (new_password.length < 6) {
      setAlert(alertBox, 'New password must be at least 6 characters.');
      return;
    }
    if (new_password !== confirm_password) {
      setAlert(alertBox, 'Passwords do not match.');
      return;
    }

    const btn = document.getElementById('update-password-btn');
    btn.disabled = true;

    try {
      await apiRequest('/api/auth/password', {
        method: 'PUT',
        body: { current_password, new_password, confirm_password }
      });
      document.getElementById('password-form').reset();
      showToast('Password updated.', 'success');
    } catch (err) {
      setAlert(alertBox, err.message);
    } finally {
      btn.disabled = false;
    }
  });

  await connectSocket();
}

initProfilePage();
