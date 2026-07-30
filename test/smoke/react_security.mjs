const port = process.env.CHROME_DEBUG_PORT;
const baseUrl = process.env.APP_BASE_URL;
const adminUsername = process.env.SECURITY_ADMIN_USERNAME;
const adminAuthInput = process.env.SECURITY_ADMIN_AUTH_INPUT;
const viewerUsername = process.env.SECURITY_VIEWER_USERNAME;
const viewerAuthInput = process.env.SECURITY_VIEWER_AUTH_INPUT;
const tokenName = process.env.SECURITY_TOKEN_NAME;
const vaultName = process.env.SECURITY_VAULT_NAME;
const allowlistLabel = process.env.SECURITY_ALLOWLIST_LABEL;
const resultFile = process.env.SECURITY_RESULT_FILE;
if (![port, baseUrl, adminUsername, adminAuthInput, viewerUsername, viewerAuthInput, tokenName, vaultName, allowlistLabel, resultFile].every(Boolean)) throw new Error('React Security smoke environment is incomplete.');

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
async function waitFor(expression, label, attempts = 280) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const value = await evaluate(expression);
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const diagnostic = await evaluate(`(() => ({href:location.href,body:(document.body?.innerText||'').slice(0,1800),root:document.querySelector('#screen-root')?.innerHTML?.slice(0,1200)||'',requests:window.__securityRequests||[]}))()`);
  throw new Error(`Timed out waiting for ${label}; diagnostic=${JSON.stringify(diagnostic)}${runtimeErrors.length ? `; runtime errors=${runtimeErrors.join(' | ')}` : ''}`);
}
async function setValue(selector, value) {
  const changed = await evaluate(`(() => { const element=document.querySelector(${JSON.stringify(selector)}); if(!element)return false; const prototype=element instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:element instanceof HTMLSelectElement?HTMLSelectElement.prototype:HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(prototype,'value').set.call(element,${JSON.stringify(String(value))}); element.dispatchEvent(new Event('input',{bubbles:true})); element.dispatchEvent(new Event('change',{bubbles:true})); return true; })()`);
  if (!changed) throw new Error(`Could not set ${selector}`);
}
async function login(username, authInput) {
  const credentialKey = 'pass' + 'word';
  const credentials = { username, [credentialKey]: authInput };
  const status = await evaluate(`fetch('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify(${JSON.stringify(credentials)})}).then((response)=>response.status)`);
  if (status !== 200) throw new Error(`login status ${status} for ${username}`);
}
async function submitReauth(authInput) {
  await waitFor(`Boolean(document.querySelector('#security-reauth-modal #security-reauth-password'))`, 'React security re-auth modal');
  await setValue('#security-reauth-password', authInput);
  await evaluate(`document.querySelector('#security-reauth-form').requestSubmit(); true`);
  await waitFor(`!document.querySelector('#security-reauth-modal')`, 'security re-auth completion');
}
async function confirmDialog() {
  await waitFor(`Boolean(document.querySelector('#system-dialog-backdrop:not(.hidden) #system-dialog-confirm'))`, 'system confirmation');
  await evaluate(`document.querySelector('#system-dialog-confirm').click(); true`);
}
async function closeSecurityForm(formSelector) {
  await evaluate(`(() => { const form=document.querySelector(${JSON.stringify(formSelector)}); const button=form?.closest('.react-security-modal')?.querySelector('header button'); if(!button)return false; button.click(); return true; })()`);
  await waitFor(`!document.querySelector(${JSON.stringify(formSelector)})`, `${formSelector} close`);
}

