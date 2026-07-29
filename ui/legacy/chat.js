let chatConversationsRequest = null;
let chatConversationsLoaded = false;
let chatMessagePollingTimer = null;
let chatQuickOpen = false;
let chatPipConversationId = null;
let chatPipMessages = [];
let chatPipSignature = '';
let chatPipPendingFiles = [];
let chatPipPendingSamba = [];
let chatSambaPickerTarget = 'main';
let chatMinimizedConversationIds = [];
let chatTypingConversationId = null;
let chatTypingHeartbeatTimer = null;
let chatTypingIdleTimer = null;
let chatTypingRequestChain = Promise.resolve();
let chatMobileConversationOpen = false;

const chatTr = (key, params = {}) => window.RemoteeI18n?.t(key, params) || key;
const chatLocale = () => window.RemoteeI18n?.getLocale?.() || Intl.DateTimeFormat().resolvedOptions().locale;

function stopChatPolling() {
  stopChatTyping();
  if (chatMessagePollingTimer) window.clearInterval(chatMessagePollingTimer);
  chatMessagePollingTimer = null;
  chatConversationsRequest = null;
  chatConversationsLoaded = false;
  chatQuickOpen = false;
  chatPipConversationId = null;
  chatPipMessages = [];
  chatPipSignature = '';
  chatPipPendingFiles = [];
  chatPipPendingSamba = [];
  chatSambaPickerTarget = 'main';
  chatMinimizedConversationIds = [];
  chatMobileConversationOpen = false;
  $('#chat-quick-panel')?.classList.add('hidden');
  $('#chat-quick-button')?.setAttribute('aria-expanded', 'false');
  $('#chat-pip')?.classList.add('hidden');
  $('#samba-picker-modal')?.classList.add('hidden');
  renderChatBubbles();
}

function startChatPolling() {
  void loadChatConversations(true).catch(() => {});
  if (chatMessagePollingTimer) window.clearInterval(chatMessagePollingTimer);
  chatMessagePollingTimer = window.setInterval(async () => {
    if (!state.user || document.hidden) return;
    const requests = [];
    if (isMounted('chat') && state.chatConversationId) requests.push(loadChatMessages(true));
    if (chatPipConversationId) requests.push(loadPipMessages(true));
    if (requests.length) await Promise.allSettled(requests);
  }, 3000);
}

function chatClock(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const options = date.toDateString() === new Date().toDateString()
    ? { hour: '2-digit', minute: '2-digit' }
    : { day: '2-digit', month: '2-digit' };
  return window.RemoteeI18n?.formatDate(date, options) || '';
}

function currentChatConversation() {
  return state.chatConversations.find((item) => Number(item.id) === Number(state.chatConversationId)) || null;
}

function syncChatMobileLayout() {
  const workspace = $('.chat-workspace');
  if (!workspace) return;
  const conversationOpen = chatMobileConversationOpen && Boolean(currentChatConversation());
  workspace.classList.toggle('is-conversation-open', conversationOpen);
  workspace.dataset.mobileView = conversationOpen ? 'conversation' : 'list';
}

function showChatConversationList() {
  chatMobileConversationOpen = false;
  syncChatMobileLayout();
  window.setTimeout(() => $('#chat-search')?.focus({ preventScroll: true }), 20);
}

function chatTypingText(conversation) {
  const names = (conversation?.typingUsers || []).map((user) => String(user.displayName || '').trim()).filter(Boolean);
  if (!names.length) return '';
  if (names.length === 1) return chatTr('chat.typingOne', { name: names[0] });
  if (names.length === 2) return chatTr('chat.typingTwo', { first: names[0], second: names[1] });
  return chatTr('chat.typingMany', { name: names[0], count: names.length - 1 });
}

function updateChatTypingIndicator(element, conversation) {
  if (!element) return;
  const text = chatTypingText(conversation);
  element.textContent = text;
  element.classList.toggle('hidden', !text);
}

function renderChatTypingIndicators() {
  updateChatTypingIndicator($('#chat-typing-indicator'), currentChatConversation());
  updateChatTypingIndicator($('#chat-pip-typing-indicator'), currentPipConversation());
}

function queueChatTypingUpdate(conversationId, typing) {
  if (!state.user || !conversationId) return;
  chatTypingRequestChain = chatTypingRequestChain
    .catch(() => {})
    .then(() => api(`/api/chat/conversations/${conversationId}/typing`, {
      method: 'PUT',
      body: JSON.stringify({ typing })
    }))
    .catch(() => {});
}

function stopChatTyping(conversationId = null) {
  if (conversationId && Number(conversationId) !== Number(chatTypingConversationId)) return;
  if (chatTypingHeartbeatTimer) window.clearInterval(chatTypingHeartbeatTimer);
  if (chatTypingIdleTimer) window.clearTimeout(chatTypingIdleTimer);
  chatTypingHeartbeatTimer = null;
  chatTypingIdleTimer = null;
  const activeConversationId = chatTypingConversationId;
  chatTypingConversationId = null;
  if (activeConversationId) queueChatTypingUpdate(activeConversationId, false);
}

function beginChatTyping(conversationId) {
  const id = Number(conversationId);
  if (!id || !state.user) return;
  if (chatTypingConversationId && Number(chatTypingConversationId) !== id) stopChatTyping();
  if (!chatTypingConversationId) {
    chatTypingConversationId = id;
    queueChatTypingUpdate(id, true);
    chatTypingHeartbeatTimer = window.setInterval(() => {
      if (Number(chatTypingConversationId) === id) queueChatTypingUpdate(id, true);
    }, 2000);
  }
  if (chatTypingIdleTimer) window.clearTimeout(chatTypingIdleTimer);
  chatTypingIdleTimer = window.setTimeout(() => stopChatTyping(id), 2500);
}

function updateChatBadge(unreadCount) {
  const total = Math.max(0, Number(unreadCount) || 0);
  for (const badge of [$('#chat-nav-badge'), $('#chat-unread-total'), $('#chat-topbar-badge')].filter(Boolean)) {
    badge.textContent = total > 99 ? '99+' : String(total);
    badge.classList.toggle('hidden', total === 0);
  }
  if ($('#chat-quick-unread')) $('#chat-quick-unread').textContent = chatTr('count.new', { count: total });
  $('#chat-quick-button')?.classList.toggle('has-unread', total > 0);
}

