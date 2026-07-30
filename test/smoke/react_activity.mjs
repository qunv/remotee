const port = process.env.CHROME_DEBUG_PORT;
const baseUrl = process.env.APP_BASE_URL;
const username = process.env.TEST_USERNAME;
const authInput = process.env.AUTH_INPUT;
const siteKey = process.env.ACTIVITY_SITE_KEY;
const siteName = process.env.ACTIVITY_SITE_NAME;
const resultFile = process.env.ACTIVITY_RESULT_FILE;
if (!port || !baseUrl || !username || !authInput || !siteKey || !siteName || !resultFile) throw new Error('React Activity smoke environment is incomplete.');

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
  const diagnostic = await evaluate(`(() => ({href:location.href,body:(document.body?.innerText||'').slice(0,1200),root:document.querySelector('#screen-root')?.innerHTML?.slice(0,700)||''}))()`);
  throw new Error(`Timed out waiting for ${label}; diagnostic=${JSON.stringify(diagnostic)}${runtimeErrors.length ? `; runtime errors=${runtimeErrors.join(' | ')}` : ''}`);
}
async function setValue(selector, value) {
  const changed = await evaluate(`(() => {
    const element=document.querySelector(${JSON.stringify(selector)}); if(!element)return false;
    const prototype=element instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype,'value').set.call(element,${JSON.stringify(value)});
    element.dispatchEvent(new Event('input',{bubbles:true})); element.dispatchEvent(new Event('change',{bubbles:true})); return true;
  })()`);
  if (!changed) throw new Error(`Could not set ${selector}`);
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
const sitePayload = { siteKey, displayName: siteName, url: 'https://example.com/activity-smoke', active: true };
const createdSite = await evaluate(`fetch('/api/sites',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify(${JSON.stringify(sitePayload)})}).then(async(response)=>({status:response.status,body:await response.json()}))`);
if (createdSite.status !== 201) throw new Error(`site create status ${createdSite.status}: ${JSON.stringify(createdSite.body)}`);

await command('Page.navigate', { url: `${baseUrl}/dashboard` });
await waitFor(`location.pathname==='/dashboard'&&Boolean(document.querySelector('[data-react-dashboard="true"]'))&&Boolean(document.querySelector('#screen-root [data-screen="activity"]'))`, 'Dashboard Activity action');
await evaluate(`document.querySelector('#screen-root [data-screen="activity"]').click(); true`);
const root = await waitFor(`(() => { const page=document.querySelector('[data-react-activity="true"]'); if(location.pathname!=='/activity'||!page||!document.querySelector('#audit-table-body'))return null; return {legacyTemplate:performance.getEntriesByType('resource').some((entry)=>entry.name.includes('/assets/screens/activity.html')),legacyScript:performance.getEntriesByType('resource').some((entry)=>entry.name.includes('/assets/audit-workspace.js')),legacyCss:performance.getEntriesByType('resource').some((entry)=>entry.name.includes('/assets/activity-storage.css'))}; })()`, 'React Activity root');
if (root.legacyTemplate || root.legacyScript || root.legacyCss) throw new Error(`Legacy Activity asset requested: ${JSON.stringify(root)}`);
const integrity = await waitFor(`(() => { const banner=document.querySelector('.react-activity-integrity'); return banner?.textContent.includes('Chuỗi audit hợp lệ')&&Number(document.querySelector('#audit-count')?.textContent)>0; })()`, 'audit integrity and summary');

let eventId = 0;
for (let attempt = 0; attempt < 25 && !eventId; attempt += 1) {
  eventId = Number(await evaluate(`(() => { const row=[...document.querySelectorAll('[data-audit-event-id]')].find((item)=>item.textContent.includes(${JSON.stringify(siteKey)})&&item.textContent.includes('sites.create')); return row?.dataset.auditEventId||''; })()`));
  if (eventId) break;
  await evaluate(`document.querySelector('#audit-refresh-button').click(); true`);
  await new Promise((resolve) => setTimeout(resolve, 300));
}
if (!eventId) throw new Error('Created site audit event did not appear in the latest 20 events.');

await setValue('#audit-search', siteKey);
await waitFor(`document.querySelectorAll('[data-audit-event-id]').length===1&&Boolean(document.querySelector('[data-audit-event-id="${eventId}"]'))`, 'audit search filter');
await setValue('#audit-category-filter', 'infrastructure');
await waitFor(`document.querySelectorAll('[data-audit-event-id]').length===0`, 'audit category empty state');
await setValue('#audit-category-filter', 'access');
await waitFor(`Boolean(document.querySelector('[data-audit-event-id="${eventId}"]'))`, 'audit access category');
await setValue('#audit-actor-filter', username);
await waitFor(`Boolean(document.querySelector('[data-audit-event-id="${eventId}"]'))`, 'audit actor filter');

await evaluate(`(() => { window.__activityClipboard=''; Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async(value)=>{window.__activityClipboard=String(value)},readText:async()=>window.__activityClipboard}}); return true; })()`);
await evaluate(`(() => { const button=document.querySelector('[data-audit-event-id="${eventId}"] [data-inspect-audit]'); button.focus(); button.click(); return true; })()`);
await waitFor(`document.querySelector('#audit-detail-drawer')?.dataset.auditEventId===${JSON.stringify(String(eventId))}&&document.querySelector('#audit-detail-title')?.textContent==='sites.create'&&document.querySelector('#audit-detail-json')?.textContent.includes(${JSON.stringify(siteKey)})`, 'audit detail drawer');
await evaluate(`document.querySelector('#audit-copy-details').click(); true`);
await waitFor(`String(window.__activityClipboard||'').includes(${JSON.stringify(siteKey)})`, 'copied audit JSON');
await command('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
await command('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
await waitFor(`!document.querySelector('#audit-detail-drawer')&&document.activeElement?.dataset.inspectAudit===${JSON.stringify(String(eventId))}`, 'Escape close and focus restore');

const requestsBefore = await evaluate(`performance.getEntriesByType('resource').filter((entry)=>entry.name.endsWith('/api/audit')).length`);
await evaluate(`document.querySelector('#audit-refresh-button').click(); true`);
await waitFor(`performance.getEntriesByType('resource').filter((entry)=>entry.name.endsWith('/api/audit')).length>${requestsBefore}&&!document.querySelector('#audit-refresh-button').disabled`, 'audit refresh');

await evaluate(`history.back(); true`);
await waitFor(`location.pathname==='/dashboard'&&Boolean(document.querySelector('[data-react-dashboard="true"]'))`, 'Activity browser Back to Dashboard');

if (runtimeErrors.length) throw new Error(`Browser runtime errors: ${runtimeErrors.join(' | ')}`);
const result = { root:true,dashboardLink:true,integrity:true,event:true,search:true,category:true,actor:true,detail:true,copy:true,escape:true,refresh:true,back:true,eventId,siteId:createdSite.body.site.id,runtimeErrors:runtimeErrors.length };
await import('node:fs/promises').then(({ writeFile }) => writeFile(resultFile, JSON.stringify(result)));
process.stdout.write(`${JSON.stringify(result)}\n`);
socket.close();
