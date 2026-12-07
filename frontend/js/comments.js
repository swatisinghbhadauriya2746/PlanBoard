import { apiRequest } from './api.js';
import { onSocketEvent } from './socket.js';
import {
  confirmDialog,
  createAvatarElement,
  el,
  formatDateTime,
  showToast
} from './ui.js';

export function initTaskComments({ taskId, currentUser, myRole, initialComments = [] }) {
  const listEl = document.getElementById('comments-list');
  const countEl = document.getElementById('comments-count');
  const formEl = document.getElementById('comment-form');
  const inputEl = document.getElementById('comment-input');
  const submitBtn = document.getElementById('post-comment-btn');

  let comments = [...initialComments];

  function renderComments() {
    if (countEl) countEl.textContent = String(comments.length);

    if (comments.length === 0) {
      listEl.replaceChildren(el('div', 'empty-state', 'No comments yet. Start the discussion below.'));
      return;
    }

    const items = comments.map((comment) => {
      const box = el('div', 'comment-item');

      const header = el('div', 'comment-header');
      const author = el('div', 'comment-author');
      author.appendChild(createAvatarElement(comment.author, 'avatar-sm'));
      author.appendChild(el('span', '', comment.author?.full_name || comment.author?.username || 'Member'));

      const time = el('span', 'comment-time', formatDateTime(comment.created_at));
      header.append(author, time);

      const body = el('div', 'comment-body', comment.content);
      box.append(header, body);

      const isAuthor = comment.user_id === currentUser.id;
      const canDelete = isAuthor || myRole === 'owner' || myRole === 'admin';

      if (isAuthor || canDelete) {
        const actions = el('div', 'comment-actions');

        if (isAuthor) {
          const editBtn = el('button', 'btn btn-ghost btn-sm', 'Edit');
          editBtn.type = 'button';
          editBtn.addEventListener('click', () => {
            const editWrap = el('div', '');
            editWrap.style.marginTop = '8px';
            const textarea = el('textarea', 'form-control');
            textarea.value = comment.content;
            textarea.rows = 2;
            textarea.maxLength = 2000;

            const btnRow = el('div', '');
            btnRow.style.display = 'flex';
            btnRow.style.gap = '6px';
            btnRow.style.marginTop = '6px';

            const saveBtn = el('button', 'btn btn-primary btn-sm', 'Save');
            const cancelBtn = el('button', 'btn btn-secondary btn-sm', 'Cancel');

            saveBtn.addEventListener('click', async () => {
              const updatedText = textarea.value.trim();
              if (!updatedText) return;
              saveBtn.disabled = true;
              try {
                const { comment: updated } = await apiRequest(`/api/comments/${comment.id}`, {
                  method: 'PUT',
                  body: { content: updatedText }
                });
                upsertComment(updated);
                showToast('Comment updated.', 'success');
              } catch (err) {
                showToast(err.message, 'error');
              } finally {
                saveBtn.disabled = false;
              }
            });

            cancelBtn.addEventListener('click', () => renderComments());
            btnRow.append(saveBtn, cancelBtn);
            editWrap.append(textarea, btnRow);
            body.replaceWith(editWrap);
            actions.classList.add('hidden');
          });
          actions.appendChild(editBtn);
        }

        if (canDelete) {
          const delBtn = el('button', 'btn btn-ghost btn-sm text-danger', 'Delete');
          delBtn.type = 'button';
          delBtn.addEventListener('click', async () => {
            const ok = await confirmDialog({
              title: 'Delete Comment',
              message: 'Delete this comment permanently?',
              confirmText: 'Delete'
            });
            if (!ok) return;
            try {
              await apiRequest(`/api/comments/${comment.id}`, { method: 'DELETE' });
              comments = comments.filter((c) => c.id !== comment.id);
              renderComments();
              showToast('Comment deleted.', 'success');
            } catch (err) {
              showToast(err.message, 'error');
            }
          });
          actions.appendChild(delBtn);
        }

        box.appendChild(actions);
      }

      return box;
    });

    listEl.replaceChildren(...items);
  }

  function upsertComment(comment) {
    if (!comment || comment.task_id !== taskId) return;
    const idx = comments.findIndex((c) => c.id === comment.id);
    if (idx >= 0) {
      comments[idx] = comment;
    } else {
      comments.push(comment);
    }
    renderComments();
  }

  formEl?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const content = inputEl.value.trim();
    if (!content) return;

    submitBtn.disabled = true;
    try {
      const { comment } = await apiRequest(`/api/tasks/${taskId}/comments`, {
        method: 'POST',
        body: { content }
      });
      inputEl.value = '';
      upsertComment(comment);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      submitBtn.disabled = false;
    }
  });

  onSocketEvent('comment:new', ({ taskId: evtTaskId, comment }) => {
    if (evtTaskId === taskId) upsertComment(comment);
  });

  onSocketEvent('comment:updated', ({ taskId: evtTaskId, comment }) => {
    if (evtTaskId === taskId) upsertComment(comment);
  });

  onSocketEvent('comment:deleted', ({ taskId: evtTaskId, commentId }) => {
    if (evtTaskId === taskId) {
      comments = comments.filter((c) => c.id !== commentId);
      renderComments();
    }
  });

  renderComments();
}
