(() => {
  'use strict';

  const $ = (selector) => document.querySelector(selector);
  const cache = new Map();
  let open = false;
  let activeIndex = 0;
  let results = [];
  let debounceTimer = null;
  let requestVersion = 0;
  let searchController = null;
  let confirming = null;

  const labels = {
    vi: {
      placeholder: 'Tìm container, tệp, thành viên, cuộc trò chuyện, build…',
      searching: 'Đang tìm kiếm toàn hệ thống…',
      empty: 'Không tìm thấy kết quả phù hợp.',
      hint: 'Nhập lệnh như “restart postgres” hoặc “share UPDATE_LOG_CN.md”.',
      confirmTitle: 'Xác nhận thao tác',
      confirmButton: 'Thực hiện',
      cancelButton: 'Quay lại',
      failed: 'Không thể hoàn tất thao tác.',
      groups: {
        command: 'Thao tác nhanh', container: 'Container', file: 'Tệp và thư mục',
        member: 'Thành viên', conversation: 'Cuộc trò chuyện', build: 'Build', audit: 'Audit'
      }
    },
    en: {
      placeholder: 'Search containers, files, members, conversations, builds…',
      searching: 'Searching across the system…',
      empty: 'No matching results found.',
      hint: 'Try commands such as “restart postgres” or “share UPDATE_LOG_CN.md”.',
      confirmTitle: 'Confirm action',
      confirmButton: 'Run action',
      cancelButton: 'Go back',
      failed: 'The action could not be completed.',
      groups: {
        command: 'Quick actions', container: 'Containers', file: 'Files and folders',
        member: 'Members', conversation: 'Conversations', build: 'Builds', audit: 'Audit'
      }
    }
  };

  function language() {
    return document.documentElement.lang === 'en' ? 'en' : 'vi';
  }

  function text() {
    return labels[language()];
  }

  function bridge() {
    return window.ServerManagerCommandBridge;
  }

  function normalize(value) {
    return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  }

  function includesQuery(values, query) {
    const normalizedQuery = normalize(query);
    return values.some((value) => normalize(value).includes(normalizedQuery));
  }

  function score(values, query) {
    const normalizedQuery = normalize(query);
    let best = -1;
    values.forEach((value) => {
      const normalizedValue = normalize(value);
      if (!normalizedValue) return;
      if (normalizedValue === normalizedQuery) best = Math.max(best, 100);
      else if (normalizedValue.startsWith(normalizedQuery)) best = Math.max(best, 80);
      else if (normalizedValue.includes(normalizedQuery)) best = Math.max(best, 55);
      else {
        const words = normalizedQuery.split(/\s+/).filter(Boolean);
        if (words.length && words.every((word) => normalizedValue.includes(word))) best = Math.max(best, 35);
      }
    });
    return best;
  }

  async function cached(key, loader, ttl = 10000) {
    const current = cache.get(key);
    if (current && Date.now() - current.createdAt < ttl) return current.value;
    const value = await loader();
    cache.set(key, { value, createdAt: Date.now() });
    return value;
  }

  async function request(path, options = {}) {
    const api = bridge()?.api;
    if (!api) throw new Error('Command bridge is not ready.');
    return api(path, { signal: searchController?.signal, ...options });
  }

  function commandResult({ title, subtitle, icon = '⌘', keywords = [], confirm = '', action }) {
    return { kind: 'command', title, subtitle, icon, keywords, confirm, action };
  }

  function navigationCommands(query) {
    const items = [
      ['dashboard', 'Tổng quan', 'Dashboard', '▦'],
      ['containers', 'Docker containers', 'Docker containers', '◫'],
      ['files', 'Quản lý tệp', 'Files', '▤'],
      ['chat', 'Nhắn tin', 'Messages', '✉'],
      ['members', 'Thành viên', 'Members', '♧'],
      ['activity', 'Nhật ký hoạt động', 'Audit log', '◷'],
      ['settings', 'Cài đặt', 'Settings', '⚙']
    ];
    return items
      .filter(([screen]) => bridge()?.canOpenScreen?.(screen) !== false)
      .filter(([screen, vi, en]) => !query || includesQuery([screen, vi, en], query))
      .map(([screen, vi, en, icon]) => commandResult({
        title: language() === 'en' ? en : vi,
        subtitle: language() === 'en' ? 'Open screen' : 'Mở màn hình',
        icon,
        keywords: [screen, vi, en],
        action: () => bridge().navigate(screen)
      }));
  }

  function generalQuickActions(query) {
    const actions = [
      commandResult({
        title: language() === 'en' ? 'Refresh current screen' : 'Làm mới màn hình hiện tại',
        subtitle: language() === 'en' ? 'Reload current data' : 'Tải lại dữ liệu đang xem',
        icon: '↻', keywords: ['refresh', 'reload', 'lam moi'],
        action: () => bridge().refresh()
      }),
      commandResult({
        title: language() === 'en' ? 'Toggle appearance' : 'Đổi giao diện sáng / tối',
        subtitle: language() === 'en' ? 'Switch light and dark mode' : 'Chuyển nhanh chế độ hiển thị',
        icon: '◐', keywords: ['theme', 'dark', 'light', 'giao dien'],
        action: () => bridge().toggleTheme()
      })
    ];
    return actions.filter((item) => !query || includesQuery([item.title, item.subtitle, ...item.keywords], query));
  }

  async function explicitCommandResults(rawQuery) {
    const trimmed = rawQuery.trim();
    const match = trimmed.match(/^(restart|start|stop)\s+(.+)$/i);
    if (match) {
      const action = match[1].toLowerCase();
      const target = match[2].trim();
      const data = await cached('containers', () => request('/api/docker/containers'), 7000);
      if (!data.canOperate || data.readOnly) return [];
      return (data.items || [])
        .filter((item) => includesQuery([item.name, item.shortId, item.image], target))
        .slice(0, 8)
        .map((item) => commandResult({
          title: `${action} ${item.name}`,
          subtitle: `${item.image} · ${item.state}`,
          icon: action === 'restart' ? '↻' : action === 'start' ? '▶' : '■',
          confirm: language() === 'en'
            ? `Run “${action}” on container “${item.name}”?`
            : `Thực hiện “${action}” với container “${item.name}”?`,
          action: () => bridge().containerAction(item.id, action, item.name)
        }));
    }

    const shareMatch = trimmed.match(/^(share|chia\s*se|chia\s*sẻ)\s+(.+)$/i);
    if (shareMatch) {
      const target = shareMatch[2].trim();
      if (target.length < 2) return [];
      const data = await request(`/api/files/search?q=${encodeURIComponent(target)}&limit=20`);
      return (data.items || []).map((item) => commandResult({
        title: `${language() === 'en' ? 'Share' : 'Chia sẻ'} ${item.name}`,
        subtitle: item.path,
        icon: '↗',
        confirm: language() === 'en'
          ? `Prepare a share link for “${item.name}”? You will still choose access and expiration before creating it.`
          : `Chuẩn bị tạo link chia sẻ cho “${item.name}”? Bạn vẫn sẽ chọn quyền truy cập và thời hạn trước khi tạo.`,
        action: () => bridge().shareFile(item)
      }));
    }

    return [];
  }

  async function genericResults(query) {
    const filePromise = query.length >= 2
      ? request(`/api/files/search?q=${encodeURIComponent(query)}&limit=24`)
      : Promise.resolve({ items: [] });
    const requests = await Promise.allSettled([
      cached('containers', () => request('/api/docker/containers'), 7000),
      cached('profiles', () => request('/api/profiles'), 15000),
      cached('conversations', () => request('/api/chat/conversations'), 7000),
      cached('audit', () => request('/api/audit'), 10000),
      filePromise
    ]);

    const value = (index, fallback = {}) => requests[index].status === 'fulfilled' ? requests[index].value : fallback;
    const output = [];

    (value(0).items || []).forEach((item) => {
      const relevance = score([item.name, item.shortId, item.image, item.status], query);
      if (relevance < 0) return;
      output.push({
        kind: 'container', relevance, title: item.name, subtitle: `${item.image} · ${item.state}`,
        icon: '◫', action: () => bridge().openContainer(item.name)
      });
    });

    (value(4).items || []).forEach((item) => {
      const relevance = score([item.name, item.path], query);
      output.push({
        kind: 'file', relevance: Math.max(0, relevance), title: item.name,
        subtitle: item.directory ? `${language() === 'en' ? 'Folder' : 'Thư mục'} · ${item.path}` : item.path,
        icon: item.directory ? '▰' : '▱', action: () => bridge().openFile(item)
      });
    });

    (value(1).items || []).forEach((item) => {
      const relevance = score([item.displayName, item.username, item.hometown, item.education], query);
      if (relevance < 0) return;
      output.push({
        kind: 'member', relevance, title: item.displayName,
        subtitle: `@${item.username}${item.role ? ` · ${item.role}` : ''}`,
        icon: '♙', action: () => bridge().openProfile(item.id)
      });
    });

    (value(2).conversations || []).forEach((item) => {
      const relevance = score([item.name, item.memberNames, item.lastMessage, item.lastSenderName], query);
      if (relevance < 0) return;
      output.push({
        kind: 'conversation', relevance, title: item.name || item.memberNames || (language() === 'en' ? 'Conversation' : 'Cuộc trò chuyện'),
        subtitle: item.lastMessage || item.memberNames || '', icon: '✉',
        action: () => bridge().openConversation(item.id)
      });
    });

    (value(3).items || []).forEach((item) => {
      const relevance = score([item.actor, item.action, item.target, JSON.stringify(item.details || {})], query);
      if (relevance < 0) return;
      output.push({
        kind: 'audit', relevance, title: `${item.action} · ${item.target || '—'}`,
        subtitle: `${item.actor || '—'} · ${item.createdAt || ''}`,
        icon: '◷', action: () => bridge().openAudit(query)
      });
    });

    return output.sort((left, right) => right.relevance - left.relevance).slice(0, 42);
  }

  function resultKey(item, index) {
    return `${item.kind}-${index}-${item.title}`;
  }

  function renderResults() {
    const container = $('#command-palette-results');
    const status = $('#command-palette-status');
    if (!container || !status) return;
    confirming = null;
    $('#command-palette-confirm')?.classList.add('hidden');
    container.classList.remove('hidden');
    status.classList.remove('hidden');

    if (!results.length) {
      status.textContent = text().empty;
      container.innerHTML = `<div class="command-palette-empty"><span>⌕</span><strong>${text().empty}</strong><p>${text().hint}</p></div>`;
      return;
    }

    status.textContent = `${results.length} ${language() === 'en' ? 'results' : 'kết quả'}`;
    const groups = [];
    results.forEach((item, index) => {
      let group = groups.find((entry) => entry.kind === item.kind);
      if (!group) {
        group = { kind: item.kind, items: [] };
        groups.push(group);
      }
      group.items.push({ item, index });
    });

    container.innerHTML = groups.map((group) => `<section class="command-palette-group">
      <h3>${text().groups[group.kind] || group.kind}</h3>
      ${group.items.map(({ item, index }) => `<button type="button" class="command-palette-result ${index === activeIndex ? 'is-active' : ''}" data-command-result="${index}">
        <span class="command-palette-result-icon" aria-hidden="true">${item.icon || '⌕'}</span>
        <span class="command-palette-result-copy"><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.subtitle || '')}</small></span>
        <span class="command-palette-result-enter">↵</span>
      </button>`).join('')}
    </section>`).join('');

    container.querySelector('.command-palette-result.is-active')?.scrollIntoView({ block: 'nearest' });
  }

  function escapeHtml(value) {
    return String(value || '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
  }

  function renderLoading() {
    const status = $('#command-palette-status');
    const container = $('#command-palette-results');
    if (status) status.textContent = text().searching;
    if (container) container.innerHTML = '<div class="command-palette-loading"><i></i><span></span><span></span><span></span></div>';
  }

  async function updateResults() {
    const input = $('#command-palette-input');
    if (!input || !open) return;
    const query = input.value.trim();
    searchController?.abort();
    const controller = new AbortController();
    searchController = controller;
    const version = ++requestVersion;
    activeIndex = 0;
    renderLoading();
    try {
      const explicit = query ? await explicitCommandResults(query) : [];
      if (version !== requestVersion || !open) return;
      if (explicit.length) {
        results = explicit;
      } else if (!query) {
        results = [...generalQuickActions(''), ...navigationCommands('')];
      } else {
        const generic = await genericResults(query);
        if (version !== requestVersion || !open) return;
        results = [...generalQuickActions(query), ...navigationCommands(query), ...generic];
      }
      renderResults();
    } catch (error) {
      if (error?.name === 'AbortError' || version !== requestVersion) return;
      results = [];
      const status = $('#command-palette-status');
      const container = $('#command-palette-results');
      if (status) status.textContent = error.message || text().failed;
      if (container) container.innerHTML = `<div class="command-palette-empty"><span>!</span><strong>${escapeHtml(error.message || text().failed)}</strong></div>`;
    }
  }

  function scheduleUpdate() {
    window.clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(updateResults, 350);
  }

  function openPalette(initialValue = '') {
    if (!bridge()?.isAuthenticated?.()) return;
    const backdrop = $('#command-palette-backdrop');
    const input = $('#command-palette-input');
    if (!backdrop || !input) return;
    open = true;
    confirming = null;
    backdrop.classList.remove('hidden');
    document.body.classList.add('command-palette-open');
    input.placeholder = text().placeholder;
    input.value = initialValue;
    $('#command-palette-hint').textContent = text().hint;
    window.setTimeout(() => {
      input.focus();
      input.select();
    }, 0);
    updateResults();
  }

  function closePalette() {
    open = false;
    confirming = null;
    searchController?.abort();
    searchController = null;
    requestVersion += 1;
    $('#command-palette-backdrop')?.classList.add('hidden');
    document.body.classList.remove('command-palette-open');
    $('#command-palette-confirm')?.classList.add('hidden');
  }

  function showConfirmation(item) {
    confirming = item;
    $('#command-palette-results')?.classList.add('hidden');
    $('#command-palette-status')?.classList.add('hidden');
    const panel = $('#command-palette-confirm');
    if (!panel) return;
    panel.classList.remove('hidden');
    $('#command-palette-confirm-title').textContent = text().confirmTitle;
    $('#command-palette-confirm-message').textContent = item.confirm;
    $('#command-palette-confirm-action').textContent = text().confirmButton;
    $('#command-palette-confirm-cancel').textContent = text().cancelButton;
    $('#command-palette-confirm-action').focus();
  }

  async function execute(item) {
    if (!item) return;
    if (item.confirm && confirming !== item) {
      showConfirmation(item);
      return;
    }
    const button = $('#command-palette-confirm-action');
    if (button) button.disabled = true;
    try {
      const result = await item.action();
      if (result !== false) closePalette();
    } catch (error) {
      bridge()?.toast?.(error.message || text().failed);
    } finally {
      if (button) button.disabled = false;
    }
  }

  function moveActive(offset) {
    if (!results.length || confirming) return;
    activeIndex = (activeIndex + offset + results.length) % results.length;
    renderResults();
  }

  document.addEventListener('click', (event) => {
    if (event.target.closest('#command-palette-trigger')) {
      openPalette();
      return;
    }
    if (event.target.id === 'command-palette-backdrop') {
      closePalette();
      return;
    }
    const result = event.target.closest('[data-command-result]');
    if (result) {
      activeIndex = Number(result.dataset.commandResult) || 0;
      execute(results[activeIndex]);
      return;
    }
    if (event.target.closest('#command-palette-close')) closePalette();
    if (event.target.closest('#command-palette-confirm-cancel')) {
      confirming = null;
      renderResults();
      $('#command-palette-input')?.focus();
    }
    if (event.target.closest('#command-palette-confirm-action') && confirming) execute(confirming);
  });

  document.addEventListener('input', (event) => {
    if (event.target.matches('#command-palette-input')) scheduleUpdate();
  });

  document.addEventListener('keydown', (event) => {
    const shortcut = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k';
    if (shortcut) {
      event.preventDefault();
      open ? closePalette() : openPalette();
      return;
    }
    if (!open) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (confirming) {
        confirming = null;
        renderResults();
        $('#command-palette-input')?.focus();
      } else closePalette();
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveActive(1);
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveActive(-1);
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (confirming) execute(confirming);
      else execute(results[activeIndex]);
    }
  });

  document.addEventListener('server-manager-language-change', () => {
    if (!open) return;
    const input = $('#command-palette-input');
    if (input) input.placeholder = text().placeholder;
    $('#command-palette-hint').textContent = text().hint;
    renderResults();
  });

  window.ServerManagerCommandPalette = { open: openPalette, close: closePalette, clearCache: () => cache.clear() };
})();