function addIncomingChatNotification(conversation) {
  const notificationId = `chat-${conversation.id}-${conversation.lastMessageId}`;
  if (state.notifications.some((item) => item.id === notificationId)) return;
  addNotification({
    id: notificationId,
    condition: `chat-${conversation.id}`,
    type: 'chat',
    conversationId: Number(conversation.id),
    title: chatTr('chat.incomingTitle', { name: conversation.lastSenderName || conversation.name }),
    message: conversation.lastMessage || chatTr('chat.attachmentSent'),
    severity: 'message',
    createdAt: new Date(conversation.lastMessageAt).getTime() || Date.now()
  });
}

function renderChatQuickList() {
  const list = $('#chat-quick-list');
  if (!list) return;
  const conversations = state.chatConversations.slice(0, 8);
  list.innerHTML = conversations.length ? conversations.map((conversation) => {
    const typing = chatTypingText(conversation);
    return `<button class="chat-quick-item" type="button" data-open-chat-pip="${conversation.id}">
      <span class="chat-avatar ${conversation.group ? 'is-group' : ''}">${conversation.group ? '♟' : escapeHtml(initials(conversation.name))}</span>
      <span><strong>${escapeHtml(conversation.name)}</strong><small class="${typing ? 'is-typing' : ''}">${escapeHtml(typing || conversation.lastMessage || chatTr('chat.noMessagesYet'))}</small></span>
      <span class="chat-quick-meta"><time>${escapeHtml(chatClock(conversation.lastMessageAt))}</time>${conversation.unreadCount ? `<b>${conversation.unreadCount > 99 ? '99+' : conversation.unreadCount}</b>` : ''}</span>
    </button>`;
  }).join('') : '<div class="notification-empty"><span>✉</span><strong>Chưa có cuộc trò chuyện</strong><p>Nhắn trực tiếp từ danh sách người dùng để bắt đầu.</p></div>';
}

function renderChatConversations() {
  if (!isMounted('chat')) return;
  const query = ($('#chat-search')?.value || '').trim().toLocaleLowerCase(chatLocale());
  const conversations = state.chatConversations.filter((item) => `${item.name} ${item.memberNames || ''}`.toLocaleLowerCase(chatLocale()).includes(query));
  $('#chat-conversation-list').innerHTML = conversations.length ? conversations.map((conversation) => {
    const active = Number(conversation.id) === Number(state.chatConversationId);
    const typing = chatTypingText(conversation);
    const preview = typing || conversation.lastMessage || (conversation.group ? chatTr('chat.memberCount', { count: conversation.memberCount }) : chatTr('chat.noMessagesYet'));
    const unread = Number(conversation.unreadCount) || 0;
    return `<button class="chat-conversation ${active ? 'active' : ''}" type="button" data-chat-conversation="${conversation.id}">
      <span class="chat-avatar ${conversation.group ? 'is-group' : ''}">${conversation.group ? '♟' : escapeHtml(initials(conversation.name))}</span>
      <span class="chat-conversation-copy"><span><strong>${escapeHtml(conversation.name)}</strong><time>${escapeHtml(chatClock(conversation.lastMessageAt))}</time></span><small class="${typing ? 'is-typing' : ''}">${escapeHtml(preview)}</small></span>
      ${unread ? `<b class="chat-unread-badge">${unread > 99 ? '99+' : unread}</b>` : ''}
    </button>`;
  }).join('') : `<div class="chat-list-empty">${query ? chatTr('chat.noConversationMatch') : chatTr('chat.noConversationsAny')}</div>`;
  renderChatHeader();
  renderChatTypingIndicators();
  syncChatMobileLayout();
}

function renderChatHeader() {
  if (!isMounted('chat')) return;
  const conversation = currentChatConversation();
  const enabled = Boolean(conversation);
  for (const selector of ['#chat-message-input', '#chat-attach-button', '#chat-samba-button', '#chat-send-button']) $(selector).disabled = !enabled;
  if (!conversation) {
    $('#chat-header-avatar').textContent = '?';
    $('#chat-header-avatar').className = 'chat-avatar';
    $('#chat-header-name').textContent = chatTr('chat.chooseConversation');
    $('#chat-header-members').textContent = chatTr('chat.messagesHere');
    return;
  }
  $('#chat-header-avatar').textContent = conversation.group ? '♟' : initials(conversation.name);
  $('#chat-header-avatar').className = `chat-avatar ${conversation.group ? 'is-group' : ''}`;
  $('#chat-header-name').textContent = conversation.name;
  $('#chat-header-members').textContent = conversation.group ? `${chatTr('chat.memberCount', { count: conversation.memberCount })} · ${conversation.memberNames}` : conversation.memberNames;
}

function renderChatAttachments(attachments = []) {
  if (!attachments.length) return '';
  return `<div class="chat-attachments">${attachments.map((attachment) => {
    const name = escapeHtml(attachment.name);
    const url = escapeHtml(attachment.url);
    const downloadUrl = escapeHtml(attachment.downloadUrl);
    const meta = `${escapeHtml(formatBytes(attachment.size))}${attachment.source === 'samba' ? ' · Storage' : ''}`;
    if (String(attachment.mimeType).startsWith('image/')) return `<figure class="chat-media"><button class="chat-image-preview" type="button" data-chat-image-preview="${url}" data-chat-image-name="${name}" aria-label="${escapeHtml(chatTr('chat.openImage', { name: attachment.name }))}"><img src="${url}" alt="${name}" loading="lazy" /></button><figcaption><span title="${name}">${name}</span><small>${meta}</small></figcaption></figure>`;
    if (String(attachment.mimeType).startsWith('video/')) return `<figure class="chat-media chat-video"><video src="${url}" controls preload="metadata"></video><figcaption><a href="${downloadUrl}">${name}</a><small>${meta}</small></figcaption></figure>`;
    return `<a class="chat-file-card" href="${downloadUrl}"><span>▱</span><span><strong>${name}</strong><small>${meta}</small></span><b>↓</b></a>`;
  }).join('')}</div>`;
}

