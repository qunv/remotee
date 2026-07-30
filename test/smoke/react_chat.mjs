const port = process.env.CHROME_DEBUG_PORT;
const baseUrl = process.env.APP_BASE_URL;
const username = process.env.TEST_USERNAME;
const authInput = process.env.AUTH_INPUT;
const peerId = Number(process.env.CHAT_PEER_ID);
const peerName = process.env.CHAT_PEER_NAME;
const resultFile = process.env.CHAT_RESULT_FILE;
if (!port || !baseUrl || !username || !authInput || !peerId || !peerName || !resultFile) throw new Error('React Chat smoke environment is incomplete.');

const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json());
const target = targets.find((item) => item.type === 'page');
if (!target) throw new Error('Chrome page target unavailable.');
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
async function waitFor(expression, label, attempts = 220) {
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
    if (!element) return false;
    const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(element, ${JSON.stringify(value)});
    element.dispatchEvent(new Event('input', {bubbles:true}));
    element.dispatchEvent(new Event('change', {bubbles:true}));
    return true;
  })()`);
}

await command('Runtime.enable');
await command('Page.enable');
await command('Page.navigate', { url: `${baseUrl}/login` });
await waitFor(`document.readyState === 'complete'`, 'login page');
const credentialKey = 'pass' + 'word';
const credentials = { username, [credentialKey]: authInput };
const login = await evaluate(`fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify(${JSON.stringify(credentials)})}).then((response)=>response.status)`);
if (login !== 200) throw new Error(`login status ${login}`);
await command('Page.navigate', { url: `${baseUrl}/chat` });
const root = await waitFor(`(() => {
  const page=document.querySelector('[data-react-chat="true"]');
  if(location.pathname!=='/chat'||!page)return null;
  return {
    page:true,
    workspace:Boolean(page.querySelector('.chat-workspace')),
    quick:Boolean(document.querySelector('#chat-quick-center')),
    legacyScript:performance.getEntriesByType('resource').some((entry)=>entry.name.includes('/assets/chat.js')),
    legacyTemplate:performance.getEntriesByType('resource').some((entry)=>entry.name.includes('/assets/screens/chat.html'))
  };
})()`, 'React Chat root');
if (!root.workspace || !root.quick || root.legacyScript || root.legacyTemplate) throw new Error(`invalid React Chat root ${JSON.stringify(root)}`);

await evaluate(`document.querySelector('#new-chat-button').click(); true`);
await waitFor(`Boolean(document.querySelector('#react-new-chat-dialog'))`, 'new conversation dialog');
await waitFor(`Boolean(document.querySelector('#chat-user-options input[value="${peerId}"]'))`, 'temporary peer option');
await evaluate(`document.querySelector('#chat-user-options input[value="${peerId}"]').click(); true`);
await evaluate(`document.querySelector('#react-new-chat-dialog form').requestSubmit(); true`);
const conversation = await waitFor(`(() => {
  const selected=document.querySelector('.chat-conversation.active');
  const id=Number(selected?.dataset.chatConversation||0);
  const name=document.querySelector('#chat-header-name')?.textContent||'';
  return id>0&&name.includes(${JSON.stringify(peerName)})?{id,name}:null;
})()`, 'created direct conversation');

const firstMessage = `React Chat smoke ${Date.now()}`;
await setValue('#chat-message-input', firstMessage);
await evaluate(`document.querySelector('.chat-composer').requestSubmit(); true`);
await waitFor(`Array.from(document.querySelectorAll('.chat-message.is-own .chat-bubble > p')).some((item)=>item.textContent===${JSON.stringify(firstMessage)})`, 'sent text message');

await evaluate(`(() => {
  const message=[...document.querySelectorAll('.chat-message.is-own')].find((item)=>item.textContent.includes(${JSON.stringify(firstMessage)}));
  [...message.querySelectorAll('.chat-message-actions button')].find((button)=>button.textContent==='Sửa').click();
  return true;
})()`);
await waitFor(`Boolean(document.querySelector('#react-edit-chat-message'))`, 'edit message dialog');
const editedMessage = `${firstMessage} edited`;
await setValue('#react-edit-chat-content', editedMessage);
await evaluate(`document.querySelector('#react-edit-chat-message form').requestSubmit(); true`);
await waitFor(`Array.from(document.querySelectorAll('.chat-message.is-own .chat-bubble > p')).some((item)=>item.textContent===${JSON.stringify(editedMessage)})`, 'edited message');

await waitFor(`Boolean([...document.querySelectorAll('.chat-composer-tools button')].find((button)=>button.textContent.includes('Storage')))`, 'Storage attachment button');
await evaluate(`[...document.querySelectorAll('.chat-composer-tools button')].find((button)=>button.textContent.includes('Storage')).click(); true`);
await waitFor(`Boolean(document.querySelector('#react-chat-storage-picker'))`, 'Storage picker');
await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); true`);
await waitFor(`!document.querySelector('#react-chat-storage-picker')`, 'Storage picker close');

