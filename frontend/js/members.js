import { apiRequest } from './api.js';
import {
  confirmDialog,
  createAvatarElement,
  el,
  openModal,
  setAlert,
  showToast
} from './ui.js';

export function initMembersManager({ projectId, currentUser, getMyRole, onRosterUpdated }) {
  const modalBtn = document.getElementById('open-members-btn');
  const inviteBox = document.getElementById('invite-member-box');
  const searchInput = document.getElementById('invite-search-input');
  const searchResults = document.getElementById('invite-search-results');
  const roleSelect = document.getElementById('invite-role-select');
  const sendInviteBtn = document.getElementById('send-invite-btn');
  const membersList = document.getElementById('members-list');
  const membersAlert = document.getElementById('members-alert');

  let selectedUserId = null;
  let searchTimeout = null;
  let members = [];

  function renderRoster() {
    const myRole = getMyRole();
    const canManage = myRole === 'owner' || myRole === 'admin';
    inviteBox?.classList.toggle('hidden', !canManage);

    if (roleSelect) {
      const adminOption = roleSelect.querySelector('option[value="admin"]');
      if (adminOption) {
        adminOption.disabled = myRole !== 'owner';
      }
    }

    const acceptedCount = members.filter((m) => m.invitation_status === 'accepted').length;
    const countLabel = document.getElementById('member-count-label');
    if (countLabel) countLabel.textContent = String(acceptedCount);

    if (members.length === 0) {
      membersList.replaceChildren(el('div', 'empty-state', 'No team members yet.'));
      return;
    }

    const rows = members.map((member) => {
      const row = el('div', 'member-row');
      const info = el('div', 'member-info');
      info.appendChild(createAvatarElement(member.profile));

      const textWrap = el('div');
      const nameText = member.profile?.full_name || member.profile?.username || 'Member';
      textWrap.appendChild(el('div', 'list-item-title', nameText));
      const subText = `@${member.profile?.username || 'user'}${
        member.invitation_status === 'pending' ? ' · Invitation pending' : ''
      }`;
      textWrap.appendChild(el('div', 'list-item-sub', subText));
      info.appendChild(textWrap);

      const controls = el('div', '');
      controls.style.display = 'flex';
      controls.style.alignItems = 'center';
      controls.style.gap = '8px';

      if (myRole === 'owner' && member.role !== 'owner' && member.invitation_status === 'accepted') {
        const select = el('select', 'task-quick-move');
        ['member', 'admin'].forEach((r) => {
          const opt = document.createElement('option');
          opt.value = r;
          opt.textContent = r;
          if (member.role === r) opt.selected = true;
          select.appendChild(opt);
        });
        select.addEventListener('change', async () => {
          try {
            await apiRequest(`/api/projects/${projectId}/members/${member.user_id}`, {
              method: 'PATCH',
              body: { role: select.value }
            });
            showToast('Member role updated.', 'success');
            await loadMembers();
          } catch (err) {
            showToast(err.message, 'error');
            select.value = member.role;
          }
        });
        controls.appendChild(select);
      } else {
        const badgeClass = member.role === 'owner' ? 'badge-accent' : member.role === 'admin' ? 'badge-blue' : 'badge-neutral';
        controls.appendChild(el('span', `badge ${badgeClass}`, member.role));
      }

      const isSelf = member.user_id === currentUser.id;
      const canRemove =
        member.role !== 'owner' &&
        (isSelf || myRole === 'owner' || (myRole === 'admin' && member.role === 'member'));

      if (canRemove) {
        const removeBtn = el('button', 'btn btn-ghost btn-sm text-danger', isSelf ? 'Leave' : 'Remove');
        removeBtn.addEventListener('click', async () => {
          const ok = await confirmDialog({
            title: isSelf ? 'Leave Project' : 'Remove Member',
            message: isSelf
              ? 'Are you sure you want to leave this project?'
              : `Remove ${nameText} from this project?`,
            confirmText: isSelf ? 'Leave' : 'Remove'
          });
          if (!ok) return;

          try {
            await apiRequest(`/api/projects/${projectId}/members/${member.user_id}`, {
              method: 'DELETE'
            });
            if (isSelf) {
              window.location.replace('/projects.html');
              return;
            }
            showToast('Member removed.', 'success');
            await loadMembers();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
        controls.appendChild(removeBtn);
      }

      row.append(info, controls);
      return row;
    });

    membersList.replaceChildren(...rows);
  }

  async function loadMembers() {
    const data = await apiRequest(`/api/projects/${projectId}/members`);
    members = data.members || [];
    renderRoster();
    if (onRosterUpdated) {
      onRosterUpdated(members.filter((m) => m.invitation_status === 'accepted'));
    }
    return members;
  }

  searchInput?.addEventListener('input', () => {
    selectedUserId = null;
    const query = searchInput.value.trim();
    clearTimeout(searchTimeout);

    if (query.length < 2) {
      searchResults.classList.add('hidden');
      searchResults.replaceChildren();
      return;
    }

    searchTimeout = setTimeout(async () => {
      try {
        const { users } = await apiRequest(`/api/users/search?q=${encodeURIComponent(query)}`);
        if (!users || users.length === 0) {
          searchResults.replaceChildren(el('div', 'search-result-item text-muted', 'No matching registered users'));
          searchResults.classList.remove('hidden');
          return;
        }

        const items = users.map((u) => {
          const item = el('div', 'search-result-item');
          const left = el('div');
          left.appendChild(el('div', 'list-item-title', u.full_name));
          left.appendChild(el('div', 'list-item-sub', `@${u.username}${u.email ? ` · ${u.email}` : ''}`));
          item.appendChild(left);
          item.addEventListener('click', () => {
            selectedUserId = u.id;
            searchInput.value = u.username;
            searchResults.classList.add('hidden');
          });
          return item;
        });

        searchResults.replaceChildren(...items);
        searchResults.classList.remove('hidden');
      } catch {
        searchResults.classList.add('hidden');
      }
    }, 250);
  });

  sendInviteBtn?.addEventListener('click', async () => {
    setAlert(membersAlert, '');
    const identifier = searchInput.value.trim();
    const role = roleSelect.value || 'member';

    if (!selectedUserId && !identifier) {
      setAlert(membersAlert, 'Enter a username or email to invite.');
      return;
    }

    sendInviteBtn.disabled = true;
    try {
      await apiRequest(`/api/projects/${projectId}/invitations`, {
        method: 'POST',
        body: selectedUserId ? { userId: selectedUserId, role } : { identifier, role }
      });
      selectedUserId = null;
      searchInput.value = '';
      searchResults.classList.add('hidden');
      setAlert(membersAlert, 'Invitation sent successfully.', 'success');
      await loadMembers();
    } catch (err) {
      setAlert(membersAlert, err.message);
    } finally {
      sendInviteBtn.disabled = false;
    }
  });

  modalBtn?.addEventListener('click', async () => {
    setAlert(membersAlert, '');
    openModal('members-modal');
    await loadMembers();
  });

  return {
    loadMembers,
    getAcceptedMembers: () => members.filter((m) => m.invitation_status === 'accepted')
  };
}