function scrollChatListToBottom(list) {
  const scroll = () => {
    if (list.isConnected) list.scrollTop = list.scrollHeight;
  };

  // Wait for the newly rendered messages to participate in layout. A second
  // frame also covers the chat panel becoming visible after navigation.
  requestAnimationFrame(() => {
    scroll();
    requestAnimationFrame(scroll);
  });

  // Attachment dimensions can become known after the first layout and extend
  // the list, so keep the newest message visible when that media settles.
  list.querySelectorAll('img, video').forEach((media) => {
    const ready = media.tagName === 'IMG' ? media.complete : media.readyState >= 1;
    if (ready) return;
    const scrollIfPresent = () => { if (media.isConnected) scroll(); };
    media.addEventListener(media.tagName === 'IMG' ? 'load' : 'loadedmetadata', scrollIfPresent, { once: true });
    media.addEventListener('error', scrollIfPresent, { once: true });
  });
}

function currentPipConversation() {
  return state.chatConversations.find((item) => Number(item.id) === Number(chatPipConversationId)) || null;
}

function closeChatQuickPanel() {
  chatQuickOpen = false;
  $('#chat-quick-panel')?.classList.add('hidden');
  $('#chat-quick-button')?.setAttribute('aria-expanded', 'false');
}

function toggleChatQuickPanel() {
  chatQuickOpen = !chatQuickOpen;
  $('#chat-quick-panel')?.classList.toggle('hidden', !chatQuickOpen);
  $('#chat-quick-button')?.setAttribute('aria-expanded', String(chatQuickOpen));
  if (chatQuickOpen) {
    closeNotificationPanel();
    renderChatQuickList();
  }
}

function closeChatPip() {
  stopChatTyping(chatPipConversationId);
  if (chatSambaPickerTarget === 'pip') closeChatSambaPicker();
  chatPipConversationId = null;
  chatPipMessages = [];
  chatPipSignature = '';
  chatPipPendingFiles = [];
  chatPipPendingSamba = [];
  renderChatPendingFiles('pip');
  $('#chat-pip')?.classList.add('hidden');
  renderChatBubbles();
}

function minimizeChatPip() {
  const conversationId = Number(chatPipConversationId);
  if (!conversationId) return;
  chatMinimizedConversationIds = chatMinimizedConversationIds.filter((id) => Number(id) !== conversationId);
  chatMinimizedConversationIds.push(conversationId);
  closeChatPip();
}

function renderChatBubbles() {
  const container = $('#chat-bubbles');
  if (!container) return;
  const conversations = chatMinimizedConversationIds
    .map((id) => state.chatConversations.find((item) => Number(item.id) === Number(id)))
    .filter(Boolean);
  container.classList.toggle('hidden', conversations.length === 0);
  container.classList.toggle('has-open-pip', Boolean(chatPipConversationId));
  container.innerHTML = conversations.map((conversation) => `<button class="chat-bubble-button" type="button" data-chat-bubble="${conversation.id}" title="${escapeHtml(chatTr('chat.openWith', { name: conversation.name }))}" aria-label="${escapeHtml(chatTr('chat.openWith', { name: conversation.name }))}">
    <span class="chat-avatar ${conversation.group ? 'is-group' : ''}">${conversation.group ? '♟' : escapeHtml(initials(conversation.name))}</span>
    ${conversation.unreadCount ? `<b>${conversation.unreadCount > 99 ? '99+' : conversation.unreadCount}</b>` : ''}
  </button>`).join('');
}

function renderPipHeader() {
  const conversation = currentPipConversation();
  if (!conversation) return;
  $('#chat-pip-avatar').textContent = conversation.group ? '♟' : initials(conversation.name);
  $('#chat-pip-avatar').className = `chat-avatar ${conversation.group ? 'is-group' : ''}`;
  $('#chat-pip-name').textContent = conversation.name;
  $('#chat-pip-members').textContent = conversation.group ? chatTr('chat.memberCount', { count: conversation.memberCount }) : chatTr('presence.online');
  renderChatTypingIndicators();
}

function renderPipMessages(forceScroll = false) {
  const list = $('#chat-pip-messages');
  if (!list || !chatPipConversationId) return;
  const wasNearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
  list.innerHTML = chatPipMessages.length ? chatPipMessages.map((message) => {
    const own = Number(message.senderId) === Number(state.user.id);
    const hasAttachments = !message.revoked && Boolean(message.attachments?.length);
    return `<article class="chat-pip-message ${own ? 'is-own' : ''} ${hasAttachments ? 'has-attachments' : ''}"><span class="chat-pip-sender">${own ? '' : escapeHtml(message.senderName)}</span><div>${message.revoked ? `<p class="chat-revoked-text">${escapeHtml(chatTr('chat.revokedMessage'))}</p>` : `${message.content ? `<p>${escapeHtml(message.content)}</p>` : ''}${renderChatAttachments(message.attachments)}`}<time>${escapeHtml(chatClock(message.createdAt))}${message.edited && !message.revoked ? ` · ${chatTr('chat.edited')}` : ''}</time></div></article>`;
  }).join('') : `<div class="chat-list-empty">${escapeHtml(chatTr('chat.noMessagesGreeting'))}</div>`;
  if (forceScroll || wasNearBottom) scrollChatListToBottom(list);
}

async function loadPipMessages(quiet = false) {
  const conversationId = chatPipConversationId;
  if (!conversationId) return;
  const data = await api(`/api/chat/conversations/${conversationId}/messages`);
  if (Number(conversationId) !== Number(chatPipConversationId)) return;
  const messages = data.messages || [];
  const signature = messages.map((message) => `${message.id}:${message.updatedAt}:${message.revoked}:${(message.attachments || []).map((item) => item.id).join(',')}`).join('|');
  const changed = signature !== chatPipSignature;
  chatPipMessages = messages;
  chatPipSignature = signature;
  const conversation = currentPipConversation();
  if (conversation) conversation.unreadCount = 0;
  updateChatBadge(state.chatConversations.reduce((total, item) => total + (Number(item.unreadCount) || 0), 0));
  renderChatQuickList();
  if (changed || !quiet) renderPipMessages(!quiet);
}

