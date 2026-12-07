import { AppError, isUuid } from './errors.js';

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,30}$/;
export const FULL_NAME_REGEX = /^[A-Za-z]+(?:\s+[A-Za-z]+)*$/;
export const FULL_NAME_ERROR_MSG =
  'Please enter a valid full name using alphabets only. Numbers and special characters are not allowed.';

export function isValidFullName(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return (
    trimmed.length > 0 &&
    trimmed.length <= 100 &&
    !/[\r\n\t]/.test(trimmed) &&
    FULL_NAME_REGEX.test(trimmed)
  );
}

export function cleanText(value, { maxLength = 2000, allowNewlines = false } = {}) {
  if (typeof value !== 'string') return '';
  let text = value.replace(/\0/g, '').trim();
  if (!allowNewlines) {
    text = text.replace(/[\r\n\t]+/g, ' ');
  } else {
    text = text.replace(/\r\n/g, '\n');
  }
  if (text.length > maxLength) {
    text = text.slice(0, maxLength);
  }
  return text;
}

export function isValidDateString(value) {
  if (!value) return true;
  if (typeof value !== 'string' || !DATE_REGEX.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
}

export function validateProjectPayload(body = {}, isUpdate = false) {
  const result = {};

  if (!isUpdate || body.name !== undefined) {
    const name = cleanText(body.name, { maxLength: 120 });
    if (name.length < 2) {
      throw new AppError('Project name must be at least 2 characters.', 400, 'VALIDATION_ERROR');
    }
    result.name = name;
  }

  if (!isUpdate || body.description !== undefined) {
    result.description = cleanText(body.description || '', { maxLength: 2000, allowNewlines: true });
  }

  if (!isUpdate || body.start_date !== undefined) {
    const startDate = body.start_date ? String(body.start_date).trim() : null;
    if (startDate && !isValidDateString(startDate)) {
      throw new AppError('Invalid start date format (expected YYYY-MM-DD).', 400, 'VALIDATION_ERROR');
    }
    result.start_date = startDate;
  }

  if (!isUpdate || body.deadline !== undefined) {
    const deadline = body.deadline ? String(body.deadline).trim() : null;
    if (deadline && !isValidDateString(deadline)) {
      throw new AppError('Invalid deadline format (expected YYYY-MM-DD).', 400, 'VALIDATION_ERROR');
    }
    result.deadline = deadline;
  }

  if (result.start_date && result.deadline && result.deadline < result.start_date) {
    throw new AppError('Project deadline cannot be earlier than start date.', 400, 'VALIDATION_ERROR');
  }

  if (body.status !== undefined) {
    const allowedStatuses = ['active', 'completed', 'archived'];
    if (!allowedStatuses.includes(body.status)) {
      throw new AppError('Invalid project status.', 400, 'VALIDATION_ERROR');
    }
    result.status = body.status;
  }

  return result;
}

export function validateTaskPayload(body = {}, isUpdate = false) {
  const result = {};

  if (!isUpdate || body.title !== undefined) {
    const title = cleanText(body.title, { maxLength: 200 });
    if (title.length < 1) {
      throw new AppError('Task title is required.', 400, 'VALIDATION_ERROR');
    }
    result.title = title;
  }

  if (!isUpdate || body.description !== undefined) {
    result.description = cleanText(body.description || '', { maxLength: 4000, allowNewlines: true });
  }

  if (body.priority !== undefined || !isUpdate) {
    const priority = body.priority || 'medium';
    if (!['low', 'medium', 'high', 'urgent'].includes(priority)) {
      throw new AppError('Invalid task priority.', 400, 'VALIDATION_ERROR');
    }
    result.priority = priority;
  }

  if (body.status !== undefined || !isUpdate) {
    const status = body.status || 'todo';
    if (!['todo', 'in_progress', 'done'].includes(status)) {
      throw new AppError('Invalid task status.', 400, 'VALIDATION_ERROR');
    }
    result.status = status;
  }

  if (!isUpdate || body.assigned_to !== undefined) {
    const assignedTo = body.assigned_to ? String(body.assigned_to).trim() : null;
    if (assignedTo && !isUuid(assignedTo)) {
      throw new AppError('Invalid assignee user ID.', 400, 'VALIDATION_ERROR');
    }
    result.assigned_to = assignedTo;
  }

  if (!isUpdate || body.start_date !== undefined) {
    const startDate = body.start_date ? String(body.start_date).trim() : null;
    if (startDate && !isValidDateString(startDate)) {
      throw new AppError('Invalid task start date.', 400, 'VALIDATION_ERROR');
    }
    result.start_date = startDate;
  }

  if (!isUpdate || body.due_date !== undefined) {
    const dueDate = body.due_date ? String(body.due_date).trim() : null;
    if (dueDate && !isValidDateString(dueDate)) {
      throw new AppError('Invalid task due date.', 400, 'VALIDATION_ERROR');
    }
    result.due_date = dueDate;
  }

  if (result.start_date && result.due_date && result.due_date < result.start_date) {
    throw new AppError('Task due date cannot be earlier than start date.', 400, 'VALIDATION_ERROR');
  }

  if (body.position !== undefined) {
    const pos = Number(body.position);
    if (!Number.isInteger(pos) || pos < 0) {
      throw new AppError('Task position must be a non-negative integer.', 400, 'VALIDATION_ERROR');
    }
    result.position = pos;
  }

  return result;
}

export function validateCommentPayload(body = {}) {
  const content = cleanText(body.content, { maxLength: 2000, allowNewlines: true });
  if (content.length < 1) {
    throw new AppError('Comment cannot be empty.', 400, 'VALIDATION_ERROR');
  }
  if (content.length > 2000) {
    throw new AppError('Comment cannot exceed 2000 characters.', 400, 'VALIDATION_ERROR');
  }
  return { content };
}

export function validateProfilePayload(body = {}) {
  const result = {};
  if (body.full_name !== undefined) {
    const fullName = typeof body.full_name === 'string' ? body.full_name.trim() : '';
    if (!isValidFullName(fullName)) {
      throw new AppError(FULL_NAME_ERROR_MSG, 400, 'VALIDATION_ERROR');
    }
    result.full_name = fullName;
  }
  if (body.username !== undefined) {
    const username = cleanText(body.username, { maxLength: 30 }).toLowerCase();
    if (!USERNAME_REGEX.test(username)) {
      throw new AppError(
        'Username must be 3-30 characters using only letters, numbers, and underscores.',
        400,
        'VALIDATION_ERROR'
      );
    }
    result.username = username;
  }
  return result;
}
