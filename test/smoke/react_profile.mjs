const port = process.env.CHROME_DEBUG_PORT;
const baseUrl = process.env.APP_BASE_URL;
const username = process.env.PROFILE_USERNAME;
const authInput = process.env.PROFILE_AUTH_INPUT;
const newAuthInput = process.env.PROFILE_NEW_AUTH_INPUT;
const userId = Number(process.env.PROFILE_USER_ID);
const initialName = process.env.PROFILE_INITIAL_NAME;
const updatedName = process.env.PROFILE_UPDATED_NAME;
const adminId = Number(process.env.PROFILE_ADMIN_ID);
const adminName = process.env.PROFILE_ADMIN_NAME;
const resultFile = process.env.PROFILE_RESULT_FILE;
if (!port || !baseUrl || !username || !authInput || !newAuthInput || !userId || !initialName || !updatedName || !adminId || !adminName || !resultFile) {
  throw new Error('React Profile smoke environment is incomplete.');
}

const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json());
const target = targets.find((item) => item.type === 'page');
if (!target) throw new Error('Chrome page target unavailable.');
const socket = new WebSocket(target.webSocketDebuggerUrl);
const pending = new Map();
const runtimeErrors = [];
const failedResponses = [];
let sequence = 0;
socket.onmessage = (event) => {
  const message = JSON.parse(String(event.data));
  if (message.id && pending.has(message.id)) {
    const request = pending.get(message.id);
    pending.delete(message.id);
    message.error ? request.reject(new Error(message.error.message)) : request.resolve(message.result);
  } else if (message.method === 'Runtime.exceptionThrown') {
    runtimeErrors.push(message.params?.exceptionDetails?.exception?.description || message.params?.exceptionDetails?.text || 'Runtime exception');
  } else if (message.method === 'Network.responseReceived' && message.params?.response?.status >= 400) {
    failedResponses.push({ status: message.params.response.status, url: message.params.response.url });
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
  const diagnostic = await evaluate(`(() => ({
    href:location.href,
    ready:document.readyState,
    profile:Boolean(document.querySelector('[data-react-profile="true"]')),
    profileId:document.querySelector('[data-react-profile="true"]')?.dataset.profileId||'',
    screenRoot:document.querySelector('#screen-root')?.innerHTML?.slice(0,500)||'',
    body:(document.body?.innerText||'').slice(0,800)
  }))()`);
  throw new Error(`Timed out waiting for ${label}; diagnostic=${JSON.stringify(diagnostic)}; failedResponses=${JSON.stringify(failedResponses.slice(-12))}${runtimeErrors.length ? `; runtime errors: ${runtimeErrors.join(' | ')}` : ''}`);
}
async function setValue(selector, value) {
  const changed = await evaluate(`(() => {
    const element=document.querySelector(${JSON.stringify(selector)});
    if(!element)return false;
    const prototype=element instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype,'value').set.call(element,${JSON.stringify(value)});
    element.dispatchEvent(new Event('input',{bubbles:true}));
    element.dispatchEvent(new Event('change',{bubbles:true}));
    return true;
  })()`);
  if (!changed) throw new Error(`Could not set ${selector}`);
}
async function attachPng(selector, name) {
  const attached = await evaluate(`(() => {
    const input=document.querySelector(${JSON.stringify(selector)});
    if(!input)return false;
    const binary=atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZzYQAAAAASUVORK5CYII=');
    const bytes=Uint8Array.from(binary,(character)=>character.charCodeAt(0));
    const transfer=new DataTransfer();
    transfer.items.add(new File([bytes],${JSON.stringify(name)},{type:'image/png'}));
    Object.defineProperty(input,'files',{configurable:true,value:transfer.files});
    input.dispatchEvent(new Event('change',{bubbles:true}));
    return true;
  })()`);
  if (!attached) throw new Error(`Could not attach ${selector}`);
}
async function assertProfileMounted(label) {
  const state = await evaluate(`(() => ({
    page:Boolean(document.querySelector('[data-react-profile="true"]')),
    profileId:document.querySelector('[data-react-profile="true"]')?.dataset.profileId||'',
    passwordForm:Boolean(document.querySelector('#profile-password-form')),
    screenRoot:document.querySelector('#screen-root')?.innerHTML?.slice(0,300)||'',
    href:location.href
  }))()`);
  if (!state.page || !state.passwordForm) throw new Error(`Profile root lost after ${label}: ${JSON.stringify(state)}`);
}
async function login(loginPassword) {
  const credentialKey = 'pass' + 'word';
  const credentials = { username, [credentialKey]: loginPassword };
  return evaluate(`fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify(${JSON.stringify(credentials)})}).then((response)=>response.status)`);
}

await command('Runtime.enable');
await command('Network.enable');
await command('Page.enable');
await command('Page.navigate', { url: `${baseUrl}/login` });
await waitFor(`document.readyState==='complete'`, 'login page');
if (await login(authInput) !== 200) throw new Error('Initial Profile fixture login failed.');
await command('Page.navigate', { url: `${baseUrl}/profile` });
const rootState = await waitFor(`(() => {
  const page=document.querySelector('[data-react-profile="true"]');
  const name=document.querySelector('#profile-name')?.textContent||'';
  const editor=Boolean(document.querySelector('#profile-form'));
  const password=Boolean(document.querySelector('#profile-password-form'));
  if(location.pathname!=='/profile'||!page||page.dataset.profileId!==${JSON.stringify(String(userId))}||!name||!editor||!password)return null;
  return {
    name,
    editor,
    password,
    legacyTemplate:performance.getEntriesByType('resource').some((entry)=>entry.name.includes('/assets/screens/profile.html'))
  };
})()`, 'React own Profile root');
if (rootState.name !== initialName || !rootState.editor || !rootState.password || rootState.legacyTemplate) {
  throw new Error(`Invalid Profile root: ${JSON.stringify(rootState)}`);
}

await setValue('#profile-display-name-input', updatedName);
await setValue('#profile-hometown-input', 'Ho Chi Minh City');
await setValue('#profile-education-input', 'React Query Academy');
await setValue('#profile-description-input', 'Updated by React Profile browser smoke');
await evaluate(`document.querySelector('#profile-form').requestSubmit(); true`);
await waitFor(`document.querySelector('#profile-name')?.textContent===${JSON.stringify(updatedName)}&&document.querySelector('#sidebar-name')?.textContent===${JSON.stringify(updatedName)}`, 'Profile and shell identity cache sync');
await assertProfileMounted('profile edit');

await attachPng('#profile-avatar-input', 'avatar.png');
await waitFor(`(() => {
  const profile=document.querySelector('.react-profile-avatar img')?.getAttribute('src')||'';
  const sidebar=document.querySelector('#sidebar-avatar img')?.getAttribute('src')||'';
  return profile.includes('/api/profiles/${userId}/media/avatar')&&sidebar.includes('/api/profiles/${userId}/media/avatar');
})()`, 'avatar upload and shell sync');
await assertProfileMounted('avatar upload');
await attachPng('#profile-cover-input', 'cover.png');
await waitFor(`document.querySelector('#profile-cover-image')?.getAttribute('src')?.includes('/api/profiles/${userId}/media/cover')`, 'cover upload');
await assertProfileMounted('cover upload');

await evaluate(`document.querySelector('[data-profile-media-remove="cover"]').click(); true`);
await waitFor(`!document.querySelector('#system-dialog-backdrop')?.classList.contains('hidden')`, 'cover remove confirmation');
await evaluate(`document.querySelector('#system-dialog-confirm').click(); true`);
await waitFor(`!document.querySelector('#profile-cover-image')`, 'cover removal');
await assertProfileMounted('cover removal');
await evaluate(`document.querySelector('[data-profile-media-remove="avatar"]').click(); true`);
await waitFor(`!document.querySelector('#system-dialog-backdrop')?.classList.contains('hidden')`, 'avatar remove confirmation');
await evaluate(`document.querySelector('#system-dialog-confirm').click(); true`);
await waitFor(`!document.querySelector('.react-profile-avatar img')&&!document.querySelector('#sidebar-avatar img')`, 'avatar removal and shell sync');
await assertProfileMounted('avatar removal');

const profileAfterMedia = await evaluate(`(() => ({
  page:Boolean(document.querySelector('[data-react-profile="true"]')),
  profileId:document.querySelector('[data-react-profile="true"]')?.dataset.profileId||'',
  passwordForm:Boolean(document.querySelector('#profile-password-form')),
  screenRoot:document.querySelector('#screen-root')?.innerHTML?.slice(0,300)||''
}))()`);
if (!profileAfterMedia.passwordForm) throw new Error(`Profile root lost after media sync: ${JSON.stringify(profileAfterMedia)}`);
await setValue('#profile-current-password', authInput);
await setValue('#profile-new-password', newAuthInput);
await setValue('#profile-confirm-password', newAuthInput);
await evaluate(`document.querySelector('#profile-password-form').requestSubmit(); true`);
await waitFor(`document.querySelector('#profile-current-password')?.value===''&&document.querySelector('#profile-new-password')?.value===''&&document.querySelector('#profile-confirm-password')?.value===''`, 'successful password reset fields');
const sessionAfterChange = await evaluate(`fetch('/api/auth/me',{credentials:'same-origin'}).then((response)=>response.status)`);
if (sessionAfterChange !== 200) throw new Error(`Session was not retained after password change: ${sessionAfterChange}`);
await evaluate(`fetch('/api/auth/logout',{method:'POST',credentials:'same-origin'}).then((response)=>response.status)`);
if (await login(authInput) !== 401) throw new Error('Old password still works after rotation.');
if (await login(newAuthInput) !== 200) throw new Error('New password login failed after rotation.');
await command('Page.navigate', { url: `${baseUrl}/profile` });
await waitFor(`document.querySelector('[data-react-profile="true"]')?.dataset.profileId===${JSON.stringify(String(userId))}&&document.querySelector('#profile-name')?.textContent===${JSON.stringify(updatedName)}`, 'Profile after rotated login');

await evaluate(`window.RemoteeCommandBridge.openProfile(${adminId}); true`);
await waitFor(`location.pathname==='/profile'&&new URLSearchParams(location.search).get('id')===${JSON.stringify(String(adminId))}&&document.querySelector('#profile-name')?.textContent===${JSON.stringify(adminName)}`, 'admin Profile navigation');
await waitFor(`Boolean(document.querySelector('[data-profile-friend-action="send"]'))`, 'Profile send friendship action');
await evaluate(`document.querySelector('[data-profile-friend-action="send"]').click(); true`);
await waitFor(`Boolean(document.querySelector('[data-profile-friend-action="cancel"]'))`, 'Profile pending friendship state');
await evaluate(`document.querySelector('[data-profile-friend-action="cancel"]').click(); true`);
await waitFor(`!document.querySelector('#system-dialog-backdrop')?.classList.contains('hidden')`, 'Profile friendship cancellation confirmation');
await evaluate(`document.querySelector('#system-dialog-confirm').click(); true`);
await waitFor(`Boolean(document.querySelector('[data-profile-friend-action="send"]'))`, 'Profile friendship reset');

await evaluate(`document.querySelector('#profile-message-button').click(); true`);
await waitFor(`Boolean(document.querySelector('#chat-pip'))&&document.querySelector('#chat-pip-name')?.textContent===${JSON.stringify(adminName)}`, 'Profile direct Chat PIP');
await evaluate(`document.querySelector('#chat-pip-close').click(); true`);
await waitFor(`!document.querySelector('#chat-pip')`, 'close Profile Chat PIP');
await evaluate(`history.back(); true`);
await waitFor(`location.pathname==='/profile'&&!location.search&&document.querySelector('#profile-name')?.textContent===${JSON.stringify(updatedName)}`, 'Profile browser Back to self');

if (runtimeErrors.length) throw new Error(`Browser runtime errors: ${runtimeErrors.join(' | ')}`);
const result = {
  root:true,
  edit:true,
  avatar:true,
  cover:true,
  mediaCleanup:true,
  password:true,
  sessionRotation:true,
  friendship:true,
  back:true,
  message:true,
  runtimeErrors:runtimeErrors.length,
};
await import('node:fs/promises').then(({ writeFile }) => writeFile(resultFile, JSON.stringify(result)));
process.stdout.write(`${JSON.stringify(result)}\n`);
socket.close();