async function openChatPip(conversationId) {
  closeChatQuickPanel();
  if (!state.chatConversations.some((item) => Number(item.id) === Number(conversationId))) await loadChatConversations(true, true);
  const conversation = state.chatConversations.find((item) => Number(item.id) === Number(conversationId));
  if (!conversation) { toast(chatTr('chat.noConversationFound')); return; }
  if (chatPipConversationId && Number(chatPipConversationId) !== Number(conversationId)) minimizeChatPip();
  chatMinimizedConversationIds = chatMinimizedConversationIds.filter((id) => Number(id) !== Number(conversationId));
  chatPipConversationId = Number(conversationId);
  chatPipMessages = [];
  chatPipSignature = '';
  chatPipPendingFiles = [];
  chatPipPendingSamba = [];
  renderPipHeader();
  renderChatPendingFiles('pip');
  $('#chat-pip-messages').innerHTML = `<div class="chat-list-empty">${escapeHtml(chatTr('chat.loadingMessages'))}</div>`;
  $('#chat-pip-input').value = '';
  $('#chat-pip').classList.remove('hidden');
  renderChatBubbles();
  try {
    await loadPipMessages();
    await loadChatConversations(true);
    $('#chat-pip-input').focus();
  } catch (error) { toast(error.message); closeChatPip(); }
}

async function sendPipMessage(event) {
  event.preventDefault();
  const conversationId = chatPipConversationId;
  const content = $('#chat-pip-input').value.trim();
  const uploadFiles = [...chatPipPendingFiles];
  const sambaFiles = [...chatPipPendingSamba];
  if (!conversationId || (!content && !uploadFiles.length && !sambaFiles.length)) return;
  stopChatTyping(conversationId);
  const button = $('#chat-pip-send');
  const controls = [button, $('#chat-pip-attach-button'), $('#chat-pip-samba-button'), $('#chat-pip-file-input')].filter(Boolean);
  controls.forEach((control) => { control.disabled = true; });
  button.textContent = '…';
  try {
    await postChatMessage(conversationId, content, uploadFiles, sambaFiles);
    if (Number(conversationId) === Number(chatPipConversationId)) {
      $('#chat-pip-input').value = '';
      chatPipPendingFiles = [];
      chatPipPendingSamba = [];
      renderChatPendingFiles('pip');
      await Promise.all([loadPipMessages(), loadChatConversations(true, true)]);
    } else {
      await loadChatConversations(true, true);
    }
  } catch (error) { toast(error.message); }
  finally {
    controls.forEach((control) => { control.disabled = false; });
    button.textContent = '➤';
  }
}

async function startDirectChat(userId) {
  if (!userId || Number(userId) === Number(state.user?.id)) return;
  try {
    const data = await api('/api/chat/conversations', { method: 'POST', body: JSON.stringify({ memberIds: [Number(userId)], name: '' }) });
    await loadChatConversations(true, true);
    await openChatPip(data.id);
  } catch (error) { toast(error.message); }
}

async function expandPipChat() {
  const conversationId = chatPipConversationId;
  if (!conversationId) return;
  closeChatPip();
  await navigate('chat');
  chatMobileConversationOpen = true;
  syncChatMobileLayout();
  if (Number(state.chatConversationId) !== Number(conversationId)) await selectChatConversation(conversationId);
}

function renderChatMessages(forceScroll = false) {
  if (!isMounted('chat')) return;
  const list = $('#chat-message-list');
  const conversation = currentChatConversation();
  if (!conversation) {
    list.innerHTML = `<div class="chat-welcome"><span>✦</span><strong>${escapeHtml(chatTr('chat.startExchange'))}</strong><p>${escapeHtml(chatTr('chat.chooseFromLeft'))}</p></div>`;
    return;
  }
  const wasNearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 120;
  list.innerHTML = state.chatMessages.length ? state.chatMessages.map((message) => {
    const own = Number(message.senderId) === Number(state.user.id);
    const revoked = Boolean(message.revoked);
    const hasAttachments = !revoked && Boolean(message.attachments?.length);
    const sender = conversation.group && !own ? `<strong class="chat-message-sender">${escapeHtml(message.senderName)}</strong>` : '';
    const actions = `<span class="chat-message-actions">${own && !revoked && message.content ? `<button type="button" data-chat-edit="${message.id}">${escapeHtml(chatTr('chat.edit'))}</button>` : ''}<button type="button" data-chat-delete="${message.id}">${escapeHtml(chatTr('chat.delete'))}</button>${own && !revoked ? `<button type="button" data-chat-revoke="${message.id}">${escapeHtml(chatTr('chat.revoke'))}</button>` : ''}</span>`;
    return `<article class="chat-message ${own ? 'is-own' : ''} ${revoked ? 'is-revoked' : ''} ${hasAttachments ? 'has-attachments' : ''}">${!own ? `<span class="chat-avatar chat-message-avatar">${escapeHtml(initials(message.senderName))}</span>` : ''}<div class="chat-bubble">${sender}${revoked ? `<p class="chat-revoked-text">${escapeHtml(chatTr('chat.revokedMessage'))}</p>` : `${message.content ? `<p>${escapeHtml(message.content)}</p>` : ''}${renderChatAttachments(message.attachments)}`}<footer><time>${escapeHtml(chatClock(message.createdAt))}</time>${message.edited && !revoked ? '<span>Đã sửa</span>' : ''}${actions}</footer></div></article>`;
  }).join('') : `<div class="chat-welcome"><span>✉</span><strong>${escapeHtml(chatTr('chat.emptyConversationTitle'))}</strong><p>${escapeHtml(chatTr('chat.emptyConversationDetail'))}</p></div>`;
  if (forceScroll || wasNearBottom) scrollChatListToBottom(list);
}