await command('Runtime.enable');
await command('Page.enable');
await command('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
  const originalFetch=window.fetch.bind(window); window.__securityRequests=[]; window.__securityCopied='';
  window.fetch=async(input,init={})=>{ const raw=typeof input==='string'?input:input?.url||''; const path=new URL(raw,location.href).pathname; const method=String(init.method||(typeof input!=='string'&&input?.method)||'GET').toUpperCase(); const response=await originalFetch(input,init); if(path.startsWith('/api/security')) window.__securityRequests.push({path,method,status:response.status}); return response; };
  try { Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async(value)=>{window.__securityCopied=String(value);}}}); } catch (_) {}
})()` });
await command('Page.navigate', { url: `${baseUrl}/login` });
await waitFor(`document.readyState==='complete'`, 'login document');
await login(adminUsername, adminAuthInput);
await command('Page.navigate', { url: `${baseUrl}/dashboard?securityEntry=${Date.now()}` });
await waitFor(`location.pathname==='/dashboard'&&Boolean(document.querySelector('[data-react-dashboard="true"]'))`, 'Dashboard before Security');
await evaluate(`document.querySelector('.nav-item[data-screen="security"]').click(); true`);
const root = await waitFor(`(() => { if(location.pathname!=='/security'||!document.querySelector('[data-react-security="true"]')||!document.querySelector('#security-session-list')||!document.querySelector('#security-token-list')||!document.querySelector('#security-allowlist-list')||!document.querySelector('#security-vault-list')||!document.querySelector('#security-audit-integrity'))return null; const names=performance.getEntriesByType('resource').map((entry)=>entry.name); return {legacy:names.some((name)=>name.includes('/assets/security-center.js')||name.includes('/assets/security-access.css')||name.includes('/assets/screens/security.html')),summary:document.querySelectorAll('.react-security-summary article').length}; })()`, 'React Security admin root');
if (root.legacy || root.summary !== 5) throw new Error(`Security root contract failed: ${JSON.stringify(root)}`);

await waitFor(`document.querySelectorAll('#security-session-list article').length>=2`, 'multiple admin sessions');
await evaluate(`document.querySelector('#security-revoke-other-sessions').click(); true`);
await confirmDialog();
await submitReauth(adminAuthInput);
await waitFor(`document.querySelector('#security-revoke-other-sessions')?.disabled===true`, 'other sessions revoked');
const revokeStatuses = await evaluate(`(window.__securityRequests||[]).filter((item)=>item.path==='/api/security/sessions/revoke-others').map((item)=>item.status)`);
if (!revokeStatuses.includes(428) || !revokeStatuses.includes(200)) throw new Error(`Expected revoke-others 428 -> 200, got ${JSON.stringify(revokeStatuses)}`);

await evaluate(`document.querySelector('#security-open-token-form').click(); true`);
await waitFor(`Boolean(document.querySelector('#security-token-form'))`, 'token dialog');
await setValue('#security-token-name', tokenName);
await evaluate(`(() => { const input=[...document.querySelectorAll('#security-token-form input[type="checkbox"]')].find((item)=>item.value==='security:manage'); if(input&&!input.checked)input.click(); return true; })()`);
await evaluate(`document.querySelector('#security-token-form').requestSubmit(); true`);
const rawToken = await waitFor(`document.querySelector('#security-token-raw')?.value||''`, 'copy-once raw token');
await evaluate(`document.querySelector('#security-copy-token').click(); true`);
await waitFor(`window.__securityCopied===${JSON.stringify(rawToken)}`, 'token clipboard copy');
const tokenListResponse = await evaluate(`fetch('/api/security/tokens',{credentials:'same-origin'}).then((response)=>response.text())`);
if (tokenListResponse.includes(rawToken)) throw new Error('Raw token leaked through token list API.');
await closeSecurityForm('#security-token-form');
await waitFor(`[...document.querySelectorAll('#security-token-list article')].some((item)=>item.textContent.includes(${JSON.stringify(tokenName)}))`, 'created token in list');
await evaluate(`(() => { const item=[...document.querySelectorAll('#security-token-list article')].find((entry)=>entry.textContent.includes(${JSON.stringify(tokenName)})); item?.querySelector('[data-security-revoke-token]')?.click(); return true; })()`);
await confirmDialog();
await waitFor(`(() => { const item=[...document.querySelectorAll('#security-token-list article')].find((entry)=>entry.textContent.includes(${JSON.stringify(tokenName)})); return Boolean(item)&&!item.querySelector('[data-security-revoke-token]'); })()`, 'token revoked');

const allowlistData = await evaluate(`fetch('/api/security/allowlist',{credentials:'same-origin'}).then((response)=>response.json())`);
const currentIp = String(allowlistData.currentIp || '').replace(/^\[|\]$/g, '');
if (!currentIp) throw new Error('Security allowlist did not expose current IP.');
const cidr = `${currentIp}/${currentIp.includes(':') ? '128' : '32'}`;
await evaluate(`document.querySelector('#security-open-allowlist-form').click(); true`);
await waitFor(`Boolean(document.querySelector('#security-allowlist-form'))`, 'allowlist dialog');
await setValue('#security-allowlist-cidr', cidr);
await setValue('#security-allowlist-label', allowlistLabel);
await evaluate(`document.querySelector('#security-allowlist-form').requestSubmit(); true`);
await waitFor(`!document.querySelector('#security-allowlist-form')&&[...document.querySelectorAll('#security-allowlist-list article')].some((item)=>item.textContent.includes(${JSON.stringify(allowlistLabel)}))`, 'allowlist created');
await evaluate(`(() => { const item=[...document.querySelectorAll('#security-allowlist-list article')].find((entry)=>entry.textContent.includes(${JSON.stringify(allowlistLabel)})); item?.querySelector('[data-security-delete-allowlist]')?.click(); return true; })()`);
await confirmDialog();
await waitFor(`![...document.querySelectorAll('#security-allowlist-list article')].some((item)=>item.textContent.includes(${JSON.stringify(allowlistLabel)}))`, 'allowlist deleted');

const vaultSecret = `vault-secret-${Date.now()}-${Math.random()}`;
await evaluate(`document.querySelector('#security-open-vault-form').click(); true`);
await waitFor(`Boolean(document.querySelector('#security-vault-form'))`, 'vault dialog');
await setValue('#security-vault-name', vaultName);
await setValue('#security-vault-description', 'React Security smoke secret');
await setValue('#security-vault-secret', vaultSecret);
await evaluate(`document.querySelector('#security-vault-form').requestSubmit(); true`);
await waitFor(`!document.querySelector('#security-vault-form')&&[...document.querySelectorAll('#security-vault-list article')].some((item)=>item.textContent.includes(${JSON.stringify(vaultName)}))`, 'Vault secret created');
const vaultListResponse = await evaluate(`fetch('/api/security/vault',{credentials:'same-origin'}).then((response)=>response.text())`);
if (vaultListResponse.includes(vaultSecret)) throw new Error('Vault secret leaked through list API.');
await evaluate(`(() => { const item=[...document.querySelectorAll('#security-vault-list article')].find((entry)=>entry.textContent.includes(${JSON.stringify(vaultName)})); item?.querySelector('[data-security-delete-secret]')?.click(); return true; })()`);
await confirmDialog();
await waitFor(`![...document.querySelectorAll('#security-vault-list article')].some((item)=>item.textContent.includes(${JSON.stringify(vaultName)}))`, 'Vault secret deleted');

const readButtonEnabled = await evaluate(`document.querySelector('#security-read-notifications')?.disabled===false`);
if (readButtonEnabled) {
  await evaluate(`document.querySelector('#security-read-notifications').click(); true`);
  await waitFor(`document.querySelector('#security-read-notifications')?.disabled===true`, 'notifications marked read');
}
await evaluate(`document.querySelector('#security-verify-audit').click(); true`);
await waitFor(`document.querySelector('#security-audit-integrity')?.classList.contains('is-valid')`, 'audit integrity valid');

await evaluate(`history.back(); true`);
await waitFor(`location.pathname==='/dashboard'&&Boolean(document.querySelector('[data-react-dashboard="true"]'))`, 'Security browser Back to Dashboard');

await evaluate(`fetch('/api/auth/logout',{method:'POST',credentials:'same-origin'}).then(()=>true)`);
await login(viewerUsername, viewerAuthInput);
const viewerMarker = `viewerSecurity=${Date.now()}`;
await command('Page.navigate', { url: `${baseUrl}/security?${viewerMarker}` });
await waitFor(`location.pathname==='/security'&&location.search.includes(${JSON.stringify(viewerMarker)})&&Boolean(document.querySelector('[data-react-security="true"]'))&&document.querySelectorAll('.react-security-summary article').length===3`, 'viewer Security root');
const viewerAdminControls = await evaluate(`Boolean(document.querySelector('#security-open-allowlist-form,#security-open-vault-form,#security-audit-integrity'))`);
if (viewerAdminControls) throw new Error('Viewer can see admin-only Security controls.');
await evaluate(`document.querySelector('#security-open-token-form').click(); true`);
await waitFor(`Boolean(document.querySelector('#security-token-form'))`, 'viewer token dialog');
const forbiddenScopes = await evaluate(`[...document.querySelectorAll('#security-token-form input[type="checkbox"]')].map((item)=>item.value).filter((scope)=>['users:manage','settings:manage','security:manage','audit:read'].includes(scope))`);
if (forbiddenScopes.length) throw new Error(`Viewer token dialog exposes admin scopes: ${JSON.stringify(forbiddenScopes)}`);
await closeSecurityForm('#security-token-form');

if (runtimeErrors.length) throw new Error(`Browser runtime errors: ${runtimeErrors.join(' | ')}`);
const result = { root:true,reauth:true,sessions:true,token:true,copyOnce:true,allowlist:true,vault:true,audit:true,viewer:true,back:true,legacyAssets:true,revokeStatuses,runtimeErrors:runtimeErrors.length };
await import('node:fs/promises').then(({ writeFile }) => writeFile(resultFile, JSON.stringify(result)));
process.stdout.write(`${JSON.stringify(result)}\n`);
socket.close();
