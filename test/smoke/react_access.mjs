const port = process.env.CHROME_DEBUG_PORT;
const baseUrl = process.env.APP_BASE_URL;
const username = process.env.TEST_USERNAME;
const authInput = process.env.AUTH_INPUT;
const fixtureUsername = process.env.ACCESS_FIXTURE_USERNAME;
const fixtureName = process.env.ACCESS_FIXTURE_NAME;
const updatedName = process.env.ACCESS_UPDATED_NAME;
const fixtureAuthInput = process.env.ACCESS_FIXTURE_AUTH_INPUT;
const siteKey = process.env.ACCESS_SITE_KEY;
const siteName = process.env.ACCESS_SITE_NAME;
const siteUpdatedName = process.env.ACCESS_SITE_UPDATED_NAME;
const resultFile = process.env.ACCESS_RESULT_FILE;
if (!port || !baseUrl || !username || !authInput || !fixtureUsername || !fixtureName || !updatedName || !fixtureAuthInput || !siteKey || !siteName || !siteUpdatedName || !resultFile) throw new Error('React Access smoke environment is incomplete.');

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
async function waitFor(expression, label, attempts = 240) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const value = await evaluate(expression);
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const diagnostic = await evaluate(`(() => ({href:location.href,body:(document.body?.innerText||'').slice(0,1000),root:document.querySelector('#screen-root')?.innerHTML?.slice(0,600)||''}))()`);
  throw new Error(`Timed out waiting for ${label}; diagnostic=${JSON.stringify(diagnostic)}${runtimeErrors.length ? `; runtime errors=${runtimeErrors.join(' | ')}` : ''}`);
}
async function setValue(selector, value) {
  const changed = await evaluate(`(() => {
    const element=document.querySelector(${JSON.stringify(selector)}); if(!element)return false;
    const prototype=element instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:element instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype,'value').set.call(element,${JSON.stringify(value)});
    element.dispatchEvent(new Event('input',{bubbles:true})); element.dispatchEvent(new Event('change',{bubbles:true})); return true;
  })()`);
  if (!changed) throw new Error(`Could not set ${selector}`);
}
async function setChecked(selector, checked) {
  const changed = await evaluate(`(() => { const element=document.querySelector(${JSON.stringify(selector)}); if(!element)return false; if(element.checked!==${checked})element.click(); return element.checked===${checked}; })()`);
  if (!changed) throw new Error(`Could not set checkbox ${selector}`);
}
async function confirmSystemDialog(label) {
  await waitFor(`Boolean(document.querySelector('#system-dialog-backdrop')&&!document.querySelector('#system-dialog-backdrop').classList.contains('hidden')&&document.querySelector('#system-dialog-confirm'))`, `${label} confirmation`);
  await evaluate(`document.querySelector('#system-dialog-confirm').click(); true`);
  await waitFor(`document.querySelector('#system-dialog-backdrop')?.classList.contains('hidden')`, `${label} confirmation close`);
}
async function persistProgress(value) {
  await import('node:fs/promises').then(({ writeFile }) => writeFile(resultFile, JSON.stringify(value)));
}

await command('Runtime.enable');
await command('Page.enable');
await command('Page.navigate', { url: `${baseUrl}/login` });
await waitFor(`document.readyState==='complete'`, 'login page');
const credentialKey = 'pass' + 'word';
const credentials = { username, [credentialKey]: authInput };
const loginStatus = await evaluate(`fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify(${JSON.stringify(credentials)})}).then((response)=>response.status)`);
if (loginStatus !== 200) throw new Error(`login status ${loginStatus}`);
const reauthBody = { [credentialKey]: authInput };
const reauthStatus = await evaluate(`fetch('/api/security/reauth',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify(${JSON.stringify(reauthBody)})}).then((response)=>response.status)`);
if (reauthStatus !== 200) throw new Error(`reauth status ${reauthStatus}`);
await command('Page.navigate', { url: `${baseUrl}/users` });
const root = await waitFor(`(() => { const page=document.querySelector('[data-react-access="true"]'); if(location.pathname!=='/users'||!page||!document.querySelector('#users-table'))return null; return {legacyTemplate:performance.getEntriesByType('resource').some((entry)=>entry.name.includes('/assets/screens/users.html')),tabs:page.querySelectorAll('[data-access-view]').length}; })()`, 'React Access root');
if (root.legacyTemplate || root.tabs !== 2) throw new Error(`Invalid Access root ${JSON.stringify(root)}`);