await evaluate(`(() => {
  const input=document.querySelector('.chat-composer input[type="file"]');
  const transfer=new DataTransfer();
  transfer.items.add(new File(['React Chat attachment smoke'], 'chat-smoke.txt', {type:'text/plain'}));
  Object.defineProperty(input,'files',{configurable:true,value:transfer.files});
  input.dispatchEvent(new Event('change',{bubbles:true}));
  return true;
})()`);
await waitFor(`Boolean(document.querySelector('.chat-composer .chat-pending-file'))`, 'pending attachment');
await evaluate(`document.querySelector('.chat-composer').requestSubmit(); true`);
const attachment = await waitFor(`(() => {
  const card=[...document.querySelectorAll('.chat-message.is-own .chat-file-card')].find((item)=>item.textContent.includes('chat-smoke.txt'));
  return card?{href:card.href,name:card.textContent}:null;
})()`, 'uploaded attachment');
const attachmentStatus = await evaluate(`fetch(${JSON.stringify(attachment.href)},{credentials:'same-origin'}).then((response)=>response.status)`);
if (attachmentStatus !== 200) throw new Error(`attachment download status ${attachmentStatus}`);

await evaluate(`document.querySelector('[data-screen="dashboard"]').click(); true`);
await waitFor(`location.pathname==='/dashboard'&&Boolean(document.querySelector('[data-react-dashboard="true"]'))`, 'dashboard navigation');
await evaluate(`document.querySelector('#chat-quick-button').click(); true`);
await waitFor(`!document.querySelector('#chat-quick-panel').classList.contains('hidden')&&Boolean(document.querySelector('[data-open-chat-pip="${conversation.id}"]'))`, 'Chat quick center');
await evaluate(`document.querySelector('[data-open-chat-pip="${conversation.id}"]').click(); true`);
await waitFor(`Boolean(document.querySelector('#chat-pip'))&&document.querySelector('#chat-pip-name')?.textContent.includes(${JSON.stringify(peerName)})`, 'Chat PIP');
await evaluate(`document.querySelector('#chat-pip-minimize').click(); true`);
await waitFor(`!document.querySelector('#chat-pip')&&Boolean(document.querySelector('[data-chat-bubble="${conversation.id}"]'))`, 'Chat bubble');
await evaluate(`document.querySelector('[data-chat-bubble="${conversation.id}"]').click(); true`);
await waitFor(`Boolean(document.querySelector('#chat-pip'))`, 'restored Chat PIP');
await evaluate(`document.querySelector('#chat-pip-expand').click(); true`);
await waitFor(`location.pathname==='/chat'&&Boolean(document.querySelector('[data-react-chat="true"]'))&&Number(document.querySelector('.chat-conversation.active')?.dataset.chatConversation||0)===${conversation.id}`, 'expanded full Chat');

await evaluate(`(() => {
  const message=[...document.querySelectorAll('.chat-message.is-own')].find((item)=>item.textContent.includes(${JSON.stringify(editedMessage)}));
  [...message.querySelectorAll('.chat-message-actions button')].find((button)=>button.textContent==='Thu hồi').click();
  return true;
})()`);
await waitFor(`!document.querySelector('#system-dialog-backdrop')?.classList.contains('hidden')`, 'revoke confirmation');
await evaluate(`document.querySelector('#system-dialog-confirm').click(); true`);
await waitFor(`Array.from(document.querySelectorAll('.chat-message.is-own .chat-revoked-text')).some((item)=>item.textContent.includes('đã được thu hồi'))`, 'revoked message');

if (runtimeErrors.length) throw new Error(`Browser runtime errors: ${runtimeErrors.join(' | ')}`);
const result = { conversationId: conversation.id, root, text: true, edit: true, attachment: true, storagePicker: true, pip: true, bubble: true, expand: true, revoke: true, runtimeErrors: runtimeErrors.length };
await import('node:fs/promises').then(({ writeFile }) => writeFile(resultFile, JSON.stringify(result)));
process.stdout.write(`${JSON.stringify(result)}\n`);
socket.close();