function chatPendingCollections(target = 'main') {
  return target === 'pip'
    ? { uploadFiles: chatPipPendingFiles, sambaFiles: chatPipPendingSamba }
    : { uploadFiles: state.chatPendingFiles, sambaFiles: state.chatPendingSamba };
}

function renderChatPendingFiles(target = 'main') {
  if (target === 'main' && !isMounted('chat')) return;
  const panel = $(target === 'pip' ? '#chat-pip-pending-files' : '#chat-pending-files');
  if (!panel) return;
  const { uploadFiles, sambaFiles } = chatPendingCollections(target);
  const entries = [
    ...uploadFiles.map((file, index) => ({ type: 'upload', index, name: file.name, size: file.size, source: chatTr('chat.deviceSource') })),
    ...sambaFiles.map((file, index) => ({ type: 'samba', index, name: file.name, size: file.size, source: 'Storage' }))
  ];
  panel.classList.toggle('hidden', entries.length === 0);
  panel.innerHTML = entries.map((entry) => `<span class="chat-pending-file"><i>${entry.type === 'samba' ? '▤' : '▱'}</i><span><strong>${escapeHtml(entry.name)}</strong><small>${escapeHtml(formatBytes(entry.size))} · ${entry.source}</small></span><button type="button" data-chat-remove-file="${entry.type}:${entry.index}" data-chat-pending-target="${target}" aria-label="${escapeHtml(chatTr('chat.removeFile', { name: entry.name }))}">×</button></span>`).join('');
}

async function loadChatConversations(quiet = false, force = false) {
  if (!state.user) return;
  if (chatConversationsLoaded && !force) {
    updateChatBadge(state.chatConversations.reduce((total, item) => total + (Number(item.unreadCount) || 0), 0));
    renderChatQuickList();
    renderChatBubbles();
    renderChatConversations();
    renderChatTypingIndicators();
    if (isMounted('chat') && !quiet && !state.chatConversations.length) renderChatMessages();
    return;
  }
  if (chatConversationsRequest) return chatConversationsRequest;

  const userId = Number(state.user.id);
  const request = (async () => {
    const data = await api('/api/chat/conversations');
    if (!state.user || Number(state.user.id) !== userId) return;
    const previous = new Map(state.chatConversations.map((item) => [Number(item.id), item]));
    const conversations = data.conversations || [];
    if (chatConversationsLoaded) {
      conversations.forEach((conversation) => {
        const oldMessageId = Number(previous.get(Number(conversation.id))?.lastMessageId) || 0;
        const hasNewIncoming = Number(conversation.lastMessageId) > oldMessageId &&
          Number(conversation.lastSenderId) !== Number(state.user.id) && Number(conversation.unreadCount) > 0;
        const alreadyOpen = Number(chatPipConversationId) === Number(conversation.id) ||
          (isMounted('chat') && Number(state.chatConversationId) === Number(conversation.id));
        if (hasNewIncoming && !alreadyOpen) addIncomingChatNotification(conversation);
      });
    }
    chatConversationsLoaded = true;
    state.chatConversations = conversations;
    chatMinimizedConversationIds = chatMinimizedConversationIds.filter((id) => conversations.some((item) => Number(item.id) === Number(id)));
    if (state.chatConversationId && !currentChatConversation()) state.chatConversationId = null;
    if (isMounted('chat') && !state.chatConversationId && state.chatConversations.length) state.chatConversationId = state.chatConversations[0].id;
    updateChatBadge(data.unreadCount || 0);
    renderChatQuickList();
    renderChatBubbles();
    renderChatConversations();
    renderChatTypingIndicators();
    if (isMounted('chat') && !quiet && !state.chatConversations.length) renderChatMessages();
  })();

  chatConversationsRequest = request;
  try {
    return await request;
  } finally {
    if (chatConversationsRequest === request) chatConversationsRequest = null;
  }
}

async function loadChatMessages(quiet = false) {
  const conversationId = state.chatConversationId;
  if (!conversationId) { state.chatMessages = []; state.chatMessageSignature = ''; renderChatMessages(); return; }
  const data = await api(`/api/chat/conversations/${conversationId}/messages`);
  if (!isMounted('chat') || Number(conversationId) !== Number(state.chatConversationId)) return;
  const messages = data.messages || [];
  const signature = messages.map((message) => `${message.id}:${message.updatedAt}:${message.revoked}:${(message.attachments || []).map((item) => item.id).join(',')}`).join('|');
  const changed = signature !== state.chatMessageSignature;
  state.chatMessages = messages;
  state.chatMessageSignature = signature;
  const conversation = currentChatConversation();
  if (conversation) conversation.unreadCount = 0;
  if (changed || !quiet) renderChatMessages(!quiet);
  renderChatConversations();
}

async function loadChat() {
  chatMobileConversationOpen = false;
  syncChatMobileLayout();
  const [usersData] = await Promise.all([api('/api/chat/users'), loadChatConversations()]);
  if (!isMounted('chat')) return;
  state.chatUsers = usersData.users || [];
  renderChatUserOptions();
  await loadChatMessages();
}

async function selectChatConversation(id) {
  chatMobileConversationOpen = true;
  syncChatMobileLayout();
  if (Number(id) === Number(state.chatConversationId)) return;
  stopChatTyping(state.chatConversationId);
  state.chatConversationId = Number(id);
  state.chatMessages = [];
  state.chatMessageSignature = '';
  state.chatPendingFiles = [];
  state.chatPendingSamba = [];
  renderChatPendingFiles();
  renderChatConversations();
  $('#chat-message-list').innerHTML = `<div class="chat-list-empty">${escapeHtml(chatTr('chat.loadingMessages'))}</div>`;
  try { await loadChatMessages(); } catch (error) { toast(error.message); }
}

