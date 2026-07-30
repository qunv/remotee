(() => {
  'use strict';

  let driveModal = null;
  let drivePreviewModal = null;
  let driveSearchTimer = null;
  let driveSearchController = null;
  let driveSearchVersion = 0;
  let driveEventController = null;
  let activeDriveView = 'files';
  let requestFolderPickerPath = '';

  const html = (value) => typeof escapeHtml === 'function'
    ? escapeHtml(String(value ?? ''))
    : String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
  const formatSize = (value) => typeof formatBytes === 'function' ? formatBytes(value) : `${Number(value) || 0} B`;
  const formatDate = (value) => typeof dateTime === 'function' ? dateTime(value) : String(value || '–');
  const driveApi = (path, options = {}) => api(path, options);

  function ensureDriveModal() {
    if (driveModal?.isConnected) return driveModal;
    const wrapper = document.createElement('div');
    wrapper.id = 'private-drive-modal';
    wrapper.className = 'modal-backdrop hidden';
    wrapper.setAttribute('role', 'dialog');
    wrapper.setAttribute('aria-modal', 'true');
    wrapper.innerHTML = `
      <section class="modal-card modal-card-wide private-drive-modal-card">
        <header class="private-drive-modal-heading">
          <div><p class="eyebrow">PRIVATE DRIVE</p><h3 id="private-drive-modal-title">Private Drive</h3><p id="private-drive-modal-summary" class="muted"></p></div>
          <button type="button" class="icon-button" data-close-private-drive aria-label="Đóng">×</button>
        </header>
        <div id="private-drive-modal-toolbar" class="private-drive-modal-toolbar"></div>
        <div id="private-drive-modal-body" class="private-drive-modal-body"></div>
        <footer id="private-drive-modal-footer" class="modal-actions"><button type="button" class="button button-secondary" data-close-private-drive>Đóng</button></footer>
      </section>`;
    document.body.append(wrapper);
    driveModal = wrapper;
    return driveModal;
  }

  function ensurePreviewModal() {
    if (drivePreviewModal?.isConnected) return drivePreviewModal;
    const wrapper = document.createElement('div');
    wrapper.id = 'private-drive-preview-modal';
    wrapper.className = 'file-viewer-backdrop private-drive-preview-backdrop hidden';
    wrapper.setAttribute('role', 'dialog');
    wrapper.setAttribute('aria-modal', 'true');
    wrapper.innerHTML = `
      <section class="private-drive-preview-card">
        <header><div><p class="eyebrow">PRIVATE DRIVE PREVIEW</p><h3 id="private-drive-preview-title">Xem tài liệu</h3></div><button type="button" class="icon-button" data-close-drive-preview aria-label="Đóng">×</button></header>
        <div id="private-drive-preview-stage" class="private-drive-preview-stage"></div>
      </section>`;
    document.body.append(wrapper);
    drivePreviewModal = wrapper;
    return drivePreviewModal;
  }

  function openModal(title, summary = '', toolbar = '', footer = '') {
    const modal = ensureDriveModal();
    modal.classList.remove('is-file-request-form');
    modal.querySelector('#private-drive-modal-title').textContent = title;
    modal.querySelector('#private-drive-modal-summary').textContent = summary;
    modal.querySelector('#private-drive-modal-toolbar').innerHTML = toolbar;
    modal.querySelector('#private-drive-modal-body').innerHTML = '<div class="private-drive-loading"><span class="upload-spinner" aria-hidden="true"></span><strong>Đang tải dữ liệu…</strong></div>';
    modal.querySelector('#private-drive-modal-footer').innerHTML = footer || '<button type="button" class="button button-secondary" data-close-private-drive>Đóng</button>';
    modal.classList.remove('hidden');
    document.body.classList.add('private-drive-dialog-open');
    modal.querySelector('#private-drive-modal-body').scrollTop = 0;
    return modal;
  }

  function closeModal() {
    driveSearchController?.abort();
    driveSearchController = null;
    ensureDriveModal().classList.add('hidden');
    document.body.classList.remove('private-drive-dialog-open');
  }

  function setModalBody(markup) {
    const body = ensureDriveModal().querySelector('#private-drive-modal-body');
    if (body) {
      body.innerHTML = markup;
      body.scrollTop = 0;
    }
  }

  function setModalFooter(markup = '') {
    const footer = ensureDriveModal().querySelector('#private-drive-modal-footer');
    if (footer) footer.innerHTML = markup || '<button type="button" class="button button-secondary" data-close-private-drive>Đóng</button>';
  }

  function driveEmpty(icon, title, message) {
    return `<div class="private-drive-empty"><span aria-hidden="true">${icon}</span><strong>${html(title)}</strong><p>${html(message)}</p></div>`;
  }

  function driveItemIcon(item) {
    const file = {
      name: item.name || String(item.path || '').split('/').filter(Boolean).pop() || 'Không tên',
      path: item.path || '',
      directory: Boolean(item.directory)
    };
    if (typeof fileIconMarkup === 'function') return fileIconMarkup(file);
    const icon = file.directory ? '📁' : '📄';
    return `<span class="private-drive-item-icon" aria-hidden="true">${icon}</span>`;
  }

  function driveItemCard(item, extra = '') {
    const tags = Array.isArray(item.tags) ? item.tags : [];
    const exists = item.exists !== false;
    return `<article class="private-drive-item-card ${exists ? '' : 'is-missing'}">
      <button class="private-drive-item-main" type="button" ${exists ? `data-drive-open-path="${html(item.path)}" data-drive-directory="${item.directory ? 'true' : 'false'}" aria-label="Mở vị trí của ${html(item.name || item.path || 'mục')}"` : 'disabled'}>
        ${driveItemIcon(item)}
        <span><strong>${html(item.name || item.path || 'Không tên')}</strong><small title="${html(item.path)}">${html(item.path || '/')}</small></span>
      </button>
      <div class="private-drive-item-meta">
        ${item.starred ? '<span class="private-drive-pill">★ Đã sao</span>' : ''}
        ${tags.map((tag) => `<span class="private-drive-pill">${html(tag)}</span>`).join('')}
        ${item.action ? `<span>${html(driveActionLabel(item.action))}</span>` : ''}
        ${item.at ? `<span>${html(formatDate(item.at))}</span>` : item.modifiedAt ? `<span>${html(formatDate(item.modifiedAt))}</span>` : ''}
        ${item.size ? `<span>${html(formatSize(item.size))}</span>` : ''}
        ${extra}
      </div>
    </article>`;
  }

  function driveActionLabel(action) {
    return ({
      'files.preview': 'Đã xem', 'files.download': 'Đã tải', 'files.upload': 'Đã upload',
      'files.rename': 'Đã đổi tên', 'files.move': 'Đã di chuyển', 'files.copy': 'Đã sao chép',
      'files.text.update': 'Đã chỉnh sửa', 'files.restore': 'Đã khôi phục', 'files.star': 'Đã đánh dấu sao',
      'files.unstar': 'Đã bỏ sao', 'files.tags.update': 'Đã đổi tag', 'files.version.create': 'Đã tạo phiên bản',
      'files.version.restore': 'Đã khôi phục phiên bản', 'files.share.create': 'Đã chia sẻ',
      'files.share.download': 'Đã tải từ link chia sẻ', 'files.share.upload': 'Đã nhận upload',
      'files.directory.create': 'Đã tạo thư mục'
    })[action] || action || 'Hoạt động';
  }

  function enhanceFilesScreen() {
    const workspace = document.querySelector('.files-workspace');
    if (!workspace) return;
    const existingCommandbar = document.querySelector('#private-drive-commandbar');
    const heading = document.querySelector('.files-heading');
    if (heading) {
      const eyebrow = heading.querySelector('.eyebrow');
      const title = heading.querySelector('h3');
      const description = heading.querySelector('.muted');
      if (eyebrow) eyebrow.textContent = 'PRIVATE DRIVE';
      if (title) title.textContent = 'Private Drive';
      if (description) description.textContent = 'Kho dữ liệu nội bộ với tìm kiếm toàn cục, thùng rác, phiên bản, tag, chia sẻ an toàn và File Request.';
    }
    if (!existingCommandbar) {
      const bar = document.createElement('section');
      bar.id = 'private-drive-commandbar';
      bar.className = 'private-drive-commandbar';
      bar.innerHTML = `
      <div class="private-drive-nav" role="navigation" aria-label="Private Drive">
        <button class="is-active" type="button" data-drive-view="files"><span>▤</span>Tệp của tôi</button>
        <button type="button" data-drive-view="recent"><span>◷</span>Gần đây</button>
        <button type="button" data-drive-view="starred"><span>★</span>Đánh dấu sao</button>
        <button type="button" data-drive-view="tags"><span>⌗</span>Tags</button>
        <button type="button" data-drive-view="trash"><span>⌫</span>Thùng rác</button>
        <button type="button" data-drive-view="requests"><span>⇧</span>File Request</button>
        <button type="button" data-drive-view="duplicates"><span>⧉</span>File trùng</button>
        <button type="button" data-drive-view="links"><span>⌁</span>Link chia sẻ</button>
      </div>
      <form id="private-drive-search-form" class="private-drive-search" role="search">
        <span aria-hidden="true">⌕</span>
        <input id="private-drive-search-input" type="search" placeholder="Tìm toàn bộ Drive theo tên hoặc đường dẫn…" autocomplete="off">
        <select id="private-drive-search-type" aria-label="Loại file"><option value="all">Mọi loại</option><option value="folder">Thư mục</option><option value="image">Ảnh</option><option value="video">Video</option><option value="audio">Audio</option><option value="pdf">PDF</option><option value="document">Word</option><option value="spreadsheet">Bảng tính</option><option value="presentation">Trình chiếu</option><option value="archive">File nén</option></select>
        <button class="button button-primary button-small" type="submit">Tìm kiếm</button>
      </form>`;
      workspace.parentElement.insertBefore(bar, workspace);
    }
    ensureAdvancedShareFields();
  }

  function ensureAdvancedShareFields() {
    const expiry = document.querySelector('#share-expiry')?.closest('label');
    if (!expiry || document.querySelector('#private-drive-share-options')) return;
    const section = document.createElement('details');
    section.id = 'private-drive-share-options';
    section.className = 'private-drive-share-options';
    section.innerHTML = `
      <summary>Tuỳ chọn Private Drive nâng cao</summary>
      <div class="private-drive-share-grid">
        <label>Giới hạn lượt tải<input id="drive-share-max-downloads" type="number" min="0" max="100000" value="0"><small>0 là không giới hạn.</small></label>
        <label>Mật khẩu link<input id="drive-share-password" type="password" minlength="4" maxlength="128" placeholder="Để trống nếu không cần"></label>
        <label class="private-drive-check"><input id="drive-share-allow-upload" type="checkbox"><span>Cho phép người nhận upload ngược</span></label>
        <label class="private-drive-check"><input id="drive-share-upload-only" type="checkbox"><span>Upload-only, không hiển thị file trong thư mục</span></label>
      </div>
      <div class="private-drive-brand-grid">
        <label>Tiêu đề link<input id="drive-share-title" maxlength="120" placeholder="Ví dụ: Tài liệu dự án"></label>
        <label>Tên thương hiệu<input id="drive-share-company" maxlength="100" placeholder="Remotee"></label>
        <label>Màu thương hiệu<input id="drive-share-accent" type="color" value="#3d6df2"></label>
        <label>URL logo<input id="drive-share-logo" type="url" maxlength="500" placeholder="https://..."></label>
        <label class="private-drive-brand-message">Lời nhắn<textarea id="drive-share-message" maxlength="1000" rows="3" placeholder="Nội dung hướng dẫn cho người nhận"></textarea></label>
      </div>`;
    expiry.insertAdjacentElement('afterend', section);
    const resultActions = document.querySelector('.share-result-actions');
    if (resultActions && !document.querySelector('#drive-share-qr-button')) {
      resultActions.insertAdjacentHTML('beforeend', '<button id="drive-share-qr-button" class="button button-secondary button-small" type="button" disabled>QR code</button>');
    }
  }

  window.resetPrivateDriveShareOptions = (file) => {
    ensureAdvancedShareFields();
    const defaults = {
      '#drive-share-max-downloads': '0', '#drive-share-password': '', '#drive-share-title': file?.name || '',
      '#drive-share-company': '', '#drive-share-accent': '#3d6df2', '#drive-share-logo': '', '#drive-share-message': ''
    };
    Object.entries(defaults).forEach(([selector, value]) => { const field = document.querySelector(selector); if (field) field.value = value; });
    ['#drive-share-allow-upload', '#drive-share-upload-only'].forEach((selector) => {
      const field = document.querySelector(selector);
      if (field) { field.checked = false; field.disabled = !file?.directory; }
    });
    const qr = document.querySelector('#drive-share-qr-button');
    if (qr) { qr.disabled = true; delete qr.dataset.token; }
  };

  window.savePrivateDriveShareOptions = async (token) => {
    ensureAdvancedShareFields();
    const password = document.querySelector('#drive-share-password')?.value || '';
    const payload = {
      token,
      maxDownloads: Number(document.querySelector('#drive-share-max-downloads')?.value) || 0,
      password,
      passwordProtected: Boolean(password),
      allowUpload: Boolean(document.querySelector('#drive-share-allow-upload')?.checked),
      uploadOnly: Boolean(document.querySelector('#drive-share-upload-only')?.checked),
      title: document.querySelector('#drive-share-title')?.value.trim() || '',
      message: document.querySelector('#drive-share-message')?.value.trim() || '',
      accent: document.querySelector('#drive-share-accent')?.value || '#3d6df2',
      companyName: document.querySelector('#drive-share-company')?.value.trim() || '',
      logoUrl: document.querySelector('#drive-share-logo')?.value.trim() || ''
    };
    if (payload.uploadOnly) payload.allowUpload = true;
    await driveApi('/api/drive/share-options', { method: 'PUT', body: JSON.stringify(payload) });
    const qr = document.querySelector('#drive-share-qr-button');
    if (qr) { qr.disabled = false; qr.dataset.token = token; }
  };

  async function openDriveSearch(query = '', type = 'all', tag = '', starred = false) {
    activeDriveView = starred ? 'starred' : 'search';
    driveSearchController?.abort();
    const controller = new AbortController();
    driveSearchController = controller;
    const version = ++driveSearchVersion;
    const toolbar = `<form id="private-drive-modal-search" class="private-drive-modal-search"><input name="q" type="search" value="${html(query)}" placeholder="Tìm theo tên hoặc đường dẫn"><select name="type"><option value="all">Mọi loại</option><option value="folder">Thư mục</option><option value="image">Ảnh</option><option value="video">Video</option><option value="audio">Audio</option><option value="pdf">PDF</option><option value="document">Word</option><option value="spreadsheet">Bảng tính</option><option value="presentation">Trình chiếu</option></select><button class="button button-primary button-small" type="submit">Tìm</button></form>`;
    openModal(starred ? 'Đã đánh dấu sao' : 'Tìm kiếm toàn bộ Drive', starred ? 'Các file và thư mục quan trọng của bạn.' : 'Kết quả được lấy từ chỉ mục PostgreSQL, không quét lại toàn bộ ổ đĩa.', toolbar);
    const params = new URLSearchParams({ q: query, type, tag, starred: String(starred) });
    try {
      const data = await driveApi(`/api/drive/search?${params}`, { signal: controller.signal });
      if (version !== driveSearchVersion || controller.signal.aborted) return;
      const items = Array.isArray(data.items) ? data.items : [];
      if (data.indexStatus === 'indexing' || data.indexStatus === 'pending') {
        const progress = Number(data.indexedEntries) || 0;
        const progressLabel = window.RemoteeI18n?.formatNumber(progress) || String(progress);
        setModalBody(`<div class="private-drive-index-note"><span class="upload-spinner" aria-hidden="true"></span><div><strong>${html(window.RemoteeI18n?.legacy('Đang xây dựng chỉ mục tìm kiếm') || 'Đang xây dựng chỉ mục tìm kiếm')}</strong><p>${html(window.RemoteeI18n?.t('storage.indexProgress', { count: progressLabel }) || '')}</p></div></div>${items.length ? `<div class="private-drive-result-list">${items.map((item) => driveItemCard(item)).join('')}</div>` : ''}`);
        return;
      }
      setModalBody(items.length ? `<div class="private-drive-result-list">${items.map((item) => driveItemCard(item)).join('')}</div>` : driveEmpty('⌕', 'Không tìm thấy nội dung', 'Thử đổi từ khoá, loại file hoặc tag.'));
    } catch (error) {
      if (error?.name === 'AbortError' || version !== driveSearchVersion) return;
      setModalBody(driveEmpty('!', 'Không thể tìm kiếm', error.message));
    }
  }

  async function openRecent() {
    activeDriveView = 'recent';
    openModal('File gần đây', 'Các nội dung bạn vừa xem, tải, chỉnh sửa, upload hoặc chia sẻ.');
    try {
      const data = await driveApi('/api/drive/recent');
      const items = Array.isArray(data.items) ? data.items : [];
      setModalBody(items.length ? `<div class="private-drive-result-list">${items.map((item) => driveItemCard(item)).join('')}</div>` : driveEmpty('◷', 'Chưa có hoạt động gần đây', 'Mở hoặc chỉnh sửa một file để nội dung xuất hiện tại đây.'));
    } catch (error) { setModalBody(driveEmpty('!', 'Không thể tải gần đây', error.message)); }
  }

  async function openTags() {
    activeDriveView = 'tags';
    openModal('Tags', 'Duyệt file theo nhãn được gắn trong Private Drive.');
    try {
      const data = await driveApi('/api/drive/tags');
      const items = Array.isArray(data.items) ? data.items : [];
      setModalBody(items.length ? `<div class="private-drive-tag-cloud">${items.map((item) => `<button type="button" data-drive-filter-tag="${html(item.name)}"><span>${html(item.name)}</span><b>${Number(item.count) || 0}</b></button>`).join('')}</div>` : driveEmpty('⌗', 'Chưa có tag', 'Mở menu dấu ba chấm của file để gắn tag.'));
    } catch (error) { setModalBody(driveEmpty('!', 'Không thể tải tags', error.message)); }
  }

  async function openTrash() {
    activeDriveView = 'trash';
    openModal('Thùng rác', 'File đã xoá trong Storage được giữ lại để khôi phục.', '', '<button type="button" class="button button-danger" data-drive-empty-trash>Dọn sạch thùng rác</button><button type="button" class="button button-secondary" data-close-private-drive>Đóng</button>');
    try {
      const data = await driveApi('/api/drive/trash');
      const items = Array.isArray(data.items) ? data.items : [];
      setModalBody(items.length ? `<div class="private-drive-result-list">${items.map((item) => `<article class="private-drive-item-card"><div class="private-drive-item-main"><span class="private-drive-item-icon">${item.directory ? '▰' : '▱'}</span><span><strong>${html(item.name)}</strong><small>${html(item.originalPath)}</small></span></div><div class="private-drive-item-meta"><span>Xoá bởi ${html(item.deletedByName || '–')}</span><span>${html(formatDate(item.deletedAt))}</span><button class="button button-primary button-small" type="button" data-drive-restore-trash="${html(item.id)}">Khôi phục</button><button class="button button-danger button-small" type="button" data-drive-purge-trash="${html(item.id)}">Xoá vĩnh viễn</button></div></article>`).join('')}</div>` : driveEmpty('⌫', 'Thùng rác đang trống', 'File bị xoá từ File Workspace sẽ xuất hiện tại đây.'));
    } catch (error) { setModalBody(driveEmpty('!', 'Không thể tải thùng rác', error.message)); }
  }

  async function openDuplicates() {
    activeDriveView = 'duplicates';
    openModal('Phát hiện file trùng', 'Private Drive so sánh kích thước rồi xác minh bằng SHA-256. Quá trình có thể mất thời gian với ổ lớn.');
    try {
      const data = await driveApi('/api/drive/duplicates');
      const groups = Array.isArray(data.groups) ? data.groups : [];
      setModalBody(groups.length ? `<div class="private-drive-duplicate-list">${groups.map((group) => `<section class="private-drive-duplicate-group"><header><div><strong>${group.items.length} bản giống nhau</strong><small>${html(formatSize(group.size))} mỗi file · có thể giải phóng ${html(formatSize(group.wastedBytes))}</small></div><code title="${html(group.checksum)}">${html(String(group.checksum).slice(0, 18))}…</code></header>${group.items.map((item) => `<button type="button" data-drive-open-path="${html(item.path)}"><span>${html(item.name)}</span><small>${html(item.path)}</small></button>`).join('')}</section>`).join('')}</div>` : driveEmpty('⧉', 'Không phát hiện file trùng', 'Không có nhóm file cùng nội dung trong phạm vi đã quét.'));
    } catch (error) { setModalBody(driveEmpty('!', 'Không thể quét file trùng', error.message)); }
  }

  function fileRequestForm() {
    const destinationPath = String(state?.filePath || '').trim();
    requestFolderPickerPath = destinationPath;
    return `<form id="private-drive-request-form" class="private-drive-request-form">
      <section class="private-drive-request-hero">
        <span class="private-drive-request-hero-icon" aria-hidden="true">⇧</span>
        <div><p class="eyebrow">SECURE INBOX</p><h4>Tạo cổng nhận file</h4><p>Người gửi chỉ có thể upload vào thư mục bạn chọn và không thể xem dữ liệu hiện có.</p></div>
      </section>

      <section class="private-drive-request-section">
        <header class="private-drive-request-section-heading"><span>1</span><div><strong>Thông tin yêu cầu</strong><small>Đặt tên, hướng dẫn và chọn chính xác thư mục nhận.</small></div></header>
        <div class="private-drive-form-grid private-drive-request-core-grid">
          <label>Tiêu đề<input name="title" maxlength="120" required placeholder="Ví dụ: Nhận hồ sơ dự án"></label>
          <label class="private-drive-form-full">Thư mục nhận
            <div class="private-drive-path-field"><input name="destinationPath" maxlength="1024" required readonly value="${html(destinationPath)}" placeholder="Chọn thư mục nhận file"><button class="button button-secondary" type="button" data-drive-open-request-folder-picker>Chọn thư mục</button></div>
            <small>Chọn trực tiếp trong File Workspace, không cần nhập đường dẫn thủ công.</small>
          </label>
          <section id="private-drive-request-folder-picker" class="private-drive-folder-picker private-drive-form-full hidden" aria-label="Chọn thư mục nhận file">
            <header><div><span>THƯ MỤC ĐANG DUYỆT</span><strong id="private-drive-folder-current">Thư mục gốc</strong></div><div><button class="button button-secondary button-small" type="button" data-drive-folder-root>Gốc</button><button id="private-drive-folder-up" class="button button-secondary button-small" type="button" data-drive-folder-up disabled>Thư mục cha</button><button class="button button-primary button-small" type="button" data-drive-select-request-folder>Chọn thư mục này</button></div></header>
            <div id="private-drive-folder-list" class="private-drive-folder-list"><div class="private-drive-folder-loading"><span class="upload-spinner" aria-hidden="true"></span>Đang đọc thư mục…</div></div>
          </section>
          <label class="private-drive-form-full">Hướng dẫn người gửi<textarea name="description" maxlength="1000" rows="3" placeholder="Ví dụ: Vui lòng gửi bản PDF và ảnh chụp rõ nét"></textarea></label>
        </div>
      </section>

      <section class="private-drive-request-section">
        <header class="private-drive-request-section-heading"><span>2</span><div><strong>Quy tắc upload</strong><small>Các trường có nhãn “Tùy chọn” có thể để trống.</small></div></header>
        <div class="private-drive-form-grid private-drive-request-rule-grid">
          <label>Phần mở rộng cho phép <span class="private-drive-optional">Tùy chọn</span><input name="allowedExtensions" placeholder="pdf, docx, jpg"><small>Để trống để chấp nhận mọi loại file.</small></label>
          <label>Mật khẩu <span class="private-drive-optional">Tùy chọn</span><input name="password" type="password" minlength="4" maxlength="128" placeholder="Không yêu cầu mật khẩu"><small>Không điền thì người gửi có thể mở link trực tiếp.</small></label>
          <label>Số file tối đa/lượt<input name="maxFiles" type="number" min="0" value="10"><small>Nhập 0 để không giới hạn.</small></label>
          <label>Dung lượng tối đa/file (MB)<input name="maxFileSizeMb" type="number" min="0" value="100"><small>Nhập 0 để không giới hạn.</small></label>
          <label>Tổng dung lượng/lượt (MB)<input name="maxTotalSizeMb" type="number" min="0" value="500"><small>Nhập 0 để không giới hạn.</small></label>
          <label>Hết hạn <span class="private-drive-optional">Tùy chọn</span><input name="expiresAt" type="datetime-local"><small>Để trống để link không tự hết hạn.</small></label>
        </div>
      </section>

      <details class="private-drive-request-advanced">
        <summary><span class="private-drive-request-section-number">3</span><div><strong>Nhận diện thương hiệu</strong><small>Tùy chọn · Mặc định dùng logo lục giác của Remotee.</small></div><b aria-hidden="true">⌄</b></summary>
        <div class="private-drive-request-advanced-body">
          <label class="private-drive-color-field">Màu thương hiệu<input name="accent" type="color" value="#3d6df2"></label>
          <label>Tên thương hiệu <span class="private-drive-optional">Tùy chọn</span><input name="companyName" maxlength="100" placeholder="Private Drive"></label>
          <label class="private-drive-form-full">URL logo <span class="private-drive-optional">Tùy chọn</span>
            <div class="private-drive-logo-field"><span class="private-drive-logo-preview-shell"><img id="private-drive-request-logo-preview" src="/assets/symbol/favicon.svg" alt="Logo xem trước"></span><input name="logoUrl" type="url" maxlength="500" placeholder="https://example.com/logo.png" data-drive-request-logo></div>
            <small>Để trống hoặc khi URL lỗi, hệ thống tự dùng logo lục giác mặc định.</small>
          </label>
        </div>
      </details>

      <label class="private-drive-check private-drive-request-sender-option"><input name="requireSender" type="checkbox" checked><span><strong>Yêu cầu thông tin người gửi</strong><small>Người gửi phải nhập họ tên và email trước khi upload.</small></span></label>
    </form>`;
  }

  function showFileRequestForm() {
    const modal = ensureDriveModal();
    modal.classList.add('is-file-request-form');
    setModalBody(fileRequestForm());
    setModalFooter('<button type="button" class="button button-secondary" data-close-private-drive>Huỷ</button><button id="private-drive-create-request" class="button button-primary" type="submit" form="private-drive-request-form">Tạo link File Request</button>');
    document.body.classList.add('private-drive-dialog-open');
    window.setTimeout(() => ensureDriveModal().querySelector('#private-drive-request-form input[name="title"]')?.focus(), 0);
  }

  async function loadRequestFolderPicker(path = '') {
    const picker = ensureDriveModal().querySelector('#private-drive-request-folder-picker');
    const list = ensureDriveModal().querySelector('#private-drive-folder-list');
    if (!picker || !list) return;
    picker.classList.remove('hidden');
    list.innerHTML = '<div class="private-drive-folder-loading"><span class="upload-spinner" aria-hidden="true"></span>Đang đọc thư mục…</div>';
    try {
      const data = await driveApi(`/api/drive/directories?path=${encodeURIComponent(path || '')}`);
      requestFolderPickerPath = String(data.path || '');
      const current = ensureDriveModal().querySelector('#private-drive-folder-current');
      if (current) current.textContent = requestFolderPickerPath || 'Thư mục gốc';
      const up = ensureDriveModal().querySelector('#private-drive-folder-up');
      if (up) {
        up.disabled = !requestFolderPickerPath;
        up.dataset.driveFolderUp = String(data.parentPath || '');
      }
      const items = Array.isArray(data.items) ? data.items : [];
      list.innerHTML = items.length
        ? items.map((item) => `<button type="button" data-drive-folder-path="${html(item.path)}"><span aria-hidden="true">▰</span><span><strong>${html(item.name)}</strong><small>${html(item.path)}</small></span><b aria-hidden="true">›</b></button>`).join('')
        : '<div class="private-drive-folder-empty"><span aria-hidden="true">▰</span><strong>Không có thư mục con</strong><p>Bạn vẫn có thể chọn thư mục hiện tại.</p></div>';
      const modalBody = ensureDriveModal().querySelector('#private-drive-modal-body');
      if (modalBody) {
        modalBody.scrollTo({ top: Math.max(0, picker.offsetTop - 12), behavior: 'smooth' });
      }
    } catch (error) {
      list.innerHTML = `<div class="private-drive-folder-empty"><span aria-hidden="true">!</span><strong>Không thể đọc thư mục</strong><p>${html(error.message)}</p></div>`;
    }
  }

  function selectRequestFolder() {
    const input = ensureDriveModal().querySelector('#private-drive-request-form input[name="destinationPath"]');
    const display = ensureDriveModal().querySelector('#private-drive-request-destination');
    if (input) input.value = requestFolderPickerPath;
    if (display) display.value = requestFolderPickerPath || 'Thư mục gốc';
    ensureDriveModal().querySelector('#private-drive-request-folder-picker')?.classList.add('hidden');
  }

  async function openRequests() {
    activeDriveView = 'requests';
    openModal('File Request', 'Tạo link để người ngoài upload vào một thư mục nhưng không xem được file khác.', '<button class="button button-primary button-small" type="button" data-drive-new-request>＋ Tạo yêu cầu</button>');
    try {
      const data = await driveApi('/api/drive/file-requests');
      const items = Array.isArray(data.items) ? data.items : [];
      setModalBody(items.length ? `<div class="private-drive-request-list">${items.map((item) => `<article><div><span class="state-pill ${item.active ? 'active-pill' : 'inactive-pill'}">${item.active ? 'Đang hoạt động' : 'Đã tắt'}</span><h4>${html(item.title)}</h4><p>${html(item.description || item.destinationPath || 'Thư mục gốc')}</p></div><dl><div><dt>Lượt gửi</dt><dd>${Number(item.submissionCount) || 0}</dd></div><div><dt>Dữ liệu nhận</dt><dd>${html(formatSize(item.receivedBytes))}</dd></div><div><dt>Thư mục</dt><dd>${html(item.destinationPath || 'Thư mục gốc')}</dd></div></dl><div class="private-drive-request-actions"><button class="button button-secondary button-small" type="button" data-drive-copy-request="${html(item.token)}">Sao chép link</button><a class="button button-secondary button-small" href="/request/${html(item.token)}" target="_blank" rel="noopener">Mở link</a>${item.active ? `<button class="button button-danger button-small" type="button" data-drive-disable-request="${html(item.token)}">Tắt</button>` : ''}</div></article>`).join('')}</div>` : driveEmpty('⇧', 'Chưa có File Request', 'Tạo yêu cầu đầu tiên để nhận file từ người ngoài.'));
    } catch (error) { setModalBody(driveEmpty('!', 'Không thể tải File Request', error.message)); }
  }

  async function submitFileRequest(form) {
    const data = new FormData(form);
    const toBytes = (name) => Math.max(0, Number(data.get(name)) || 0) * 1024 * 1024;
    const expiresInput = String(data.get('expiresAt') || '');
    const payload = {
      title: String(data.get('title') || '').trim(), destinationPath: String(data.get('destinationPath') || '').trim(),
      description: String(data.get('description') || '').trim(), allowedExtensions: String(data.get('allowedExtensions') || '').trim(),
      password: String(data.get('password') || ''), maxFiles: Number(data.get('maxFiles')) || 0,
      maxFileSize: toBytes('maxFileSizeMb'), maxTotalSize: toBytes('maxTotalSizeMb'), requireSender: data.get('requireSender') === 'on',
      expiresAt: expiresInput ? new Date(expiresInput).toISOString().replace('.000Z', 'Z') : '', accent: String(data.get('accent') || '#3d6df2'),
      companyName: String(data.get('companyName') || '').trim(), logoUrl: String(data.get('logoUrl') || '').trim()
    };
    const result = await driveApi('/api/drive/file-requests', { method: 'POST', body: JSON.stringify(payload) });
    const url = new URL(result.path, window.location.origin).toString();
    setModalBody(`<div class="private-drive-created"><span>✓</span><h4>Đã tạo File Request</h4><p>Người nhận chỉ có thể upload và không xem được nội dung trong thư mục đích.</p><div><input value="${html(url)}" readonly><button class="button button-primary" type="button" data-drive-copy-value="${html(url)}">Sao chép link</button></div><a class="button button-secondary" href="${html(url)}" target="_blank" rel="noopener">Mở thử trang upload</a></div>`);
    setModalFooter('<button type="button" class="button button-secondary" data-close-private-drive>Đóng</button><button type="button" class="button button-primary" data-drive-new-request>Tạo yêu cầu khác</button>');
    toast('Đã tạo File Request.', 'success');
  }

  async function starPath(path) {
    try {
      const metadata = await driveApi(`/api/drive/metadata?path=${encodeURIComponent(path)}`);
      const starred = !metadata.starred;
      await driveApi('/api/drive/star', { method: 'PUT', body: JSON.stringify({ path, starred }) });
      toast(starred ? 'Đã đánh dấu sao.' : 'Đã bỏ đánh dấu sao.', 'success');
      if (activeDriveView === 'starred') await openDriveSearch('', 'all', '', true);
    } catch (error) { toast(error.message); }
  }

  async function editTags(path) {
    try {
      const metadata = await driveApi(`/api/drive/metadata?path=${encodeURIComponent(path)}`);
      const current = Array.isArray(metadata.tags) ? metadata.tags.join(', ') : '';
      const value = await promptAction({ title: 'Chỉnh sửa tag', message: 'Nhập các tag để phân loại nội dung.', label: 'Danh sách tag', value: current, placeholder: 'Ví dụ: firmware, stable, khách-hàng', hint: 'Phân cách các tag bằng dấu phẩy.', confirmText: 'Lưu tag', tone: 'info' });
      if (value === null) return;
      const tags = value.split(',').map((item) => item.trim()).filter(Boolean);
      await driveApi('/api/drive/tags', { method: 'PUT', body: JSON.stringify({ path, tags }) });
      toast('Đã cập nhật tag.', 'success');
    } catch (error) { toast(error.message); }
  }

  async function openActivity(path) {
    openModal('Hoạt động & phiên bản', path, `<button class="button button-primary button-small" type="button" data-drive-create-version="${html(path)}">＋ Lưu phiên bản hiện tại</button>`);
    try {
      const metadata = await driveApi(`/api/drive/metadata?path=${encodeURIComponent(path)}`);
      const events = Array.isArray(metadata.events) ? metadata.events : [];
      const versions = Array.isArray(metadata.versions) ? [...metadata.versions].reverse() : [];
      setModalBody(`<div class="private-drive-inspector"><section><header><h4>Metadata cá nhân</h4><button class="button button-secondary button-small" type="button" data-drive-star="${html(path)}">${metadata.starred ? '★ Bỏ sao' : '☆ Đánh dấu sao'}</button><button class="button button-secondary button-small" type="button" data-drive-tags="${html(path)}">⌗ Tags</button></header><div class="private-drive-tag-row">${(metadata.tags || []).map((tag) => `<span>${html(tag)}</span>`).join('') || '<small>Chưa có tag</small>'}</div></section><section><header><h4>Phiên bản</h4><small>${versions.length} bản lưu</small></header>${versions.length ? `<div class="private-drive-version-list">${versions.map((version) => `<article><div><strong>${html(version.reason || 'Phiên bản')}</strong><small>${html(formatDate(version.createdAt))} · ${html(version.createdByName || '–')} · ${html(formatSize(version.size))}</small></div><div><a class="button button-secondary button-small" href="/api/drive/versions/download?path=${encodeURIComponent(path)}&versionId=${encodeURIComponent(version.id)}">Tải bản này</a><button class="button button-primary button-small" type="button" data-drive-restore-version="${html(version.id)}" data-drive-version-path="${html(path)}">Khôi phục</button></div></article>`).join('')}</div>` : driveEmpty('◫', 'Chưa có phiên bản', 'Lưu phiên bản hiện tại hoặc chỉnh sửa file văn bản để tạo lịch sử.')}</section><section><header><h4>Hoạt động</h4><small>${events.length} sự kiện gần nhất</small></header>${events.length ? `<div class="private-drive-event-list">${events.map((event) => `<article><span>${html(driveActionLabel(event.action))}</span><div><strong>${html(event.actor || event.username || 'Hệ thống')}</strong><small>${html(formatDate(event.at))}</small></div></article>`).join('')}</div>` : driveEmpty('◷', 'Chưa có hoạt động', 'Các thao tác trong Private Drive sẽ được ghi tại đây.')}</section></div>`);
    } catch (error) { setModalBody(driveEmpty('!', 'Không thể tải thông tin', error.message)); }
  }

  async function showChecksum(path) {
    openModal('Checksum SHA-256', path);
    try {
      const data = await driveApi(`/api/drive/checksum?path=${encodeURIComponent(path)}`);
      setModalBody(`<div class="private-drive-checksum"><span>#</span><h4>${html(data.algorithm)}</h4><code>${html(data.checksum)}</code><button class="button button-primary" type="button" data-drive-copy-value="${html(data.checksum)}">Sao chép checksum</button></div>`);
    } catch (error) { setModalBody(driveEmpty('!', 'Không thể tính checksum', error.message)); }
  }

  window.openPrivateDrivePreview = (kind, path) => {
    const modal = ensurePreviewModal();
    const name = String(path).split('/').filter(Boolean).pop() || path;
    modal.querySelector('#private-drive-preview-title').textContent = name;
    const stage = modal.querySelector('#private-drive-preview-stage');
    if (kind === 'audio') {
      stage.innerHTML = `<div class="private-drive-audio-preview"><span aria-hidden="true">♪</span><h4>${html(name)}</h4><audio src="${html(fileMediaUrl(path))}" controls preload="metadata" autoplay></audio><a class="button button-secondary" href="${html(fileDownloadUrl(path))}">Tải file</a></div>`;
    } else {
      const source = kind === 'office'
        ? `/api/drive/office-preview?path=${encodeURIComponent(path)}`
        : fileMediaUrl(path);
      stage.innerHTML = `<iframe src="${html(source)}" title="${html(name)}"></iframe>`;
    }
    modal.classList.remove('hidden');
  };

  function closePreview() {
    const modal = ensurePreviewModal();
    modal.classList.add('hidden');
    modal.querySelector('#private-drive-preview-stage').replaceChildren();
  }

  async function openShareSettings(token) {
    openModal('Tuỳ chỉnh link chia sẻ', 'Cập nhật giới hạn tải, mật khẩu, quyền upload ngược và thương hiệu của link.');
    try {
      const options = await driveApi(`/api/drive/share-options?token=${encodeURIComponent(token)}`);
      setModalBody(`<form id="private-drive-share-settings-form" class="private-drive-request-form" data-was-password-protected="${options.passwordProtected ? 'true' : 'false'}">
        <input name="token" type="hidden" value="${html(token)}">
        <div class="private-drive-form-grid">
          <label>Giới hạn lượt tải<input name="maxDownloads" type="number" min="0" max="100000" value="${Number(options.maxDownloads) || 0}"><small>0 là không giới hạn.</small></label>
          <label class="private-drive-check"><input name="passwordProtected" type="checkbox" ${options.passwordProtected ? 'checked' : ''}><span>Bảo vệ link bằng mật khẩu</span></label>
          <label>Mật khẩu mới<input name="password" type="password" minlength="4" maxlength="128" placeholder="Để trống để giữ mật khẩu hiện tại"></label>
          <label class="private-drive-check"><input name="allowUpload" type="checkbox" ${options.allowUpload ? 'checked' : ''}><span>Cho phép upload ngược</span></label>
          <label class="private-drive-check"><input name="uploadOnly" type="checkbox" ${options.uploadOnly ? 'checked' : ''}><span>Upload-only, không cho xem file</span></label>
          <label>Tiêu đề link<input name="title" maxlength="120" value="${html(options.title || '')}"></label>
          <label>Tên thương hiệu<input name="companyName" maxlength="100" value="${html(options.companyName || '')}"></label>
          <label>Màu thương hiệu<input name="accent" type="color" value="${html(options.accent || '#3d6df2')}"></label>
          <label>URL logo<input name="logoUrl" type="url" maxlength="500" value="${html(options.logoUrl || '')}"></label>
          <label class="private-drive-form-full">Lời nhắn<textarea name="message" maxlength="1000" rows="4">${html(options.message || '')}</textarea></label>
        </div>
        <div class="private-drive-form-actions"><button class="button button-primary" type="submit">Lưu tuỳ chỉnh</button></div>
      </form>`);
    } catch (error) { setModalBody(driveEmpty('!', 'Không thể tải tuỳ chọn link', error.message)); }
  }

  async function saveShareSettings(form) {
    const data = new FormData(form);
    const payload = {
      token: String(data.get('token') || ''),
      maxDownloads: Number(data.get('maxDownloads')) || 0,
      passwordProtected: data.get('passwordProtected') === 'on',
      password: String(data.get('password') || ''),
      allowUpload: data.get('allowUpload') === 'on',
      uploadOnly: data.get('uploadOnly') === 'on',
      title: String(data.get('title') || '').trim(),
      message: String(data.get('message') || '').trim(),
      accent: String(data.get('accent') || '#3d6df2'),
      companyName: String(data.get('companyName') || '').trim(),
      logoUrl: String(data.get('logoUrl') || '').trim()
    };
    if (payload.uploadOnly) payload.allowUpload = true;
    if (payload.passwordProtected && !payload.password && form.dataset.wasPasswordProtected !== 'true') {
      throw new Error('Hãy nhập mật khẩu mới khi bật bảo vệ link.');
    }
    await driveApi('/api/drive/share-options', { method: 'PUT', body: JSON.stringify(payload) });
    toast('Đã cập nhật tuỳ chọn link.', 'success');
    closeModal();
    const modalHost = window.RemoteeModalHost;
    if (typeof loadFileShareHistory === 'function' && modalHost?.contains('file-share-history-modal')) await loadFileShareHistory(true);
    if (typeof loadFileInfo === 'function' && typeof fileInfoState !== 'undefined' && fileInfoState?.path && modalHost?.contains('file-info-modal')) await loadFileInfo(fileInfoState.path, true);
  }

  async function handleView(view) {
    activeDriveView = view;
    document.querySelectorAll('[data-drive-view]').forEach((button) => button.classList.toggle('is-active', button.dataset.driveView === view));
    if (view === 'files') return;
    if (view === 'recent') return openRecent();
    if (view === 'starred') return openDriveSearch('', 'all', '', true);
    if (view === 'tags') return openTags();
    if (view === 'trash') return openTrash();
    if (view === 'requests') return openRequests();
    if (view === 'duplicates') return openDuplicates();
    if (view === 'links') return typeof openFileShareHistory === 'function' ? openFileShareHistory() : null;
  }

  async function copyText(value) {
    try {
      if (typeof writeClipboardText === 'function') await writeClipboardText(value);
      else await navigator.clipboard.writeText(value);
      toast('Đã sao chép.', 'success');
    } catch (_) { toast('Không thể sao chép tự động.'); }
  }

  async function handlePrivateDriveClick(event) {
    const view = event.target.closest('[data-drive-view]');
    if (view) { event.preventDefault(); await handleView(view.dataset.driveView); return; }
    if (event.target.closest('[data-close-private-drive]')) { closeModal(); return; }
    if (event.target.closest('[data-close-drive-preview]')) { closePreview(); return; }
    const openPath = event.target.closest('[data-drive-open-path]');
    if (openPath) {
      const path = openPath.dataset.driveOpenPath;
      const directory = openPath.dataset.driveDirectory === 'true';
      closeModal();
      if (typeof window.revealFileLocation === 'function') {
        await window.revealFileLocation(path, { directory, fileVolumeId: 'samba' });
      } else if (typeof openDirectory === 'function') {
        await openDirectory(parentDirectory(path));
      }
      return;
    }
    const tagFilter = event.target.closest('[data-drive-filter-tag]');
    if (tagFilter) { await openDriveSearch('', 'all', tagFilter.dataset.driveFilterTag, false); return; }
    const star = event.target.closest('[data-drive-star]');
    if (star) { closeFileActionMenu?.(); await starPath(star.dataset.driveStar); return; }
    const tags = event.target.closest('[data-drive-tags]');
    if (tags) { closeFileActionMenu?.(); await editTags(tags.dataset.driveTags); return; }
    const activity = event.target.closest('[data-drive-activity]');
    if (activity) { closeFileActionMenu?.(); await openActivity(activity.dataset.driveActivity); return; }
    const checksum = event.target.closest('[data-drive-checksum]');
    if (checksum) { closeFileActionMenu?.(); await showChecksum(checksum.dataset.driveChecksum); return; }
    const restoreTrash = event.target.closest('[data-drive-restore-trash]');
    if (restoreTrash) { try { await driveApi('/api/drive/trash/restore', { method: 'POST', body: JSON.stringify({ id: restoreTrash.dataset.driveRestoreTrash }) }); toast('Đã khôi phục file.', 'success'); await openTrash(); if (typeof loadFiles === 'function') await loadFiles(); } catch (error) { toast(error.message); } return; }
    const purgeTrash = event.target.closest('[data-drive-purge-trash]');
    if (purgeTrash && await confirmAction({ title: 'Xoá vĩnh viễn', message: 'Nội dung này sẽ bị xoá vĩnh viễn khỏi thùng rác.', detail: 'Hành động không thể hoàn tác.', confirmText: 'Xoá vĩnh viễn', tone: 'danger' })) { try { await driveApi(`/api/drive/trash?id=${encodeURIComponent(purgeTrash.dataset.drivePurgeTrash)}`, { method: 'DELETE' }); toast('Đã xoá vĩnh viễn.', 'success'); await openTrash(); } catch (error) { toast(error.message); } return; }
    if (event.target.closest('[data-drive-empty-trash]') && await confirmAction({ title: 'Dọn sạch thùng rác', message: 'Xoá vĩnh viễn toàn bộ nội dung trong thùng rác?', detail: 'Hành động không thể hoàn tác.', confirmText: 'Dọn sạch thùng rác', tone: 'danger' })) { try { await driveApi('/api/drive/trash', { method: 'DELETE' }); toast('Đã dọn sạch thùng rác.', 'success'); await openTrash(); } catch (error) { toast(error.message); } return; }
    const createVersion = event.target.closest('[data-drive-create-version]');
    if (createVersion) { try { await driveApi('/api/drive/versions', { method: 'POST', body: JSON.stringify({ path: createVersion.dataset.driveCreateVersion }) }); toast('Đã lưu phiên bản hiện tại.', 'success'); await openActivity(createVersion.dataset.driveCreateVersion); } catch (error) { toast(error.message); } return; }
    const restoreVersion = event.target.closest('[data-drive-restore-version]');
    if (restoreVersion && await confirmAction({ title: 'Khôi phục phiên bản', message: 'Khôi phục nội dung về phiên bản đã chọn?', detail: 'Phiên bản hiện tại sẽ được lưu lại trước khi thay thế.', confirmText: 'Khôi phục phiên bản', tone: 'warning' })) { const path = restoreVersion.dataset.driveVersionPath; try { await driveApi('/api/drive/versions/restore', { method: 'POST', body: JSON.stringify({ path, versionId: restoreVersion.dataset.driveRestoreVersion }) }); toast('Đã khôi phục phiên bản.', 'success'); await openActivity(path); if (typeof loadFiles === 'function') await loadFiles(); } catch (error) { toast(error.message); } return; }
    if (event.target.closest('[data-drive-new-request]')) { showFileRequestForm(); return; }
    if (event.target.closest('[data-drive-open-request-folder-picker]')) {
      const currentPath = ensureDriveModal().querySelector('#private-drive-request-form input[name="destinationPath"]')?.value || '';
      await loadRequestFolderPicker(currentPath);
      return;
    }
    const folderPath = event.target.closest('[data-drive-folder-path]');
    if (folderPath) { await loadRequestFolderPicker(folderPath.dataset.driveFolderPath || ''); return; }
    const folderUp = event.target.closest('[data-drive-folder-up]');
    if (folderUp) { await loadRequestFolderPicker(folderUp.dataset.driveFolderUp || ''); return; }
    if (event.target.closest('[data-drive-folder-root]')) { await loadRequestFolderPicker(''); return; }
    if (event.target.closest('[data-drive-select-request-folder]')) { selectRequestFolder(); return; }
    const copyRequest = event.target.closest('[data-drive-copy-request]');
    if (copyRequest) { await copyText(new URL(`/request/${copyRequest.dataset.driveCopyRequest}`, location.origin).toString()); return; }
    const disableRequest = event.target.closest('[data-drive-disable-request]');
    if (disableRequest && await confirmAction({ title: 'Tắt File Request', message: 'Link nhận tệp này sẽ ngừng hoạt động ngay lập tức.', confirmText: 'Tắt File Request', tone: 'danger' })) { try { await driveApi(`/api/drive/file-requests?token=${encodeURIComponent(disableRequest.dataset.driveDisableRequest)}`, { method: 'DELETE' }); toast('Đã tắt File Request.', 'success'); await openRequests(); } catch (error) { toast(error.message); } return; }
    const copyValue = event.target.closest('[data-drive-copy-value]');
    if (copyValue) { await copyText(copyValue.dataset.driveCopyValue); return; }
    const shareQr = event.target.closest('[data-drive-share-qr]');
    if (shareQr) { window.open(`/api/drive/share-qr?token=${encodeURIComponent(shareQr.dataset.driveShareQr)}`, '_blank', 'noopener'); return; }
    const shareSettings = event.target.closest('[data-drive-share-settings]');
    if (shareSettings) { await openShareSettings(shareSettings.dataset.driveShareSettings); return; }
    const qr = event.target.closest('#drive-share-qr-button');
    if (qr?.dataset.token) { window.open(`/api/drive/share-qr?token=${encodeURIComponent(qr.dataset.token)}`, '_blank', 'noopener'); return; }
  }

  async function handlePrivateDriveSubmit(event) {
    if (event.target.id === 'private-drive-search-form') {
      event.preventDefault();
      const query = document.querySelector('#private-drive-search-input')?.value.trim() || '';
      const type = document.querySelector('#private-drive-search-type')?.value || 'all';
      await openDriveSearch(query, type);
    } else if (event.target.id === 'private-drive-modal-search') {
      event.preventDefault(); const data = new FormData(event.target); await openDriveSearch(String(data.get('q') || ''), String(data.get('type') || 'all'));
    } else if (event.target.id === 'private-drive-request-form') {
      event.preventDefault();
      const button = ensureDriveModal().querySelector('#private-drive-create-request') || event.target.querySelector('[type=submit]');
      if (button) { button.disabled = true; button.textContent = 'Đang tạo link…'; }
      try { await submitFileRequest(event.target); }
      catch (error) { toast(error.message); }
      finally { if (button?.isConnected) { button.disabled = false; button.textContent = 'Tạo link File Request'; } }
    } else if (event.target.id === 'private-drive-share-settings-form') {
      event.preventDefault();
      const button = event.target.querySelector('[type=submit]');
      if (button) button.disabled = true;
      try { await saveShareSettings(event.target); }
      catch (error) { toast(error.message); }
      finally { if (button?.isConnected) button.disabled = false; }
    }
  }

  function handlePrivateDriveInput(event) {
    if (event.target.matches('[data-drive-request-logo]')) {
      const preview = ensureDriveModal().querySelector('#private-drive-request-logo-preview');
      if (preview) preview.src = event.target.value.trim() || '/assets/symbol/favicon.svg';
      return;
    }
    if (event.target.id !== 'private-drive-search-input') return;
    window.clearTimeout(driveSearchTimer);
    driveSearchController?.abort();
    const value = event.target.value.trim();
    if (value.length < 2) return;
    driveSearchTimer = window.setTimeout(() => openDriveSearch(value, document.querySelector('#private-drive-search-type')?.value || 'all'), 700);
  }

  function handlePrivateDriveError(event) {
    if (event.target?.id === 'private-drive-request-logo-preview' && !event.target.src.endsWith('/assets/symbol/favicon.svg')) {
      event.target.src = '/assets/symbol/favicon.svg';
    }
  }

  function bindPrivateDriveEvents() {
    if (driveEventController) return;
    driveEventController = new AbortController();
    const { signal } = driveEventController;
    document.addEventListener('click', handlePrivateDriveClick, { capture: true, signal });
    document.addEventListener('submit', handlePrivateDriveSubmit, { capture: true, signal });
    document.addEventListener('input', handlePrivateDriveInput, { signal });
    document.addEventListener('error', handlePrivateDriveError, { capture: true, signal });
  }

  function mountPrivateDrive() {
    bindPrivateDriveEvents();
    enhanceFilesScreen();
  }

  function unmountPrivateDrive() {
    window.clearTimeout(driveSearchTimer);
    driveSearchTimer = null;
    driveSearchController?.abort();
    driveSearchController = null;
    driveEventController?.abort();
    driveEventController = null;
    driveModal?.remove();
    drivePreviewModal?.remove();
    driveModal = null;
    drivePreviewModal = null;
    document.body.classList.remove('private-drive-dialog-open');
  }

  window.RemoteePrivateDrive = Object.freeze({
    mount: mountPrivateDrive,
    unmount: unmountPrivateDrive
  });
})();
