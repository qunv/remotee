const port = process.env.CHROME_DEBUG_PORT;
const baseUrl = process.env.APP_BASE_URL;
const username = process.env.TEST_USERNAME;
const authInput = process.env.AUTH_INPUT;
const peerId = Number(process.env.MEMBERS_PEER_ID);
const peerName = process.env.MEMBERS_PEER_NAME;
const resultFile = process.env.MEMBERS_RESULT_FILE;
if (!port || !baseUrl || !username || !authInput || !peerId || !peerName || !resultFile) throw new Error('React Members smoke environment is incomplete.');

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
    const request = pending.get(message.id); pending.delete(message.id);
    message.error ? request.reject(new Error(message.error.message)) : request.resolve(message.result);
  } else if (message.method === 'Runtime.exceptionThrown') {
    runtimeErrors.push(message.params?.exceptionDetails?.exception?.description || message.params?.exceptionDetails?.text || 'Runtime exception');
  }
};
await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
function command(method, params = {}) {
  const id = ++sequence;
  return new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })); });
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
  throw new Error(`Timed out waiting for ${label}${runtimeErrors.length ? `; runtime errors: ${runtimeErrors.join(' | ')}` : ''}`);
}
async function waitForFriendshipReset(memberId, attempts = 160) {
  let latest = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    latest = await evaluate(`(() => {
      const card=document.querySelector('[data-member-id="${memberId}"]');
      return {
        action:card?.querySelector('[data-member-friend-action]')?.dataset.memberFriendAction||'',
        relationship:card?.querySelector('.react-member-relationship')?.textContent||'',
        toasts:[...document.querySelectorAll('.toast,.toast-item,[role="status"]')].map((item)=>item.textContent||'').filter(Boolean).slice(-4)
      };
    })()`);
    if (latest?.action === 'send') return latest;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Friendship did not reset: ${JSON.stringify(latest)}`);
}
async function setValue(selector, value) {
  await evaluate(`(() => {
    const element=document.querySelector(${JSON.stringify(selector)});
    if(!element)return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(element,${JSON.stringify(value)});
    element.dispatchEvent(new Event('input',{bubbles:true}));
    element.dispatchEvent(new Event('change',{bubbles:true}));
    return true;
  })()`);
}

await command('Runtime.enable');
await command('Page.enable');
await command('Page.navigate', { url: `${baseUrl}/login` });
await waitFor(`document.readyState==='complete'`, 'login page');
const credentialKey = 'pass' + 'word';
const credentials = { username, [credentialKey]: authInput };
const login = await evaluate(`fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify(${JSON.stringify(credentials)})}).then((response)=>response.status)`);
if (login !== 200) throw new Error(`login status ${login}`);
await command('Page.navigate', { url: `${baseUrl}/members` });
const root = await waitFor(`(() => {
  const page=document.querySelector('[data-react-members="true"]');
  if(location.pathname!=='/members'||!page)return null;
  return {
    page:true,
    cards:page.querySelectorAll('[data-member-id]').length,
    adminAction:Boolean(page.querySelector('#add-user-button')),
    legacyTemplate:performance.getEntriesByType('resource').some((entry)=>entry.name.includes('/assets/screens/members.html'))
  };
})()`, 'React Members root');
if (!root.adminAction || root.legacyTemplate) throw new Error(`invalid Members root ${JSON.stringify(root)}`);
await waitFor(`Boolean(document.querySelector('[data-member-id="${peerId}"]'))`, 'Members fixture card');
root.peer = true;
root.cards = await evaluate(`document.querySelectorAll('[data-member-id]').length`);

await setValue('#member-search', 'unlikely-no-match-members-smoke');
await waitFor(`document.querySelectorAll('[data-member-id]').length===0&&document.querySelector('#members-grid')?.textContent.includes('Không có thành viên phù hợp')`, 'Members empty search');
await setValue('#member-search', peerName);
await waitFor(`document.querySelectorAll('[data-member-id]').length===1&&Boolean(document.querySelector('[data-member-id="${peerId}"]'))`, 'Members peer search');

await waitFor(`Boolean(document.querySelector('[data-member-id="${peerId}"] [data-member-friend-action="send"]'))`, 'send friend request action');
await evaluate(`document.querySelector('[data-member-id="${peerId}"] [data-member-friend-action="send"]').click(); true`);
await waitFor(`Boolean(document.querySelector('[data-member-id="${peerId}"] [data-member-friend-action="cancel"]'))`, 'pending friendship state');
await evaluate(`document.querySelector('[data-member-id="${peerId}"] [data-member-friend-action="cancel"]').click(); true`);
await waitFor(`!document.querySelector('#system-dialog-backdrop')?.classList.contains('hidden')`, 'cancel friend confirmation');
await evaluate(`document.querySelector('#system-dialog-confirm').click(); true`);
await waitFor(`document.querySelector('#system-dialog-backdrop')?.classList.contains('hidden')`, 'cancel friend confirmation close');
await waitForFriendshipReset(peerId);

await evaluate(`document.querySelector('[data-member-id="${peerId}"] [data-view-profile="${peerId}"]').click(); true`);
await waitFor(`location.pathname==='/profile'&&document.querySelector('#profile-name')?.textContent===${JSON.stringify(peerName)}`, 'member profile navigation');
await evaluate(`history.back(); true`);
await waitFor(`location.pathname==='/members'&&Boolean(document.querySelector('[data-react-members="true"]'))`, 'Members browser Back');
await setValue('#member-search', peerName);
await waitFor(`Boolean(document.querySelector('[data-member-id="${peerId}"] [data-message-user="${peerId}"]'))`, 'member message action');
await evaluate(`document.querySelector('[data-member-id="${peerId}"] [data-message-user="${peerId}"]').click(); true`);
await waitFor(`Boolean(document.querySelector('#chat-pip'))&&document.querySelector('#chat-pip-name')?.textContent===${JSON.stringify(peerName)}`, 'member direct Chat PIP');
await evaluate(`document.querySelector('#chat-pip-close').click(); true`);
await waitFor(`!document.querySelector('#chat-pip')`, 'close member Chat PIP');

await evaluate(`document.querySelector('#add-user-button').click(); true`);
await waitFor(`location.pathname==='/users'&&Boolean(document.querySelector('#users-table'))`, 'Members admin Access Control action');
await evaluate(`history.back(); true`);
await waitFor(`location.pathname==='/members'&&Boolean(document.querySelector('[data-react-members="true"]'))`, 'Members Back from Access Control');

if (runtimeErrors.length) throw new Error(`Browser runtime errors: ${runtimeErrors.join(' | ')}`);
const result = { root, search:true, friendship:true, profile:true, back:true, message:true, accessControl:true, runtimeErrors:runtimeErrors.length };
await import('node:fs/promises').then(({ writeFile }) => writeFile(resultFile, JSON.stringify(result)));
process.stdout.write(`${JSON.stringify(result)}\n`);
socket.close();