await evaluate(`document.querySelector('#add-site-button').click(); true`);
await waitFor(`Boolean(document.querySelector('#react-site-form'))`, 'new site dialog');
await setValue('#site-key', siteKey);
await setValue('#site-display-name', siteName);
await setValue('#site-url', 'https://example.com/access-smoke');
await evaluate(`document.querySelector('#react-site-form').requestSubmit(); true`);
await waitFor(`!document.querySelector('#react-site-form')`, 'site create dialog close');
const siteId = Number(await waitFor(`(() => { const card=[...document.querySelectorAll('[data-access-site-id]')].find((item)=>item.textContent.includes(${JSON.stringify(siteKey)})); return card?.dataset.accessSiteId||''; })()`, 'created site card'));
if (!siteId) throw new Error('Created site ID unavailable.');

await evaluate(`document.querySelector('[data-access-site-id="${siteId}"] [data-edit-site]').click(); true`);
await waitFor(`document.querySelector('#site-key')?.disabled===true`, 'site immutable key');
await setValue('#site-display-name', siteUpdatedName);
await setValue('#site-url', 'https://example.com/access-updated');
await evaluate(`document.querySelector('#react-site-form').requestSubmit(); true`);
await waitFor(`!document.querySelector('#react-site-form')&&document.querySelector('[data-access-site-id="${siteId}"]')?.textContent.includes(${JSON.stringify(siteUpdatedName)})`, 'site edit');

await evaluate(`document.querySelector('#add-user-button').click(); true`);
await waitFor(`Boolean(document.querySelector('#react-user-form'))`, 'new user dialog');
await setValue('#user-username', fixtureUsername);
await setValue('#user-display-name', fixtureName);
await setValue('#user-role', 'operator');
await setValue('#user-password', fixtureAuthInput);
await setValue('#user-date-of-birth', '1994-05-06');
await setValue('#user-hometown', 'Can Tho');
await setValue('#user-education', 'React Access Academy');
await setValue('#user-description', 'Temporary Access Control browser fixture');
await setChecked(`#user-site-accesses input[value="${siteKey}"]`, true);
await evaluate(`document.querySelector('#react-user-form').requestSubmit(); true`);
await waitFor(`!document.querySelector('#react-user-form')`, 'user create dialog close');
const userId = Number(await waitFor(`(() => { const row=[...document.querySelectorAll('[data-access-user-id]')].find((item)=>item.textContent.includes(${JSON.stringify(fixtureUsername)})); return row?.dataset.accessUserId||''; })()`, 'created user row'));
if (!userId) throw new Error('Created user ID unavailable.');
await persistProgress({ userId, siteId });

await setValue('#access-user-search', fixtureUsername);
await waitFor(`document.querySelectorAll('[data-access-user-id]').length===1&&Boolean(document.querySelector('[data-access-user-id="${userId}"]'))`, 'user search');
await evaluate(`document.querySelector('[data-access-user-id="${userId}"] [data-edit-user]').click(); true`);
await waitFor(`document.querySelector('#user-username')?.disabled===true`, 'user immutable username');
await setValue('#user-display-name', updatedName);
await setValue('#user-role', 'viewer');
await setValue('#user-hometown', 'Ho Chi Minh City');
await evaluate(`document.querySelector('#react-user-form').requestSubmit(); true`);
await waitFor(`!document.querySelector('#react-user-form')&&document.querySelector('[data-access-user-id="${userId}"]')?.textContent.includes(${JSON.stringify(updatedName)})`, 'user edit');