function renderChatUserOptions() {
  const panel = $('#chat-user-options');
  if (!panel) return;
  const query = ($('#chat-user-search')?.value || '').trim().toLocaleLowerCase(chatLocale());
  const users = state.chatUsers.filter((user) => `${user.displayName} ${user.username}`.toLocaleLowerCase(chatLocale()).includes(query));
  panel.innerHTML = users.length ? users.map((user) => `<label class="chat-user-option"><input type="checkbox" value="${user.id}" data-chat-user-choice ${state.chatSelectedUserIds.includes(Number(user.id)) ? 'checked' : ''} /><span class="chat-avatar">${escapeHtml(initials(user.displayName))}</span><span><strong>${escapeHtml(user.displayName)}</strong><small>@${escapeHtml(user.username)}</small></span></label>`).join('') : `<div class="chat-list-empty">${escapeHtml(chatTr('chat.noUserMatch'))}</div>`;
  updateChatGroupNameField();
}

function updateChatGroupNameField() {
  const group = state.chatSelectedUserIds.length > 1;
  $('#chat-group-name-label')?.classList.toggle('hidden', !group);
  if ($('#chat-group-name')) $('#chat-group-name').required = group;
}

function openNewChatModal() {
  state.chatSelectedUserIds = [];
  $('#chat-group-name').value = '';
  $('#chat-user-search').value = '';
  renderChatUserOptions();
  if (window.RemoteeModalHost) window.RemoteeModalHost.open('new-chat-modal', { focus: '#chat-user-search', replace: true });
  else {
    $('#new-chat-modal')?.classList.remove('hidden');
    window.setTimeout(() => $('#chat-user-search')?.focus(), 20);
  }
}

function closeNewChatModal() {
  if (window.RemoteeModalHost) window.RemoteeModalHost.close('new-chat-modal');
  else $('#new-chat-modal')?.classList.add('hidden');
}

async function createChat(event) {
  event.preventDefault();
  if (!state.chatSelectedUserIds.length) { toast(chatTr('chat.selectUser')); return; }
  const button = $('#create-chat-button');
  button.disabled = true;
  try {
    const data = await api('/api/chat/conversations', { method: 'POST', body: JSON.stringify({ memberIds: state.chatSelectedUserIds, name: $('#chat-group-name').value.trim() }) });
    closeNewChatModal();
    await loadChatConversations(false, true);
    const changed = Number(data.id) !== Number(state.chatConversationId);
    state.chatConversationId = Number(data.id);
    state.chatMessageSignature = '';
    renderChatConversations();
    await loadChatMessages(!changed);
  } catch (error) { toast(error.message); }
  finally { button.disabled = false; }
}

function renderChatSambaBreadcrumb() {
  const parts = String(state.chatSambaPath || '').split('/').filter(Boolean);
  const crumbs = ['<button class="file-crumb file-crumb-root" type="button" data-chat-samba-open="">Storage</button>'];
  parts.forEach((part, index) => crumbs.push(`<span class="file-crumb-separator">/</span><button class="file-crumb" type="button" data-chat-samba-open="${escapeHtml(parts.slice(0, index + 1).join('/'))}">${escapeHtml(part)}</button>`));
  $('#chat-samba-breadcrumb').innerHTML = crumbs.join('');
}

function chatSambaIconMarkup(directory) {
  return uiIcon(directory ? 'folder' : 'file');
}

function chatSambaFileOpenUrl(item) {
  const previewKind = typeof filePreviewKind === 'function' ? filePreviewKind(item) : '';
  const endpoint = previewKind === 'image' || previewKind === 'video'
    ? '/api/files/media'
    : '/api/files/download';
  const url = new URL(endpoint, window.location.origin);
  url.searchParams.set('volume', 'samba');
  url.searchParams.set('path', item.path);
  return `${url.pathname}${url.search}`;
}

function openChatSambaFile(path) {
  const item = state.chatSambaItems.find((file) => file.path === path && !file.directory);
  if (!item) return;
  window.open(chatSambaFileOpenUrl(item), '_blank', 'noopener');
}

function renderChatSambaItems() {
  if (!$('#chat-samba-list')) return;
  renderChatSambaBreadcrumb();
  const { sambaFiles } = chatPendingCollections(chatSambaPickerTarget);
  $('#chat-samba-list').innerHTML = state.chatSambaItems.length ? state.chatSambaItems.map((item) => {
    const selected = sambaFiles.some((file) => file.path === item.path);
    const openAttribute = item.directory
      ? `data-chat-samba-open="${escapeHtml(item.path)}"`
      : `data-chat-samba-file-open="${escapeHtml(item.path)}"`;
    const openLabel = chatTr(item.directory ? 'chat.openFolder' : 'chat.openFile', { name: item.name });
    return `<div class="chat-samba-item"><span class="chat-samba-icon ${item.directory ? 'is-directory' : 'is-file'}">${chatSambaIconMarkup(item.directory)}</span><button class="chat-samba-name" type="button" ${openAttribute} aria-label="${escapeHtml(openLabel)}" title="${escapeHtml(openLabel)}"><strong>${escapeHtml(item.name)}</strong><small>${item.directory ? 'Thư mục' : escapeHtml(formatBytes(item.size))}</small></button>${item.directory ? '' : `<button class="button button-small ${selected ? 'button-secondary' : 'button-primary'}" type="button" data-chat-samba-select="${escapeHtml(item.path)}" ${selected ? 'disabled' : ''}>${escapeHtml(chatTr(selected ? 'chat.selected' : 'chat.select'))}</button>`}</div>`;
  }).join('') : `<div class="chat-list-empty">${escapeHtml(tr('storage.emptyFolder'))}</div>`;
}

async function loadChatSamba(path = '') {
  state.chatSambaPath = path;
  $('#chat-samba-list').innerHTML = '<div class="chat-list-empty">Đang tải…</div>';
  const data = await api(`/api/files?path=${encodeURIComponent(path)}`);
  state.chatSambaPath = data.path || '';
  state.chatSambaItems = data.items || [];
  renderChatSambaItems();
}

async function openChatSambaPicker(target = 'main') {
  chatSambaPickerTarget = target;
  $('#samba-picker-modal').classList.remove('hidden');
  try { await loadChatSamba(''); } catch (error) { toast(error.message); closeChatSambaPicker(); }
}

function closeChatSambaPicker() {
  $('#samba-picker-modal')?.classList.add('hidden');
  chatSambaPickerTarget = 'main';
}

