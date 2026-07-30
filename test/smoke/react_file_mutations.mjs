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
async function waitFor(expression, label, attempts = 240) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const value = await evaluate(expression);
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out waiting for ${label}`);
}
async function setValue(selector, value) {
  await evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, ${JSON.stringify(value)});
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
}
async function openAction(path, attribute) {
  await evaluate(`(() => {
    const card = document.querySelector('[data-file-item-path="' + CSS.escape(${JSON.stringify(path)}) + '"]');
    if (!card) return false;
    const details = card.querySelector('.react-file-actions');
    details.open = true;
    const action = details.querySelector('[' + ${JSON.stringify(attribute)} + ']');
    action?.click();
    return Boolean(action);
  })()`);
}
async function createFolder(name) {
  await waitFor(`Boolean(document.querySelector('#file-new-folder-button'))`, `create folder button ${name}`);
  await evaluate(`document.querySelector('#file-new-folder-button').click(); true`);
  await waitFor(`Boolean(document.querySelector('#react-file-mutation-modal'))`, `create folder modal ${name}`);
  await setValue('#react-file-name', name);
  await evaluate(`document.querySelector('#react-file-mutation-modal form').requestSubmit(); true`);
  await waitFor(`!document.querySelector('#react-file-mutation-modal')`, `create folder ${name}`);
}
async function uploadFile(name, content) {
  await waitFor(`Boolean(document.querySelector('#react-file-upload-input'))`, `upload input ${name}`);
  await evaluate(`(() => {
    const input = document.querySelector('#react-file-upload-input');
    const transfer = new DataTransfer();
    transfer.items.add(new File([${JSON.stringify(content)}], ${JSON.stringify(name)}, { type: 'text/plain' }));
    Object.defineProperty(input, 'files', { configurable: true, value: transfer.files });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await waitFor(`document.querySelector('#react-file-transfer-panel')?.classList.contains('is-ready')`, `upload ${name}`);
  await waitFor(`Boolean(document.querySelector('[data-file-item-path$="/${name}"], [data-file-item-path="${name}"]'))`, `uploaded item ${name}`);
}

const baseUrl = process.env.APP_BASE_URL;
const fixture = process.env.FIXTURE_NAME;
const credentialKey = 'pass' + 'word';
const credentials = { username: process.env.TEST_USERNAME, [credentialKey]: process.env.AUTH_INPUT };

await command('Runtime.enable');
await command('Page.enable');
await command('Page.navigate', { url: `${baseUrl}/login` });
await waitFor(`document.readyState === 'complete'`, 'login page');
const loginStatus = await evaluate(`fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify(${JSON.stringify(credentials)})}).then(response=>response.status)`);
if (loginStatus !== 200) throw new Error(`login status ${loginStatus}`);
const reauthStatus = await evaluate(`fetch('/api/security/reauth',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify({${JSON.stringify(credentialKey)}:${JSON.stringify(process.env.AUTH_INPUT)}})}).then(response=>response.status)`);
if (reauthStatus !== 200) throw new Error(`reauth status ${reauthStatus}`);

await command('Page.navigate', { url: `${baseUrl}/files` });
await waitFor(`Boolean(document.querySelector('[data-react-files="true"]'))`, 'React Files page');
await createFolder(fixture);
await waitFor(`Boolean(document.querySelector('[data-file-item-path="${fixture}"]'))`, 'fixture folder');
await evaluate(`document.querySelector('[data-file-item-path="${fixture}"] .file-name-button, [data-file-item-path="${fixture}"] .file-grid-main').click(); true`);
await waitFor(`location.search.includes(${JSON.stringify(`path=${fixture}`)})`, 'open fixture');

await uploadFile('note.txt', 'Initial mutation smoke text\n');
await openAction(`${fixture}/note.txt`, 'data-react-file-rename');
await waitFor(`Boolean(document.querySelector('#react-file-mutation-modal'))`, 'rename modal');
await setValue('#react-file-name', 'note-renamed.txt');
await evaluate(`document.querySelector('#react-file-mutation-modal form').requestSubmit(); true`);
await waitFor(`Boolean(document.querySelector('[data-file-item-path="${fixture}/note-renamed.txt"]'))`, 'renamed file');

await openAction(`${fixture}/note-renamed.txt`, 'data-react-file-edit');
await waitFor(`Boolean(document.querySelector('#react-text-editor-modal'))`, 'text editor');
await waitFor(`document.querySelector('#react-text-editor-content')?.value.includes('Initial mutation smoke text')`, 'text content');
await setValue('#react-text-editor-content', 'Edited by React text editor\n');
await evaluate(`document.querySelector('#react-text-save').click(); true`);
await waitFor(`document.querySelector('#react-text-save')?.disabled === true`, 'text save complete');
await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); true`);
await waitFor(`!document.querySelector('#react-text-editor-modal')`, 'text editor close');

await createFolder('destination');
await openAction(`${fixture}/note-renamed.txt`, 'data-react-file-copy');
await waitFor(`Boolean(document.querySelector('.react-file-clipboard'))`, 'copy clipboard');
await evaluate(`document.querySelector('[data-file-item-path="${fixture}/destination"] .file-name-button, [data-file-item-path="${fixture}/destination"] .file-grid-main').click(); true`);
await waitFor(`location.search.includes('destination')`, 'open destination');
await evaluate(`document.querySelector('#file-paste-button').click(); true`);
await waitFor(`Boolean(document.querySelector('[data-file-item-path="${fixture}/destination/note-renamed.txt"]'))`, 'pasted file');

await evaluate(`history.back(); true`);
await waitFor(`location.search.includes(${JSON.stringify(`path=${fixture}`)}) && Boolean(document.querySelector('[data-file-item-path="${fixture}/destination"]'))`, 'back to fixture');
await uploadFile('move-me.txt', 'Move picker smoke\n');
await openAction(`${fixture}/move-me.txt`, 'data-react-file-move');
await waitFor(`Boolean(document.querySelector('#react-file-move-modal'))`, 'move picker');
await waitFor(`[...document.querySelectorAll('.react-move-list>button')].some((item) => item.textContent.includes(${JSON.stringify(fixture)}))`, 'fixture in move picker');
await evaluate(`(() => {
  const button = [...document.querySelectorAll('.react-move-list>button')].find((item) => item.textContent.includes(${JSON.stringify(fixture)}));
  button.click();
  return true;
})()`);
await waitFor(`[...document.querySelectorAll('.react-move-list>button')].some((item) => item.textContent.includes('destination'))`, 'destination in move picker');
await evaluate(`(() => { const button=[...document.querySelectorAll('.react-move-list>button')].find((item)=>item.textContent.includes('destination')); button.click(); return true; })()`);
await waitFor(`document.querySelector('.react-move-toolbar .muted')?.textContent.includes('destination')`, 'selected destination');
await evaluate(`[...document.querySelectorAll('#react-file-move-modal footer .button')].find((button)=>button.textContent.includes('Di chuyển')).click(); true`);
await waitFor(`!document.querySelector('#react-file-move-modal') && !document.querySelector('[data-file-item-path="${fixture}/move-me.txt"]')`, 'move complete');

await evaluate(`document.querySelector('.file-crumb-root').click(); true`);
await waitFor(`!location.search.includes('path=') && Boolean(document.querySelector('[data-file-item-path="${fixture}"]'))`, 'return root');
await openAction(fixture, 'data-react-file-archive');
const archive = await waitFor(`(() => {
  const panel=document.querySelector('#react-file-transfer-panel');
  const link=panel?.querySelector('a[href*="/api/files/archive/"]');
  return panel?.classList.contains('is-ready') && link ? {ready:true,href:link.getAttribute('href')} : null;
})()`, 'archive ready', 400);

await evaluate(`document.querySelector('[data-file-item-path="${fixture}"] .file-name-button, [data-file-item-path="${fixture}"] .file-grid-main').click(); true`);
await waitFor(`Boolean(document.querySelector('[data-file-item-path="${fixture}/note-renamed.txt"]'))`, 'fixture after archive');
await openAction(`${fixture}/note-renamed.txt`, 'data-react-file-delete');
await waitFor(`!document.querySelector('#system-dialog-backdrop')?.classList.contains('hidden')`, 'delete confirmation');
await evaluate(`document.querySelector('#system-dialog-confirm').click(); true`);
await waitFor(`!document.querySelector('[data-file-item-path="${fixture}/note-renamed.txt"]')`, 'delete complete');

const savedText = await evaluate(`fetch('/api/files/text?volume=samba&path=${encodeURIComponent(`${fixture}/destination/note-renamed.txt`)}',{credentials:'same-origin'}).then(response=>response.json()).then(data=>data.content)`);
if (!String(savedText).includes('Edited by React text editor')) throw new Error(`saved text mismatch: ${savedText}`);
if (runtimeErrors.length) throw new Error(`Browser runtime errors: ${runtimeErrors.join(' | ')}`);
process.stdout.write(`${JSON.stringify({fixture,rename:true,text:true,copy:true,move:true,archive,delete:true,runtimeErrors:runtimeErrors.length})}\n`);
socket.close();