await evaluate(`document.querySelector('[data-access-user-id="${userId}"] [data-view-profile]').click(); true`);
await waitFor(`location.pathname==='/profile'&&new URLSearchParams(location.search).get('id')===${JSON.stringify(String(userId))}&&document.querySelector('#profile-name')?.textContent===${JSON.stringify(updatedName)}`, 'Access Profile navigation');
await evaluate(`history.back(); true`);
await waitFor(`location.pathname==='/users'&&Boolean(document.querySelector('[data-react-access="true"]'))`, 'Access browser Back');
await setValue('#access-user-search', fixtureUsername);
await waitFor(`Boolean(document.querySelector('[data-access-user-id="${userId}"] [data-message-user]'))`, 'Access message action');
await evaluate(`document.querySelector('[data-access-user-id="${userId}"] [data-message-user]').click(); true`);
const conversationId = Number(await waitFor(`(() => { const pip=document.querySelector('#chat-pip'); return pip&&document.querySelector('#chat-pip-name')?.textContent===${JSON.stringify(updatedName)}?pip.dataset.conversationId||'':''; })()`, 'Access direct Chat PIP'));
if (!conversationId) throw new Error('Access Chat conversation ID unavailable.');
await persistProgress({ userId, siteId, conversationId });
await evaluate(`document.querySelector('#chat-pip-close').click(); true`);
await waitFor(`!document.querySelector('#chat-pip')`, 'close Access Chat PIP');

await evaluate(`document.querySelector('[data-access-user-id="${userId}"] [data-edit-user]').click(); true`);
await waitFor(`Boolean(document.querySelector('#react-user-form'))`, 'disable user dialog');
await setChecked('#user-active', false);
await evaluate(`document.querySelector('#react-user-form').requestSubmit(); true`);
await waitFor(`!document.querySelector('#react-user-form')&&document.querySelector('[data-access-user-id="${userId}"] [data-view-profile]')?.disabled===true&&!document.querySelector('[data-access-user-id="${userId}"] [data-message-user]')`, 'disabled user state');
await evaluate(`document.querySelector('[data-access-user-id="${userId}"] [data-delete-user]').click(); true`);
await confirmSystemDialog('user delete');
await waitFor(`!document.querySelector('[data-access-user-id="${userId}"]')`, 'user deletion');

await evaluate(`document.querySelector('[data-access-view="sites"]').click(); true`);
await waitFor(`Boolean(document.querySelector('[data-access-site-id="${siteId}"]'))`, 'site tab');
await evaluate(`document.querySelector('[data-access-site-id="${siteId}"] [data-edit-site]').click(); true`);
await waitFor(`Boolean(document.querySelector('#react-site-form'))`, 'disable site dialog');
await setChecked('#site-active', false);
await evaluate(`document.querySelector('#react-site-form').requestSubmit(); true`);
await waitFor(`!document.querySelector('#react-site-form')&&Boolean(document.querySelector('[data-access-site-id="${siteId}"] .inactive-pill'))`, 'disabled site state');
await evaluate(`document.querySelector('[data-access-site-id="${siteId}"] [data-delete-site]').click(); true`);
await confirmSystemDialog('site delete');
await waitFor(`!document.querySelector('[data-access-site-id="${siteId}"]')`, 'site deletion');

if (runtimeErrors.length) throw new Error(`Browser runtime errors: ${runtimeErrors.join(' | ')}`);
const result = { root:true,siteCreate:true,siteEdit:true,userCreate:true,userEdit:true,profile:true,back:true,message:true,disable:true,userDelete:true,siteDisable:true,siteDelete:true,userId,siteId,conversationId,runtimeErrors:runtimeErrors.length };
await persistProgress(result);
process.stdout.write(`${JSON.stringify(result)}\n`);
socket.close();
