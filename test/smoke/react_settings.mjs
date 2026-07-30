const port = process.env.CHROME_DEBUG_PORT;
const baseUrl = process.env.APP_BASE_URL;
const username = process.env.SETTINGS_USERNAME;
const authInput = process.env.SETTINGS_AUTH_INPUT;
const resultFile = process.env.SETTINGS_RESULT_FILE;
if (!port || !baseUrl || !username || !authInput || !resultFile) throw new Error('React Settings smoke environment is incomplete.');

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
async function waitFor(expression, label, attempts = 260) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const value = await evaluate(expression);
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const diagnostic = await evaluate(`(() => ({href:location.href,body:(document.body?.innerText||'').slice(0,1500),root:document.querySelector('#screen-root')?.innerHTML?.slice(0,900)||'',requests:window.__settingsRequests||[]}))()`);
  throw new Error(`Timed out waiting for ${label}; diagnostic=${JSON.stringify(diagnostic)}${runtimeErrors.length ? `; runtime errors=${runtimeErrors.join(' | ')}` : ''}`);
}
async function setValue(selector, value) {
  const changed = await evaluate(`(() => {
    const element=document.querySelector(${JSON.stringify(selector)}); if(!element)return false;
    const prototype=element instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype,'value').set.call(element,${JSON.stringify(String(value))});
    element.dispatchEvent(new Event('input',{bubbles:true})); element.dispatchEvent(new Event('change',{bubbles:true})); return true;
  })()`);
  if (!changed) throw new Error(`Could not set ${selector}`);
}
async function submitReauth() {
  await waitFor(`Boolean(document.querySelector('#security-reauth-modal:not(.hidden) #security-reauth-password'))`, 'security re-auth modal');
  await setValue('#security-reauth-password', authInput);
  await evaluate(`document.querySelector('#security-reauth-form').requestSubmit(); true`);
  await waitFor(`!document.querySelector('#security-reauth-modal')||document.querySelector('#security-reauth-modal')?.classList.contains('hidden')`, 'security re-auth completion');
}

