import { apiRequest } from './api.js';
import { initInteractiveFeedback, setAlert } from './ui.js';

const alertBox = document.getElementById('auth-alert');
const loginForm = document.getElementById('login-form');
const forgotForm = document.getElementById('forgot-form');
const resetForm = document.getElementById('reset-form');
const signupForm = document.getElementById('signup-form');

let activeResetToken = '';

function showForm(target) {
  loginForm?.classList.add('hidden');
  forgotForm?.classList.add('hidden');
  resetForm?.classList.add('hidden');
  target?.classList.remove('hidden');
}

async function initAuthPage() {
  initInteractiveFeedback();
  try {
    const data = await apiRequest('/api/auth/me', { skipAuthRedirect: true });
    if (data?.user) {
      window.location.replace('/dashboard.html');
      return;
    }
  } catch {
    // Not signed in yet
  }

  document.getElementById('show-forgot-btn')?.addEventListener('click', () => {
    setAlert(alertBox, '');
    showForm(forgotForm);
  });

  document.getElementById('back-to-login-btn')?.addEventListener('click', () => {
    setAlert(alertBox, '');
    showForm(loginForm);
  });

  document.getElementById('cancel-reset-btn')?.addEventListener('click', () => {
    activeResetToken = '';
    setAlert(alertBox, '');
    showForm(loginForm);
  });

  loginForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    setAlert(alertBox, '');

    const email = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-password').value;
    const submitBtn = document.getElementById('login-submit-btn');

    if (!email || !password) {
      setAlert(alertBox, 'Please enter both email/username and password.');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Signing in...';

    try {
      await apiRequest('/api/auth/login', {
        method: 'POST',
        skipAuthRedirect: true,
        body: { email, password }
      });
      window.location.replace('/dashboard.html');
    } catch (err) {
      setAlert(alertBox, err.message || 'Unable to sign in right now.');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Log In';
    }
  });

  forgotForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    setAlert(alertBox, '');

    const email = document.getElementById('forgot-email').value.trim();
    const username = document.getElementById('forgot-username').value.trim().toLowerCase();
    const submitBtn = document.getElementById('forgot-submit-btn');

    if (!email || !username) {
      setAlert(alertBox, 'Please enter both your registered email and username.');
      return;
    }

    submitBtn.disabled = true;
    try {
      const data = await apiRequest('/api/auth/forgot-password', {
        method: 'POST',
        skipAuthRedirect: true,
        body: { email, username }
      });
      activeResetToken = data.resetToken;
      setAlert(alertBox, 'Account verified. Enter your new password below.', 'success');
      showForm(resetForm);
    } catch (err) {
      setAlert(alertBox, err.message || 'Could not verify account.');
    } finally {
      submitBtn.disabled = false;
    }
  });

  resetForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    setAlert(alertBox, '');

    const password = document.getElementById('reset-password').value;
    const confirm = document.getElementById('reset-confirm').value;
    const submitBtn = document.getElementById('reset-submit-btn');

    if (password.length < 6) {
      setAlert(alertBox, 'Password must be at least 6 characters.');
      return;
    }
    if (password !== confirm) {
      setAlert(alertBox, 'Passwords do not match.');
      return;
    }

    submitBtn.disabled = true;
    try {
      await apiRequest('/api/auth/reset-password', {
        method: 'POST',
        skipAuthRedirect: true,
        body: {
          token: activeResetToken,
          password,
          confirm_password: confirm
        }
      });
      setAlert(alertBox, 'Password updated! Redirecting to dashboard...', 'success');
      setTimeout(() => window.location.replace('/dashboard.html'), 800);
    } catch (err) {
      setAlert(alertBox, err.message || 'Failed to reset password.');
    } finally {
      submitBtn.disabled = false;
    }
  });

  if (signupForm) {
    const fullNameInput = document.getElementById('signup-fullname');
    const fullNameError = document.getElementById('signup-fullname-error');
    const FULL_NAME_REGEX = /^[A-Za-z]+(?:\s+[A-Za-z]+)*$/;
    const FULL_NAME_ERROR_MSG =
      'Please enter a valid full name using alphabets only. Numbers and special characters are not allowed.';
    let fullNameTouched = false;

    const validateFullName = (forceShow = false) => {
      const trimmed = (fullNameInput?.value || '').trim();
      const hasContent = trimmed.length > 0;
      const isValid =
        hasContent &&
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

    signupForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      setAlert(alertBox, '');

      const full_name = (fullNameInput?.value || '').trim();
      if (fullNameInput) fullNameInput.value = full_name;
      const username = document.getElementById('signup-username').value.trim().toLowerCase();
      const email = document.getElementById('signup-email').value.trim().toLowerCase();
      const password = document.getElementById('signup-password').value;
      const confirm_password = document.getElementById('signup-confirm').value;
      const submitBtn = document.getElementById('signup-submit-btn');

      if (!validateFullName(true)) {
        fullNameInput?.focus();
        return;
      }
      if (!/^[a-z0-9_]{3,30}$/.test(username)) {
        setAlert(alertBox, 'Username must be 3-30 characters (letters, numbers, underscores).');
        return;
      }
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        setAlert(alertBox, 'Please enter a valid email address.');
        return;
      }
      if (password.length < 6) {
        setAlert(alertBox, 'Password must be at least 6 characters.');
        return;
      }
      if (password !== confirm_password) {
        setAlert(alertBox, 'Password and confirmation password do not match.');
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = 'Creating account...';

      try {
        await apiRequest('/api/auth/signup', {
          method: 'POST',
          skipAuthRedirect: true,
          body: { full_name, username, email, password, confirm_password }
        });
        window.location.replace('/dashboard.html');
      } catch (err) {
        if (err.message === FULL_NAME_ERROR_MSG && fullNameError) {
          fullNameError.textContent = err.message;
          fullNameError.classList.remove('hidden');
          fullNameInput?.setAttribute('aria-invalid', 'true');
        } else {
          setAlert(alertBox, err.message || 'Unable to register right now.');
        }
      } finally {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Create Account';
      }
    });
  }
}

initAuthPage();