function chooseChatSambaFile(path) {
  const item = state.chatSambaItems.find((file) => file.path === path && !file.directory);
  const { uploadFiles, sambaFiles } = chatPendingCollections(chatSambaPickerTarget);
  if (!item || uploadFiles.length + sambaFiles.length >= 10) { toast(chatTr('chat.maxFiles')); return; }
  if (!sambaFiles.some((file) => file.path === path)) sambaFiles.push(item);
  renderChatPendingFiles(chatSambaPickerTarget);
  renderChatSambaItems();
}

function addChatUploadFiles(fileList, target = 'main') {
  const { uploadFiles, sambaFiles } = chatPendingCollections(target);
  const before = uploadFiles.length;
  for (const file of [...fileList]) {
    if (uploadFiles.length + sambaFiles.length >= 10) break;
    if (!uploadFiles.some((item) => item.name === file.name && item.size === file.size && item.lastModified === file.lastModified)) uploadFiles.push(file);
  }
  if (uploadFiles.length - before < fileList.length) toast(chatTr('chat.filesSkipped'));
  renderChatPendingFiles(target);
}

function removeChatPendingFile(value, target = 'main') {
  const [type, indexValue] = String(value).split(':');
  const index = Number(indexValue);
  const { uploadFiles, sambaFiles } = chatPendingCollections(target);
  if (type === 'upload') uploadFiles.splice(index, 1);
  if (type === 'samba') sambaFiles.splice(index, 1);
  renderChatPendingFiles(target);
}

async function postChatMessage(conversationId, content, uploadFiles, sambaFiles) {
  const sambaPaths = sambaFiles.map((item) => item.path);
  if (uploadFiles.length) {
    const form = new FormData();
    form.append('content', content);
    form.append('sambaPaths', JSON.stringify(sambaPaths));
    uploadFiles.forEach((file) => form.append('files', file, file.name));
    await api(`/api/chat/conversations/${conversationId}/uploads`, { method: 'POST', body: form });
    return;
  }
  await api(`/api/chat/conversations/${conversationId}/messages`, { method: 'POST', body: JSON.stringify({ content, sambaPaths }) });
}

async function sendChatMessage(event) {
  event.preventDefault();
  const conversationId = state.chatConversationId;
  const content = $('#chat-message-input').value.trim();
  if (!conversationId || (!content && !state.chatPendingFiles.length && !state.chatPendingSamba.length)) return;
  stopChatTyping(conversationId);
  const button = $('#chat-send-button');
  button.disabled = true;
  button.textContent = chatTr('chat.sending');
  try {
    await postChatMessage(conversationId, content, [...state.chatPendingFiles], [...state.chatPendingSamba]);
    $('#chat-message-input').value = '';
    state.chatPendingFiles = [];
    state.chatPendingSamba = [];
    renderChatPendingFiles();
    await Promise.all([loadChatMessages(), loadChatConversations(true, true)]);
  } catch (error) { toast(error.message); }
  finally { button.disabled = false; button.innerHTML = `${escapeHtml(chatTr('chat.send'))} <span aria-hidden="true">➤</span>`; }
}

async function editChatMessage(id) {
  const message = state.chatMessages.find((item) => Number(item.id) === Number(id));
  if (!message || message.revoked) return;
  const content = await promptAction({ title: chatTr('chat.editTitle'), message: chatTr('chat.editMessage'), label: chatTr('chat.messageContent'), value: message.content, multiline: true, required: true, confirmText: chatTr('chat.saveChanges'), tone: 'info' });
  if (content === null || !content.trim() || content === message.content) return;
  try { await api(`/api/chat/messages/${id}`, { method: 'PUT', body: JSON.stringify({ content: content.trim() }) }); await loadChatMessages(); }
  catch (error) { toast(error.message); }
}

async function deleteChatMessage(id) {
  if (!await confirmAction({ title: chatTr('chat.deleteOwnTitle'), message: chatTr('chat.deleteOwnMessage'), detail: chatTr('chat.deleteOwnDetail'), confirmText: chatTr('chat.deleteOwnConfirm'), tone: 'warning' })) return;
  try { await api(`/api/chat/messages/${id}`, { method: 'DELETE' }); await Promise.all([loadChatMessages(), loadChatConversations(true, true)]); }
  catch (error) { toast(error.message); }
}

async function revokeChatMessage(id) {
  if (!await confirmAction({ title: chatTr('chat.revokeTitle'), message: chatTr('chat.revokeMessage'), detail: chatTr('chat.revokeDetail'), confirmText: chatTr('chat.revokeConfirm'), tone: 'danger' })) return;
  try { await api(`/api/chat/messages/${id}/revoke`, { method: 'POST' }); await Promise.all([loadChatMessages(), loadChatConversations(true, true)]); }
  catch (error) { toast(error.message); }
}

let chatImagePreviewReturnFocus = null;

function openChatImagePreview(trigger) {
  const lightbox = $('#chat-image-lightbox');
  if (!lightbox) return;
  const name = trigger.dataset.chatImageName || chatTr('chat.attachmentImage');
  chatImagePreviewReturnFocus = trigger;
  $('#chat-image-lightbox-image').src = trigger.dataset.chatImagePreview;
  $('#chat-image-lightbox-image').alt = name;
  $('#chat-image-lightbox-caption').textContent = name;
  lightbox.classList.remove('hidden');
  lightbox.setAttribute('aria-hidden', 'false');
  $('#chat-image-lightbox-close').focus({ preventScroll: true });
}

function closeChatImagePreview() {
  const lightbox = $('#chat-image-lightbox');
  if (!lightbox || lightbox.classList.contains('hidden')) return;
  lightbox.classList.add('hidden');
  lightbox.setAttribute('aria-hidden', 'true');
  $('#chat-image-lightbox-image').removeAttribute('src');
  if (chatImagePreviewReturnFocus?.isConnected) chatImagePreviewReturnFocus.focus({ preventScroll: true });
  chatImagePreviewReturnFocus = null;
}