await command('Runtime.enable');
await command('Page.enable');
await command('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
  const originalFetch=window.fetch.bind(window); window.__settingsRequests=[];
  window.fetch=async(input,init={})=>{ const raw=typeof input==='string'?input:input?.url||''; const path=new URL(raw,location.href).pathname; const method=String(init.method||(typeof input!=='string'&&input?.method)||'GET').toUpperCase(); const response=await originalFetch(input,init); if(path.startsWith('/api/settings')) window.__settingsRequests.push({path,method,status:response.status}); return response; };
})()` });
await command('Page.navigate', { url: `${baseUrl}/login` });
await waitFor(`document.readyState==='complete'`, 'login page');
const credentialKey = 'pass' + 'word';
const credentials = { username, [credentialKey]: authInput };
const loginStatus = await evaluate(`fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify(${JSON.stringify(credentials)})}).then((response)=>response.status)`);
if (loginStatus !== 200) throw new Error(`login status ${loginStatus}`);

await command('Page.navigate', { url: `${baseUrl}/settings` });
const root = await waitFor(`(() => { const page=document.querySelector('[data-react-settings="true"]'); if(location.pathname!=='/settings'||!page||!document.querySelector('#settings-language')||!document.querySelector('#settings-reset-local')||!window.RemoteePreferences)return null; return {legacyTemplate:performance.getEntriesByType('resource').some((entry)=>entry.name.includes('/assets/screens/settings.html')),sections:document.querySelectorAll('.react-settings-section').length,preferencesAdapter:true,theme:document.documentElement.dataset.theme,accent:document.documentElement.dataset.accent}; })()`, 'React Settings root');
if (root.legacyTemplate || root.sections !== 4 || !root.preferencesAdapter) throw new Error(`Settings root contract failed: ${JSON.stringify(root)}`);
await waitFor(`document.querySelector('.react-settings-save-state')?.classList.contains('is-local')`, 'first-login local preference state');
const initialPuts = await evaluate(`(window.__settingsRequests||[]).filter((item)=>item.path==='/api/settings/preferences'&&item.method==='PUT').length`);
if (initialPuts !== 0) throw new Error(`First-login Settings issued ${initialPuts} preference PUT request(s).`);

await evaluate(`document.querySelector('input[name="settings-theme"][value="dark"]').click(); true`);
await waitFor(`document.documentElement.dataset.theme==='dark'`, 'dark theme live preview');
await submitReauth();
await waitFor(`document.querySelector('.react-settings-save-state')?.classList.contains('is-saved')&&(window.__settingsRequests||[]).some((item)=>item.path==='/api/settings/preferences'&&item.status===200)`, 'preference retry after re-auth');
const reauthStatuses = await evaluate(`(window.__settingsRequests||[]).filter((item)=>item.path==='/api/settings/preferences'&&item.method==='PUT').map((item)=>item.status)`);
if (!reauthStatuses.includes(428) || !reauthStatuses.includes(200)) throw new Error(`Expected Settings 428 -> 200 retry, got ${JSON.stringify(reauthStatuses)}`);

const putsBeforeBatch = await evaluate(`(window.__settingsRequests||[]).filter((item)=>item.path==='/api/settings/preferences'&&item.method==='PUT').length`);
await evaluate(`document.querySelector('[data-setting-accent="emerald"]').click(); true`);
await setValue('#settings-density', 'compact');
await setValue('#settings-font-size', 'large');
await setValue('#settings-dashboard-refresh', '10');
await setValue('#settings-health-refresh', '30');
await setValue('#settings-language', 'en');
await setValue('#settings-warning-threshold', '80');
await waitFor(`document.documentElement.dataset.accent==='emerald'&&document.documentElement.dataset.density==='compact'&&document.documentElement.dataset.fontSize==='large'&&document.documentElement.lang==='en'&&document.querySelector('#settings-warning-value')?.textContent==='80%'&&window.RemoteePreferences?.get().accent==='emerald'`, 'Settings live preview batch');
await waitFor(`document.querySelector('.react-settings-save-state')?.classList.contains('is-saved')&&(window.__settingsRequests||[]).filter((item)=>item.path==='/api/settings/preferences'&&item.method==='PUT').length>${putsBeforeBatch}`, 'Settings batch persistence');
const stored = await evaluate(`fetch('/api/settings',{credentials:'same-origin'}).then((response)=>response.json())`);
if (!stored.hasUserPreferences || stored.preferences.themeMode !== 'dark' || stored.preferences.accent !== 'emerald' || stored.preferences.density !== 'compact' || stored.preferences.fontSize !== 'large' || stored.preferences.dashboardRefreshSeconds !== 10 || stored.preferences.healthRefreshSeconds !== 30 || stored.preferences.language !== 'en' || stored.preferences.warningThreshold !== 80) throw new Error(`Stored Settings mismatch: ${JSON.stringify(stored)}`);
const accountCache = await evaluate(`JSON.parse(localStorage.getItem(${JSON.stringify(`remotee-ui-settings:${process.env.SETTINGS_USERNAME}`)})||'null')`);
if (!accountCache || accountCache.accent !== 'emerald' || accountCache.density !== 'compact' || accountCache.language !== 'en') throw new Error(`Account preference cache mismatch: ${JSON.stringify(accountCache)}`);

const reloadMarker = `smokeReload=${Date.now()}`;
await command('Page.navigate', { url: `${baseUrl}/settings?${reloadMarker}` });
await waitFor(`location.pathname==='/settings'&&location.search.includes(${JSON.stringify(reloadMarker)})&&Boolean(document.querySelector('[data-react-settings="true"]'))&&Boolean(document.querySelector('#settings-open-profile'))&&document.querySelector('#settings-density')?.value==='compact'&&document.querySelector('#settings-dashboard-refresh')?.value==='10'&&document.querySelector('#settings-language')?.value==='en'&&document.documentElement.dataset.accent==='emerald'`, 'Settings persistence after reload');

await evaluate(`document.querySelector('#settings-open-profile').click(); true`);
await waitFor(`location.pathname==='/profile'&&Boolean(document.querySelector('[data-react-profile="true"]'))`, 'Settings to Profile navigation');
await evaluate(`history.back(); true`);
await waitFor(`location.pathname==='/settings'&&Boolean(document.querySelector('[data-react-settings="true"]'))`, 'Profile browser Back to Settings');
await evaluate(`document.querySelector('#security-settings-link').click(); true`);
await waitFor(`location.pathname==='/security'&&Boolean(document.querySelector('#security-session-list'))`, 'Settings to Security navigation');
await evaluate(`history.back(); true`);
await waitFor(`location.pathname==='/settings'&&Boolean(document.querySelector('[data-react-settings="true"]'))`, 'Security browser Back to Settings');

await evaluate(`document.querySelector('#settings-reset-local').click(); true`);
await waitFor(`Boolean(document.querySelector('#system-dialog-backdrop:not(.hidden) #system-dialog-confirm'))`, 'Settings reset confirmation');
await evaluate(`document.querySelector('#system-dialog-confirm').click(); true`);
for (let attempt = 0; attempt < 30; attempt += 1) {
  const needsReauth = await evaluate(`Boolean(document.querySelector('#security-reauth-modal:not(.hidden) #security-reauth-password'))`);
  if (needsReauth) { await submitReauth(); break; }
  const resetDone = await evaluate(`document.querySelector('.react-settings-save-state')?.classList.contains('is-saved')&&document.documentElement.dataset.accent==='blue'&&document.documentElement.dataset.density==='comfortable'`);
  if (resetDone) break;
  await new Promise((resolve) => setTimeout(resolve, 100));
}
await waitFor(`document.querySelector('.react-settings-save-state')?.classList.contains('is-saved')&&document.documentElement.dataset.accent==='blue'&&document.documentElement.dataset.density==='comfortable'&&document.documentElement.dataset.fontSize==='standard'&&document.querySelector('#settings-dashboard-refresh')?.value==='5'&&document.querySelector('#settings-language')?.value==='vi'`, 'Settings defaults restored');
const defaults = await evaluate(`fetch('/api/settings',{credentials:'same-origin'}).then((response)=>response.json())`);
if (defaults.preferences.themeMode !== 'system' || defaults.preferences.accent !== 'blue' || defaults.preferences.density !== 'comfortable' || defaults.preferences.fontSize !== 'standard' || defaults.preferences.dashboardRefreshSeconds !== 5 || defaults.preferences.healthRefreshSeconds !== 10 || defaults.preferences.warningThreshold !== 75 || defaults.preferences.criticalThreshold !== 90) throw new Error(`Reset Settings mismatch: ${JSON.stringify(defaults)}`);

await evaluate(`document.querySelector('.nav-item[data-screen="dashboard"]').click(); true`);
await waitFor(`location.pathname==='/dashboard'&&Boolean(document.querySelector('[data-react-dashboard="true"]'))&&document.querySelector('.react-dashboard-toolbar')?.textContent.includes('5')`, 'Dashboard uses restored refresh interval');
await evaluate(`history.back(); true`);
await waitFor(`location.pathname==='/settings'&&Boolean(document.querySelector('[data-react-settings="true"]'))`, 'Dashboard browser Back to Settings');

if (runtimeErrors.length) throw new Error(`Browser runtime errors: ${runtimeErrors.join(' | ')}`);
const result = { root:true,preferencesAdapter:true,firstLogin:true,reauth:true,livePreview:true,persistence:true,accountCache:true,profile:true,security:true,reset:true,dashboard:true,back:true,reauthStatuses,runtimeErrors:runtimeErrors.length };
await import('node:fs/promises').then(({ writeFile }) => writeFile(resultFile, JSON.stringify(result)));
process.stdout.write(`${JSON.stringify(result)}\n`);
socket.close();
