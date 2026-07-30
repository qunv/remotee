import { privateDriveApi } from './private-drive-api';

interface CompatibilityOptions {
  openShareSettings: (token: string) => void;
  previewFile: (path: string) => void;
}

function input(selector: string): HTMLInputElement | null {
  return document.querySelector<HTMLInputElement>(selector);
}

function ensureAdvancedShareFields(): void {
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

function resetShareOptions(file?: { name?: string; directory?: boolean }): void {
  ensureAdvancedShareFields();
  const values: Record<string, string> = {
    '#drive-share-max-downloads': '0',
    '#drive-share-password': '',
    '#drive-share-title': file?.name ?? '',
    '#drive-share-company': '',
    '#drive-share-accent': '#3d6df2',
    '#drive-share-logo': '',
  };
  Object.entries(values).forEach(([selector, value]) => { const field = input(selector); if (field) field.value = value; });
  const message = document.querySelector<HTMLTextAreaElement>('#drive-share-message');
  if (message) message.value = '';
  ['#drive-share-allow-upload', '#drive-share-upload-only'].forEach((selector) => {
    const field = input(selector);
    if (field) {
      field.checked = false;
      field.disabled = !file?.directory;
    }
  });
  const qr = document.querySelector<HTMLButtonElement>('#drive-share-qr-button');
  if (qr) {
    qr.disabled = true;
    delete qr.dataset.token;
  }
}

async function saveShareOptions(token: string): Promise<void> {
  ensureAdvancedShareFields();
  const password = input('#drive-share-password')?.value ?? '';
  const uploadOnly = Boolean(input('#drive-share-upload-only')?.checked);
  await privateDriveApi.saveShareOptions({
    token,
    maxDownloads: Number(input('#drive-share-max-downloads')?.value) || 0,
    password,
    passwordProtected: Boolean(password),
    allowUpload: uploadOnly || Boolean(input('#drive-share-allow-upload')?.checked),
    uploadOnly,
    title: input('#drive-share-title')?.value.trim() ?? '',
    message: document.querySelector<HTMLTextAreaElement>('#drive-share-message')?.value.trim() ?? '',
    accent: input('#drive-share-accent')?.value || '#3d6df2',
    companyName: input('#drive-share-company')?.value.trim() ?? '',
    logoUrl: input('#drive-share-logo')?.value.trim() ?? '',
  });
  const qr = document.querySelector<HTMLButtonElement>('#drive-share-qr-button');
  if (qr) {
    qr.disabled = false;
    qr.dataset.token = token;
  }
}

export function installPrivateDriveCompatibility(options: CompatibilityOptions): () => void {
  window.resetPrivateDriveShareOptions = resetShareOptions;
  window.savePrivateDriveShareOptions = saveShareOptions;
  window.openPrivateDrivePreview = (_kind, path) => options.previewFile(path);

  const click = (event: MouseEvent) => {
    const target = event.target instanceof Element ? event.target : null;
    const settings = target?.closest<HTMLElement>('[data-drive-share-settings]');
    if (settings?.dataset.driveShareSettings) {
      event.preventDefault();
      options.openShareSettings(settings.dataset.driveShareSettings);
      return;
    }
    const qr = target?.closest<HTMLElement>('[data-drive-share-qr], #drive-share-qr-button');
    const token = qr?.dataset.driveShareQr || qr?.dataset.token;
    if (token) {
      event.preventDefault();
      window.open(privateDriveApi.shareQrUrl(token), '_blank', 'noopener');
    }
  };
  document.addEventListener('click', click, true);
  return () => {
    document.removeEventListener('click', click, true);
    delete window.resetPrivateDriveShareOptions;
    delete window.savePrivateDriveShareOptions;
    delete window.openPrivateDrivePreview;
  };
}
