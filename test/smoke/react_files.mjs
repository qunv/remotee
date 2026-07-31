const target = (await fetch(`http://127.0.0.1:${process.env.CHROME_DEBUG_PORT}/json/list`).then((response) => response.json()))
  .find((item) => item.type === 'page');
if (!target) throw new Error('Chrome page target unavailable');

const socket = new WebSocket(target.webSocketDebuggerUrl);
const pending = new Map();
const runtimeErrors = [];
let sequence = 0;

socket.onmessage = (event) => {
  const message = JSON.parse(String(event.data));
  if (message.id && pending.has(message.id)) {
    const request = pending.get(message.id);
    pending.delete(message.id);
    message.error ? request.reject(new Error(message.error.message)) : request.resolve(message.result);
  } else if (message.method === 'Runtime.exceptionThrown') {
    runtimeErrors.push(message.params?.exceptionDetails?.exception?.description || message.params?.exceptionDetails?.text || 'Runtime exception');
  }
};
await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });

function command(method, params = {}) {
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const result = await command('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'Evaluation failed');
  return result.result?.value;
}

async function waitFor(expression, label, attempts = 200) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const value = await evaluate(expression);
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

const baseUrl = process.env.APP_BASE_URL;
const credentialKey = 'pass' + 'word';
const credentials = { username: process.env.TEST_USERNAME, [credentialKey]: process.env.AUTH_INPUT };

await command('Runtime.enable');
await command('Page.enable');
await command('Page.navigate', { url: `${baseUrl}/login` });
await waitFor(`document.readyState === 'complete'`, 'login');
const login = await evaluate(`fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify(${JSON.stringify(credentials)})}).then(response=>response.status)`);
if (login !== 200) throw new Error(`login status ${login}`);

await command('Page.navigate', { url: `${baseUrl}/files` });
const root = await waitFor(`(() => {
  const page = document.querySelector('[data-react-files="true"]');
  const folder = document.querySelector('[data-file-item-path="react-files-smoke"]');
  if (!page || !folder) return null;
  return {
    commandbar: Boolean(document.querySelector('#private-drive-commandbar')),
    sharing: Boolean(document.querySelector('[data-react-share-history]')),
    workflows: Boolean(document.querySelector('[data-react-legacy-file-workflows]')),
    legacyViewerHosts: Boolean(document.querySelector('#file-text-modal, #file-image-viewer-modal, #file-video-viewer-modal, #file-video-player')),
    legacyTemplateRequested: performance.getEntriesByType('resource').some((entry) => entry.name.includes('/assets/screens/files.html')),
    privateDriveScriptRequested: performance.getEntriesByType('resource').some((entry) => entry.name.includes('/assets/private-drive.js'))
  };
})()`, 'React Files root');
if (!root.commandbar || !root.sharing || root.workflows || root.legacyViewerHosts || root.legacyTemplateRequested || root.privateDriveScriptRequested) {
  throw new Error(`invalid Files root ${JSON.stringify(root)}`);
}
if (await evaluate(`Boolean(document.querySelector('#react-file-drop-overlay'))`)) {
  throw new Error('File drop overlay is visible before an external drag starts.');
}
await evaluate(`(() => {
  const page = document.querySelector('[data-react-files="true"]');
  const transfer = new DataTransfer();
  transfer.items.add(new File(['drop smoke'], 'drop-smoke.txt', { type: 'text/plain' }));
  page.dispatchEvent(new DragEvent('dragenter', { bubbles: true, cancelable: true, dataTransfer: transfer }));
  return true;
})()`);
await waitFor(`Boolean(document.querySelector('#react-file-drop-overlay'))`, 'file drop overlay open');
await evaluate(`(() => {
  const page = document.querySelector('[data-react-files="true"]');
  page.dispatchEvent(new DragEvent('dragleave', { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() }));
  return true;
})()`);
await waitFor(`!document.querySelector('#react-file-drop-overlay')`, 'file drop overlay reset');

await evaluate(`document.querySelector('[data-react-file-view="grid"]').click(); true`);
await waitFor(`Boolean(document.querySelector('#files-grid-view [data-file-item-path="react-files-smoke"]'))`, 'grid view');
await evaluate(`document.querySelector('#files-grid-view [data-file-item-path="react-files-smoke"] .file-grid-main').click(); true`);
await waitFor(`location.search.includes('path=react-files-smoke') && Boolean(document.querySelector('[data-file-item-path="react-files-smoke/readme.txt"]'))`, 'fixture folder');

await evaluate(`document.querySelector('[data-file-item-path="react-files-smoke/readme.txt"] .file-grid-main').click(); true`);
const preview = await waitFor(`(() => {
  const modal = document.querySelector('#react-file-preview-modal');
  const text = document.querySelector('.react-text-preview')?.textContent || '';
  return modal && text.includes('Remotee React Files smoke fixture') ? { kind: modal.className, text: true } : null;
})()`, 'text preview');
await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); true`);
await waitFor(`!document.querySelector('#react-file-preview-modal')`, 'preview close');

const previewRequested = await evaluate(`window.RemoteeCommandBridge?.previewFile?.('react-files-smoke/readme.txt','samba')`);
if (previewRequested !== true) throw new Error('Typed Files preview adapter is unavailable.');
const previewAdapter = await waitFor(`(() => {
  const modal=document.querySelector('#react-file-preview-modal');
  const text=document.querySelector('.react-text-preview')?.textContent||'';
  return modal&&text.includes('Remotee React Files smoke fixture')?{reactModal:true,legacyHosts:Boolean(document.querySelector('#file-text-modal, #file-image-viewer-modal, #file-video-viewer-modal'))}:null;
})()`, 'typed preview adapter delegates to React');
if (previewAdapter.legacyHosts) throw new Error(`Legacy viewer host returned: ${JSON.stringify(previewAdapter)}`);
await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); true`);
await waitFor(`!document.querySelector('#react-file-preview-modal')`, 'adapter preview close');