document.addEventListener('click', (event) => {
  const imagePreview = event.target.closest('[data-chat-image-preview]');
  if (imagePreview) openChatImagePreview(imagePreview);
  if (event.target.matches('[data-close-chat-image]') || (event.target.closest('#chat-image-lightbox') && !event.target.closest('#chat-image-lightbox-image'))) closeChatImagePreview();
  if (event.target.closest('#chat-quick-button')) toggleChatQuickPanel();
  const quickConversation = event.target.closest('[data-open-chat-pip]');
  if (quickConversation) openChatPip(Number(quickConversation.dataset.openChatPip));
  if (event.target.closest('[data-open-full-chat]')) { closeChatQuickPanel(); navigate('chat'); }
  if (event.target.closest('#chat-pip-close')) closeChatPip();
  if (event.target.closest('#chat-pip-minimize')) minimizeChatPip();
  if (event.target.closest('#chat-pip-expand')) expandPipChat();
  const chatBubble = event.target.closest('[data-chat-bubble]');
  if (chatBubble) openChatPip(Number(chatBubble.dataset.chatBubble));
  if (chatQuickOpen && !event.target.closest('#chat-quick-center')) closeChatQuickPanel();
  if (event.target.closest('#new-chat-button')) openNewChatModal();
  if (event.target.closest('[data-chat-mobile-back]')) showChatConversationList();
  const conversation = event.target.closest('[data-chat-conversation]');
  if (conversation) selectChatConversation(conversation.dataset.chatConversation);
  if (event.target.closest('#chat-attach-button')) $('#chat-file-input').click();
  if (event.target.closest('#chat-samba-button')) openChatSambaPicker('main');
  if (event.target.closest('#chat-pip-attach-button')) $('#chat-pip-file-input').click();
  if (event.target.closest('#chat-pip-samba-button')) openChatSambaPicker('pip');
  const remove = event.target.closest('[data-chat-remove-file]');
  if (remove) removeChatPendingFile(remove.dataset.chatRemoveFile, remove.dataset.chatPendingTarget);
  const sambaOpen = event.target.closest('[data-chat-samba-open]');
  if (sambaOpen) loadChatSamba(sambaOpen.dataset.chatSambaOpen).catch((error) => toast(error.message));
  const sambaFileOpen = event.target.closest('[data-chat-samba-file-open]');
  if (sambaFileOpen) openChatSambaFile(sambaFileOpen.dataset.chatSambaFileOpen);
  const sambaSelect = event.target.closest('[data-chat-samba-select]');
  if (sambaSelect) chooseChatSambaFile(sambaSelect.dataset.chatSambaSelect);
  const edit = event.target.closest('[data-chat-edit]');
  if (edit) editChatMessage(edit.dataset.chatEdit);
  const removeMessage = event.target.closest('[data-chat-delete]');
  if (removeMessage) deleteChatMessage(removeMessage.dataset.chatDelete);
  const revoke = event.target.closest('[data-chat-revoke]');
  if (revoke) revokeChatMessage(revoke.dataset.chatRevoke);
  if (event.target.matches('[data-close-chat-modal]') || event.target === $('#new-chat-modal')) closeNewChatModal();
  if (event.target.matches('[data-close-samba-picker]') || event.target === $('#samba-picker-modal')) closeChatSambaPicker();
});

document.addEventListener('input', (event) => {
  if (event.target.matches('#chat-search')) renderChatConversations();
  if (event.target.matches('#chat-user-search')) renderChatUserOptions();
  if (event.target.matches('#chat-message-input')) {
    if (event.target.value.length) beginChatTyping(state.chatConversationId);
    else stopChatTyping(state.chatConversationId);
  }
  if (event.target.matches('#chat-pip-input')) {
    if (event.target.value.length) beginChatTyping(chatPipConversationId);
    else stopChatTyping(chatPipConversationId);
  }
});

document.addEventListener('focusout', (event) => {
  if (event.target.matches('#chat-message-input')) stopChatTyping(state.chatConversationId);
  if (event.target.matches('#chat-pip-input')) stopChatTyping(chatPipConversationId);
});

document.addEventListener('change', (event) => {
  if (event.target.matches('#chat-file-input')) { addChatUploadFiles(event.target.files); event.target.value = ''; }
  if (event.target.matches('#chat-pip-file-input')) { addChatUploadFiles(event.target.files, 'pip'); event.target.value = ''; }
  if (event.target.matches('[data-chat-user-choice]')) {
    const id = Number(event.target.value);
    if (event.target.checked && !state.chatSelectedUserIds.includes(id)) state.chatSelectedUserIds.push(id);
    if (!event.target.checked) state.chatSelectedUserIds = state.chatSelectedUserIds.filter((item) => item !== id);
    updateChatGroupNameField();
  }
});

document.addEventListener('submit', (event) => {
  if (event.target.matches('#chat-composer')) sendChatMessage(event);
  if (event.target.matches('#new-chat-form')) createChat(event);
  if (event.target.matches('#chat-pip-composer')) sendPipMessage(event);
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && window.RemoteeModalHost?.isOpen('new-chat-modal')) {
    event.preventDefault();
    closeNewChatModal();
    return;
  }
  if (event.key === 'Escape' && !$('#chat-image-lightbox')?.classList.contains('hidden')) {
    event.preventDefault();
    closeChatImagePreview();
    return;
  }
  if (event.target instanceof Element && event.target.matches('#chat-message-input') && event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    $('#chat-composer').requestSubmit();
  }
  if (event.target instanceof Element && event.target.matches('#chat-pip-input') && event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    $('#chat-pip-composer').requestSubmit();
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopChatTyping();
});

document.addEventListener('remotee-language-change', () => {
  updateChatBadge(state.chatConversations.reduce((total, item) => total + (Number(item.unreadCount) || 0), 0));
  renderChatQuickList();
  renderChatConversations();
  renderChatTypingIndicators();
  renderChatBubbles();
  if (isMounted('chat')) {
    renderChatHeader();
    renderChatMessages();
    renderChatPendingFiles();
    renderChatUserOptions();
  }
  if (chatPipConversationId) {
    renderPipHeader();
    renderPipMessages();
    renderChatPendingFiles('pip');
  }
});

window.selectChatConversation = selectChatConversation;