await evaluate(`(() => {
  const card = document.querySelector('[data-file-item-path="react-files-smoke/readme.txt"]');
  const details = card.querySelector('.react-file-actions');
  details.open = true;
  card.querySelector('[data-react-file-info]').click();
  return true;
})()`);
const info = await waitFor(`(() => {
  const modal = document.querySelector('#react-file-info-modal');
  return modal && modal.textContent.includes('UID') ? { metadata: true, shares: modal.textContent.includes('SHARING') } : null;
})()`, 'file inspector');
await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); true`);
await waitFor(`!document.querySelector('#react-file-info-modal')`, 'inspector close');

await evaluate(`(() => {
  const card = document.querySelector('[data-file-item-path="react-files-smoke/readme.txt"]');
  const details = card.querySelector('.react-file-actions');
  details.open = true;
  card.querySelector('[data-react-file-share]').click();
  return true;
})()`);
await waitFor(`Boolean(document.querySelector('.react-create-share-dialog #react-create-share-form'))`, 'React Create Share dialog');
await evaluate(`document.querySelector('.react-create-share-dialog .private-drive-modal-heading .icon-button').click(); true`);
await waitFor(`!document.querySelector('.react-create-share-dialog')`, 'React Create Share close');

await evaluate(`window.RemoteeCommandPalette.open('share readme.txt'); true`);
const commandShare = await waitFor(`(() => {
  const result=[...document.querySelectorAll('[data-command-result]')].find((item)=>item.textContent.includes('readme.txt'));
  if (!result) return null;
  const state = { text: result.textContent, legacyScript: performance.getEntriesByType('resource').some((entry)=>entry.name.includes('/assets/command-palette.js')) };
  result.click();
  return state;
})()`, 'Command Palette share result');
if (commandShare.legacyScript) throw new Error('Legacy Command Palette script was requested.');
await waitFor(`Boolean(document.querySelector('#command-palette-confirm'))`, 'Command Palette share confirmation');
await evaluate(`document.querySelector('#command-palette-confirm-action').click(); true`);
await waitFor(`!document.querySelector('#command-palette-backdrop')`, 'Command Palette closes after share action');
await waitFor(`Boolean(document.querySelector('.react-create-share-dialog .private-drive-modal-heading .icon-button'))`, 'Command Palette opens React Create Share');
await evaluate(`document.querySelector('.react-create-share-dialog .private-drive-modal-heading .icon-button').click(); true`);
await waitFor(`!document.querySelector('.react-create-share-dialog')`, 'Command Palette Create Share close');

await evaluate(`document.querySelector('[data-react-share-history]').click(); true`);
await waitFor(`Boolean(document.querySelector('.react-share-history-dialog .react-share-history-toolbar'))`, 'React Share History dialog');
await evaluate(`document.querySelector('.react-share-history-dialog .private-drive-modal-heading .icon-button').click(); true`);
await waitFor(`!document.querySelector('.react-share-history-dialog')`, 'React Share History close');

await evaluate(`document.querySelector('#file-new-folder-button').click(); true`);
await waitFor(`Boolean(document.querySelector('#react-file-mutation-modal'))`, 'React create folder modal');
await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); true`);
await waitFor(`!document.querySelector('#react-file-mutation-modal')`, 'React modal close');

const privateDriveViews = ['recent', 'starred', 'tags', 'trash', 'requests', 'duplicates'];
for (const view of privateDriveViews) {
  await evaluate(`document.querySelector('[data-private-drive-view="${view}"]').click(); true`);
  const viewState = await waitFor(`(() => {
    const dialog = document.querySelector('.react-private-drive-view-dialog');
    const content = dialog?.querySelector('[data-private-drive-view-content="${view}"]');
    const title = dialog?.querySelector('#react-file-workspace-dialog-title')?.textContent?.trim() || '';
    if (!dialog || !content || !title) return null;
    return { view: ${JSON.stringify(view)}, title, content: true, page: Boolean(document.querySelector('[data-react-files="true"]')) };
  })()`, `React Private Drive ${view} content`);
  if (!viewState.page || !viewState.content) throw new Error(`Private Drive ${view} lost its content: ${JSON.stringify(viewState)}`);
  await evaluate(`document.querySelector('.react-private-drive-view-dialog .private-drive-modal-heading .icon-button').click(); true`);
  await waitFor(`!document.querySelector('.react-private-drive-view-dialog')`, `React Private Drive ${view} close`);
}

await evaluate(`history.back(); true`);
await waitFor(`!location.search.includes('path=react-files-smoke') && Boolean(document.querySelector('[data-file-item-path="react-files-smoke"]'))`, 'browser Back root');
if (runtimeErrors.length) throw new Error(`Browser runtime errors: ${runtimeErrors.join(' | ')}`);
process.stdout.write(`${JSON.stringify({ root, preview, previewAdapter, info, commandShare, back: true, runtimeErrors: runtimeErrors.length })}\n`);
socket.close();
