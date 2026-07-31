#!/usr/bin/env bash
set -euo pipefail

base_url="${APP_BASE_URL:-http://127.0.0.1:8080}"
username="${SMOKE_USERNAME:-admin}"
bootstrap_credential_name="REMOTEE_BOOTSTRAP_ADMIN_PASSWORD"
auth_input="${SMOKE_PASSWORD:-${!bootstrap_credential_name:-}}"
[[ -n "$auth_input" ]] || {
  echo "Set SMOKE_PASSWORD or REMOTEE_BOOTSTRAP_ADMIN_PASSWORD." >&2
  exit 1
}
debug_port="${CHROME_DEBUG_PORT:-9224}"

if [[ -n "${CHROME_BIN:-}" ]]; then
  chrome="$CHROME_BIN"
elif command -v google-chrome-stable >/dev/null 2>&1; then
  chrome="$(command -v google-chrome-stable)"
elif command -v google-chrome >/dev/null 2>&1; then
  chrome="$(command -v google-chrome)"
elif command -v chromium >/dev/null 2>&1; then
  chrome="$(command -v chromium)"
elif command -v chromium-browser >/dev/null 2>&1; then
  chrome="$(command -v chromium-browser)"
else
  echo "Chrome or Chromium is required for the React shell smoke test." >&2
  exit 1
fi

curl --fail --silent --show-error "$base_url/readyz" >/dev/null

temporary="$(mktemp -d)"
cleanup() {
  if [[ -f "$temporary/chrome.pid" ]]; then
    pid="$(cat "$temporary/chrome.pid")"
    kill "$pid" >/dev/null 2>&1 || true
    for _ in $(seq 1 30); do
      kill -0 "$pid" >/dev/null 2>&1 || break
      sleep 0.1
    done
    kill -9 "$pid" >/dev/null 2>&1 || true
    wait "$pid" >/dev/null 2>&1 || true
  fi
  rm -rf "$temporary" >/dev/null 2>&1 || true
}
trap cleanup EXIT

"$chrome" --headless=new --no-sandbox --disable-gpu --disable-dev-shm-usage \
  --remote-debugging-port="$debug_port" --user-data-dir="$temporary/profile" about:blank \
  >"$temporary/chrome.log" 2>&1 &
echo $! >"$temporary/chrome.pid"

for _ in $(seq 1 100); do
  curl -fsS "http://127.0.0.1:$debug_port/json/version" >/dev/null 2>&1 && break
  sleep 0.1
done
curl --fail --silent --show-error "http://127.0.0.1:$debug_port/json/version" >/dev/null

TEST_BASE_URL="$base_url" \
TEST_USERNAME="$username" \
AUTH_INPUT="$auth_input" \
CHROME_DEBUG_PORT="$debug_port" \
node <<'NODE'
const baseUrl = process.env.TEST_BASE_URL;
const debugPort = process.env.CHROME_DEBUG_PORT;
const targets = await fetch(`http://127.0.0.1:${debugPort}/json/list`).then((response) => response.json());
const target = targets.find((item) => item.type === 'page');
if (!target) throw new Error('Chrome page target is unavailable.');

const socket = new WebSocket(target.webSocketDebuggerUrl);
const pending = new Map();
const browserErrors = [];
let sequence = 0;

socket.addEventListener('message', (event) => {
  const message = JSON.parse(String(event.data));
  if (message.id && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(message.error.message));
    else resolve(message.result);
    return;
  }
  if (message.method === 'Runtime.exceptionThrown') {
    browserErrors.push(message.params?.exceptionDetails?.text || 'Runtime exception');
  }
});

await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('error', reject, { once: true });
});

function command(method, params = {}) {
  const id = ++sequence;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
}

async function evaluate(expression) {
  const result = await command('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text || 'Evaluation failed');
  return result.result?.value;
}

async function waitFor(expression, label, attempts = 150) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const value = await evaluate(expression);
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

await command('Runtime.enable');
await command('Page.enable');
await command('Page.navigate', { url: `${baseUrl}/login?next=/dashboard` });
const loginPage = await waitFor(`(() => {
  const form=document.querySelector('.react-login-card');
  const username=document.querySelector('input[autocomplete="username"]');
  const password=document.querySelector('input[autocomplete="current-password"]');
  if(document.readyState!=='complete'||location.pathname!=='/login'||!form||!username||!password)return null;
  const resources=performance.getEntriesByType('resource').map((entry)=>entry.name);
  return {
    react:true,
    legacyDocument:resources.some((name)=>name.includes('/assets/legacy-login.html')),
    legacyScript:resources.some((name)=>name.includes('/assets/login.js')),
    legacyStyle:resources.some((name)=>name.includes('/assets/login.css'))
  };
})()`, 'React login form');
if (!loginPage.react || loginPage.legacyDocument || loginPage.legacyScript || loginPage.legacyStyle) {
  throw new Error(`React login ownership invalid: ${JSON.stringify(loginPage)}`);
}
const credentialsSet = await evaluate(`(() => {
  const setValue=(selector,value)=>{
    const input=document.querySelector(selector);
    if(!input)return false;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);
    input.dispatchEvent(new Event('input',{bubbles:true}));
    input.dispatchEvent(new Event('change',{bubbles:true}));
    return true;
  };
  return setValue('input[autocomplete="username"]',${JSON.stringify(process.env.TEST_USERNAME)})
    && setValue('input[autocomplete="current-password"]',${JSON.stringify(process.env.AUTH_INPUT)});
})()`);
if (!credentialsSet) throw new Error('Could not populate the React login form.');
await evaluate(`document.querySelector('.react-login-card').requestSubmit(); true`);
await waitFor(`location.pathname === '/dashboard' && Boolean(document.querySelector('#app-shell'))`, 'React form login redirect');

const dashboard = await waitFor(`(() => {
  const root = document.querySelector('#screen-root');
  const page = root?.querySelector('[data-react-dashboard="true"]');
  if (location.pathname !== '/dashboard' || root?.getAttribute('aria-busy') !== 'false' || !page) return null;
  return {
    shellCount: document.querySelectorAll('#app-shell').length,
    reactShell: document.querySelector('#app-shell')?.dataset.reactShell,
    legacySurfaceHost: Boolean(document.querySelector('[data-react-legacy-surfaces]')),
    dashboardMounted: Boolean(root.querySelector('[data-react-dashboard="true"]')),
    gauges: root.querySelectorAll('[id^="gauge-"][id$="-value"]').length,
    reactQueryStatus: root.querySelector('.react-dashboard-toolbar .muted')?.textContent || '',
    legacyDashboardRequested: performance.getEntriesByType('resource').some((entry) => entry.name.includes('/assets/screens/dashboard.html')),
    legacyStandaloneCssRequested: performance.getEntriesByType('resource').some((entry) => ['styles.css','tokens.css','shell.css','quality.css','motion.css','storage-workspace.css'].some((asset) => entry.name.includes('/assets/' + asset))),
    legacyAppRequested: performance.getEntriesByType('resource').some((entry) => entry.name.includes('/assets/app.js')),
    legacyGlobals: Boolean(window.RemoteeLegacyBootstrap || window.RemoteeLegacyScreenAdapter),
    commandBridge: Boolean(window.RemoteeCommandBridge),
    navigationAdapter: Boolean(window.RemoteeNavigation),
    route: window.RemoteeNavigation?.getRoute?.().screen || '',
    activeCount: document.querySelectorAll('.nav-item.active').length,
    activeScreen: document.querySelector('.nav-item.active')?.dataset.screen || '',
    ariaCurrent: document.querySelector('.nav-item[data-screen="dashboard"]')?.getAttribute('aria-current') || '',
    title: document.querySelector('#page-title')?.textContent || ''
  };
})()`, 'dashboard shell');
if (dashboard.shellCount !== 1 || dashboard.reactShell !== 'true' || dashboard.legacySurfaceHost || !dashboard.dashboardMounted || dashboard.gauges !== 4 || dashboard.legacyDashboardRequested || dashboard.legacyStandaloneCssRequested || dashboard.legacyAppRequested || dashboard.legacyGlobals || !dashboard.commandBridge || !dashboard.reactQueryStatus.includes('React Query') || !dashboard.navigationAdapter || dashboard.route !== 'dashboard' || dashboard.activeCount !== 1 || dashboard.activeScreen !== 'dashboard' || dashboard.ariaCurrent !== 'page' || !dashboard.title) {
  throw new Error(`Dashboard shell invalid: ${JSON.stringify(dashboard)}`);
}
await evaluate(`(() => {
  window.__remoteeNavigationEvents=[];
  window.addEventListener('remotee-navigation-change',(event)=>window.__remoteeNavigationEvents.push(event.detail?.screen||''));
  return true;
})()`);

const preferences = await waitFor(`(() => {
  if(!window.RemoteePreferences)return null;
  const current=window.RemoteePreferences.get();
  const cached=JSON.parse(localStorage.getItem(${JSON.stringify(`remotee-ui-settings:${process.env.TEST_USERNAME}`)})||'null');
  const root=document.documentElement;
  if(!cached||!root.dataset.theme||!root.dataset.accent||!root.dataset.density||!root.dataset.fontSize||!root.dataset.reduceMotion||!root.dataset.contacts)return null;
  return {adapter:true,current,cached,theme:root.dataset.theme,accent:root.dataset.accent,density:root.dataset.density,fontSize:root.dataset.fontSize,reduceMotion:root.dataset.reduceMotion,contacts:root.dataset.contacts,language:root.lang};
})()`, 'React UI Preferences Provider');
if (!preferences.adapter || preferences.current.accent !== preferences.accent || preferences.cached.accent !== preferences.accent) {
  throw new Error(`Preferences ownership invalid: ${JSON.stringify(preferences)}`);
}

const i18nOriginalLanguage = await evaluate(`(() => {
  const current=window.RemoteePreferences?.get?.();
  if(!current)return null;
  window.__remoteeSmokeOriginalLanguage=current.language;
  window.RemoteePreferences.preview({...current,language:'vi'},false,'smoke-i18n-baseline');
  return current.language;
})()`);
if (!i18nOriginalLanguage) throw new Error('React i18n preferences adapter is unavailable.');
await waitFor(`window.RemoteePreferences?.get?.().language==='vi'
  && document.documentElement.lang==='vi'
  && document.documentElement.dataset.language==='vi'`, 'Vietnamese i18n baseline');
await evaluate(`(() => {
  const current=window.RemoteePreferences.get();
  window.RemoteePreferences.preview({...current,language:'en'},false,'smoke-i18n-english');
  return true;
})()`);
const i18nEnglish = await waitFor(`(() => {
  const runtime=window.RemoteeI18n;
  const current=window.RemoteePreferences?.get?.();
  if(!runtime||current?.language!=='en'||document.documentElement.lang!=='en'||document.documentElement.dataset.language!=='en')return null;
  const title=document.querySelector('#page-title')?.textContent||'';
  const navigation=document.querySelector('.nav-item[data-screen="dashboard"] span:not(.nav-icon)')?.textContent||'';
  const command=document.querySelector('#command-palette-trigger .command-palette-trigger-text')?.textContent||'';
  const expectedTitle=runtime.t('screen.dashboard.title',{}, {language:'en'});
  const expectedNavigation=runtime.t('nav.overview',{}, {language:'en'});
  const expectedCommand=runtime.t('shell.commandPlaceholder',{}, {language:'en'});
  if(title!==expectedTitle||navigation!==expectedNavigation||command!==expectedCommand)return null;
  return {language:current.language,locale:runtime.getLocale('en'),title,navigation,command};
})()`, 'React English language render');
await evaluate(`(() => {
  const inside=document.createElement('span');
  inside.id='i18n-shell-boundary-probe';
  inside.textContent='Đăng xuất';
  document.querySelector('#app-shell').append(inside);
  const outside=document.createElement('span');
  outside.id='i18n-global-boundary-probe';
  outside.textContent='Đăng xuất';
  document.body.append(outside);
  return true;
})()`);
const i18nBoundary = await waitFor(`(() => {
  const expected=window.RemoteeI18n?.legacy?.('Đăng xuất','en');
  const inside=document.querySelector('#i18n-shell-boundary-probe')?.textContent||'';
  const outside=document.querySelector('#i18n-global-boundary-probe')?.textContent||'';
  if(!expected||inside!==expected)return null;
  return {inside,outside,expected,scoped:outside==='Đăng xuất'};
})()`, 'scoped React i18n compatibility boundary');
if (!i18nBoundary.scoped) throw new Error(`I18n boundary escaped #app-shell: ${JSON.stringify(i18nBoundary)}`);
await evaluate(`(() => {
  document.querySelector('#i18n-shell-boundary-probe')?.remove();
  document.querySelector('#i18n-global-boundary-probe')?.remove();
  const current=window.RemoteePreferences.get();
  window.RemoteePreferences.preview({...current,language:'vi'},false,'smoke-i18n-vietnamese');
  return true;
})()`);
const i18nVietnamese = await waitFor(`(() => {
  const runtime=window.RemoteeI18n;
  const current=window.RemoteePreferences?.get?.();
  if(!runtime||current?.language!=='vi'||document.documentElement.lang!=='vi'||document.documentElement.dataset.language!=='vi')return null;
  const title=document.querySelector('#page-title')?.textContent||'';
  const navigation=document.querySelector('.nav-item[data-screen="dashboard"] span:not(.nav-icon)')?.textContent||'';
  const expectedTitle=runtime.t('screen.dashboard.title',{}, {language:'vi'});
  const expectedNavigation=runtime.t('nav.overview',{}, {language:'vi'});
  return title===expectedTitle&&navigation===expectedNavigation?{language:current.language,title,navigation}:null;
})()`, 'React Vietnamese language restore');

await evaluate(`(() => {
  window.__notificationHealthRequests=[];
  window.__friendsRequests=[];
  window.__notificationOriginalFetch=window.fetch;
  window.fetch=(input,init) => {
    const url=typeof input==='string' ? input : input?.url||'';
    if(location.pathname!=='/dashboard' && (/\\/api\\/dashboard(?:\\?|$)/.test(url)||/\\/api\\/system\\/metrics(?:\\?|$)/.test(url))) window.__notificationHealthRequests.push(url);
    if(/\\/api\\/chat\\/friends(?:\\?|$)/.test(url)) window.__friendsRequests.push(url);
    return window.__notificationOriginalFetch(input,init);
  };
  return true;
})()`);
await evaluate(`document.querySelector('[data-screen="containers"]').click(); true`);
const containers = await waitFor(`(() => {
  const root = document.querySelector('#screen-root');
  const page = root?.querySelector('[data-react-containers="true"]');
  if (location.pathname !== '/containers' || root?.getAttribute('aria-busy') !== 'false' || !page) return null;
  return {
    mounted: true,
    tabs: page.querySelectorAll('[data-docker-view]').length,
    discovered: page.querySelectorAll('.discovered-stack-row').length,
    containers: Number(page.querySelector('#container-count')?.textContent || 0),
    images: Number(page.querySelector('#image-count')?.textContent || 0),
    legacyContainersRequested: performance.getEntriesByType('resource').some((entry) => entry.name.includes('/assets/screens/containers.html')),
    legacyDockerCssRequested: performance.getEntriesByType('resource').some((entry) => entry.name.includes('/assets/docker-operations.css')),
    route: window.RemoteeNavigation?.getRoute?.().screen || '',
    activeCount: document.querySelectorAll('.nav-item.active').length,
    activeScreen: document.querySelector('.nav-item.active')?.dataset.screen || '',
    ariaCurrent: document.querySelector('[data-screen="containers"]')?.getAttribute('aria-current') || '',
    title: document.querySelector('#page-title')?.textContent || '',
    navigationEvents: [...(window.__remoteeNavigationEvents||[])]
  };
})()`, 'React Containers screen');
if (!containers.mounted || containers.tabs !== 3 || containers.legacyContainersRequested || containers.legacyDockerCssRequested || containers.route !== 'containers' || containers.activeCount !== 1 || containers.activeScreen !== 'containers' || containers.ariaCurrent !== 'page' || !containers.title.includes('Docker') || JSON.stringify(containers.navigationEvents) !== JSON.stringify(['containers'])) {
  throw new Error(`Containers screen invalid: ${JSON.stringify(containers)}`);
}
const notificationHealthPolling = await waitFor(`window.__notificationHealthRequests.some((url)=>/\\/api\\/dashboard(?:\\?|$)/.test(url))
  && window.__notificationHealthRequests.some((url)=>/\\/api\\/system\\/metrics(?:\\?|$)/.test(url))
  && {requests:[...window.__notificationHealthRequests]}`, 'React notification health polling');
const friendsPolling = await waitFor(`window.__friendsRequests.length>0&&{requests:[...window.__friendsRequests]}`, 'React Friends presence polling');
await evaluate(`window.fetch=window.__notificationOriginalFetch; delete window.__notificationOriginalFetch; true`);

await evaluate(`document.querySelector('[data-docker-view="containers"]').click(); true`);
const containerView = await waitFor(`document.querySelector('[data-docker-view="containers"]')?.classList.contains('is-active')
  && document.querySelector('#docker-containers-view')
  && document.querySelectorAll('#containers-table tr').length > 0`, 'container table');
await waitFor(`Boolean(document.querySelector('#add-container-button'))`, 'container create button');
await evaluate(`document.querySelector('#add-container-button').click(); true`);
await waitFor(`Boolean(document.querySelector('#container-form'))`, 'React container form');
await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true})); true`);
await waitFor(`!document.querySelector('#container-form')`, 'container modal Escape close');

await evaluate(`document.querySelector('[data-docker-view="images"]').click(); true`);
const imageView = await waitFor(`document.querySelector('[data-docker-view="images"]')?.classList.contains('is-active')
  && document.querySelector('#docker-images-view')
  && document.querySelectorAll('#images-table tr').length > 0`, 'image table');
await waitFor(`Boolean(document.querySelector('#add-image-button'))`, 'image create button');
await evaluate(`document.querySelector('#add-image-button').click(); true`);
await waitFor(`Boolean(document.querySelector('#image-form'))`, 'React image form');
await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true})); true`);
await waitFor(`!document.querySelector('#image-form')`, 'image modal Escape close');

await evaluate(`document.querySelector('[data-docker-view="stacks"]').click(); true`);
await waitFor(`document.querySelector('[data-docker-view="stacks"]')?.classList.contains('is-active')
  && Boolean(document.querySelector('#docker-stacks-view'))`, 'stack view');
await waitFor(`Boolean(document.querySelector('#add-stack-button'))`, 'stack create button');
await evaluate(`document.querySelector('#add-stack-button').click(); true`);
await waitFor(`Boolean(document.querySelector('#stack-editor-form'))`, 'React stack editor');
await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true})); true`);
await waitFor(`!document.querySelector('#stack-editor-form')`, 'stack editor Escape close');

await evaluate(`history.back(); true`);
const back = await waitFor(`(() => {
  if(location.pathname!=='/dashboard'||document.querySelector('#screen-root')?.getAttribute('aria-busy')!=='false'||!document.querySelector('[data-react-dashboard="true"]'))return null;
  const events=[...(window.__remoteeNavigationEvents||[])];
  const result={route:window.RemoteeNavigation?.getRoute?.().screen||'',activeCount:document.querySelectorAll('.nav-item.active').length,activeScreen:document.querySelector('.nav-item.active')?.dataset.screen||'',ariaCurrent:document.querySelector('.nav-item[data-screen="dashboard"]')?.getAttribute('aria-current')||'',title:document.querySelector('#page-title')?.textContent||'',events};
  return events.length===2?result:null;
})()`, 'browser Back navigation');
if(back.route!=='dashboard'||back.activeCount!==1||back.activeScreen!=='dashboard'||back.ariaCurrent!=='page'||!back.title||JSON.stringify(back.events)!==JSON.stringify(['containers','dashboard']))throw new Error(`Back navigation invalid: ${JSON.stringify(back)}`);

await evaluate(`history.forward(); true`);
const forward = await waitFor(`(() => {
  if(location.pathname!=='/containers'||document.querySelector('#screen-root')?.getAttribute('aria-busy')!=='false'||!document.querySelector('[data-react-containers="true"]'))return null;
  const events=[...(window.__remoteeNavigationEvents||[])];
  const result={route:window.RemoteeNavigation?.getRoute?.().screen||'',activeCount:document.querySelectorAll('.nav-item.active').length,activeScreen:document.querySelector('.nav-item.active')?.dataset.screen||'',ariaCurrent:document.querySelector('[data-screen="containers"]')?.getAttribute('aria-current')||'',title:document.querySelector('#page-title')?.textContent||'',events};
  return events.length===3?result:null;
})()`, 'browser Forward navigation');
if(forward.route!=='containers'||forward.activeCount!==1||forward.activeScreen!=='containers'||forward.ariaCurrent!=='page'||!forward.title.includes('Docker')||JSON.stringify(forward.events)!==JSON.stringify(['containers','dashboard','containers']))throw new Error(`Forward navigation invalid: ${JSON.stringify(forward)}`);

await evaluate(`history.back(); true`);
const backAgain = await waitFor(`(() => {
  if(location.pathname!=='/dashboard'||document.querySelector('#screen-root')?.getAttribute('aria-busy')!=='false'||!document.querySelector('[data-react-dashboard="true"]'))return null;
  const events=[...(window.__remoteeNavigationEvents||[])];
  return events.length===4?{route:window.RemoteeNavigation?.getRoute?.().screen||'',activeScreen:document.querySelector('.nav-item.active')?.dataset.screen||'',events}:null;
})()`, 'browser Back navigation restore');
if(backAgain.route!=='dashboard'||backAgain.activeScreen!=='dashboard'||JSON.stringify(backAgain.events)!==JSON.stringify(['containers','dashboard','containers','dashboard']))throw new Error(`Back restore invalid: ${JSON.stringify(backAgain)}`);

const friends = await waitFor(`(() => {
  const sidebar=document.querySelector('#friends-sidebar[data-react-friends="true"]');
  const button=document.querySelector('#friends-sidebar-button');
  if(!sidebar||!button||!window.RemoteeFriends)return null;
  return {
    adapter:true,
    legacyMarkup:Boolean(document.querySelector('[data-react-legacy-surfaces] #friends-sidebar')),
    count:Number(document.querySelector('#friends-count')?.textContent||0),
    presence:document.querySelector('#activity-visibility-toggle')?.checked,
    quickHidden:document.querySelector('#friends-quick-panel')?.classList.contains('hidden')
  };
})()`, 'React Friends Provider');
if (!friends.adapter || friends.legacyMarkup || !friends.quickHidden) throw new Error(`Friends ownership invalid: ${JSON.stringify(friends)}`);

await evaluate(`document.querySelector('#friends-sidebar-button').focus(); document.querySelector('#friends-sidebar-button').click(); true`);
const friendsQuick = await waitFor(`(() => {
  const panel=document.querySelector('#friends-quick-panel:not(.hidden)');
  if(!panel||document.querySelector('#friends-sidebar-button')?.getAttribute('aria-expanded')!=='true')return null;
  return {summary:panel.querySelector('.friends-quick-summary')?.textContent||'', sections:panel.querySelectorAll('.friends-quick-section').length};
})()`, 'Friends quick center');
await evaluate(`document.querySelector('#chat-quick-button').click(); true`);
await waitFor(`document.querySelector('#friends-quick-panel')?.classList.contains('hidden')&&!document.querySelector('#chat-quick-panel')?.classList.contains('hidden')`, 'Chat closes Friends quick center');
await evaluate(`document.querySelector('#chat-quick-button').click(); document.querySelector('#friends-sidebar-button').click(); true`);
await waitFor(`!document.querySelector('#friends-quick-panel')?.classList.contains('hidden')`, 'Friends quick center reopen');
await evaluate(`document.querySelector('[data-open-friends-sidebar]').click(); true`);
await waitFor(`document.querySelector('#friends-sidebar')?.classList.contains('is-open')
  && document.querySelector('#friends-sidebar-backdrop')?.classList.contains('is-open')
  && document.body.classList.contains('friends-sidebar-open')`, 'Friends sidebar open');

await evaluate(`(() => {
  const input=document.querySelector('#friends-search');
  const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
  setter.call(input,'__remotee_no_friend__');
  input.dispatchEvent(new Event('input',{bubbles:true}));
  return true;
})()`);
await waitFor(`document.querySelector('#friends-list .friends-empty')?.textContent.includes('Không tìm thấy')`, 'Friends search empty state');
await evaluate(`(() => {
  const input=document.querySelector('#friends-search');
  const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
  setter.call(input,'');
  input.dispatchEvent(new Event('input',{bubbles:true}));
  return true;
})()`);

const friendsPresenceBefore = await evaluate(`document.querySelector('#activity-visibility-toggle').checked`);
await evaluate(`document.querySelector('#activity-visibility-toggle').click(); true`);
await waitFor(`document.querySelector('#activity-visibility-toggle')?.checked===${!friendsPresenceBefore}
  && document.querySelector('#activity-visibility-toggle')?.disabled===false
  && fetch('/api/chat/friends',{credentials:'same-origin'}).then((response)=>response.json()).then((data)=>data.activityVisible===${!friendsPresenceBefore})`, 'Friends presence toggle persistence');
await evaluate(`document.querySelector('#activity-visibility-toggle').click(); true`);
await waitFor(`document.querySelector('#activity-visibility-toggle')?.checked===${friendsPresenceBefore}
  && document.querySelector('#activity-visibility-toggle')?.disabled===false
  && fetch('/api/chat/friends',{credentials:'same-origin'}).then((response)=>response.json()).then((data)=>data.activityVisible===${friendsPresenceBefore})`, 'Friends presence restore');
await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); true`);
await waitFor(`!document.querySelector('#friends-sidebar')?.classList.contains('is-open')
  && !document.body.classList.contains('friends-sidebar-open')
  && document.activeElement?.id==='friends-sidebar-button'`, 'Friends Escape close and focus restore');

await evaluate(`document.querySelector('#command-palette-trigger').click(); true`);
const commandPalette = await waitFor(`(() => {
  const backdrop=document.querySelector('#command-palette-backdrop');
  const dialog=backdrop?.querySelector('[role="dialog"]');
  const input=dialog?.querySelector('#command-palette-input');
  const results=dialog?.querySelectorAll('[data-command-result]').length||0;
  if(!dialog||!input||results<2)return null;
  return {
    reactAdapter:Boolean(window.RemoteeCommandPalette),
    results,
    bodyLocked:document.body.classList.contains('command-palette-open'),
    legacyScript:performance.getEntriesByType('resource').some((entry)=>entry.name.includes('/assets/command-palette.js'))
  };
})()`, 'React Command Palette');
if (!commandPalette.reactAdapter || !commandPalette.bodyLocked || commandPalette.legacyScript) {
  throw new Error(`Command Palette ownership invalid: ${JSON.stringify(commandPalette)}`);
}
await evaluate(`(() => {
  const input=document.querySelector('#command-palette-input');
  const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
  setter.call(input,'dashboard');
  input.dispatchEvent(new Event('input',{bubbles:true}));
  return true;
})()`);
await waitFor(`[...document.querySelectorAll('[data-command-result]')].some((item)=>/Tổng quan|Dashboard|Overview/.test(item.textContent||''))`, 'Command Palette filtered result');
await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); true`);
await waitFor(`!document.querySelector('#command-palette-backdrop')&&!document.body.classList.contains('command-palette-open')`, 'Command Palette Escape close');
await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true,bubbles:true})); true`);
await waitFor(`Boolean(document.querySelector('#command-palette-backdrop #command-palette-input'))`, 'Command Palette Ctrl K open');
await evaluate(`document.querySelector('#command-palette-close').click(); true`);
await waitFor(`!document.querySelector('#command-palette-backdrop')`, 'Command Palette close button');

const feedback = await waitFor(`(() => {
  const region=document.querySelector('#toast-region[data-react-feedback="true"]');
  const backdrop=document.querySelector('#system-dialog-backdrop[data-react-feedback-dialog="true"]');
  if(!region||!backdrop||!backdrop.classList.contains('hidden'))return null;
  return {
    reactAdapter:Boolean(window.RemoteeUIFeedback),
    modalAdapter:Boolean(window.RemoteeModalHost),
    toastAdapter:typeof window.systemToast==='function',
    confirmAdapter:typeof window.systemConfirm==='function',
    promptAdapter:typeof window.systemPrompt==='function',
    legacyScript:performance.getEntriesByType('resource').some((entry)=>entry.name.includes('/assets/ui-feedback.js'))
  };
})()`, 'React Feedback Provider');
if (!feedback.reactAdapter || !feedback.modalAdapter || !feedback.toastAdapter || !feedback.confirmAdapter || !feedback.promptAdapter || feedback.legacyScript) {
  throw new Error(`Feedback ownership invalid: ${JSON.stringify(feedback)}`);
}

await evaluate(`window.systemToast('React feedback smoke','success',{duration:5000,title:'Feedback ready'}); true`);
const feedbackToast = await waitFor(`(() => {
  const item=document.querySelector('#toast-region .toast.success');
  return item?.textContent.includes('React feedback smoke') ? {role:item.getAttribute('role'),title:item.querySelector('.toast-title')?.textContent||''} : null;
})()`, 'React feedback toast');
await evaluate(`document.querySelector('#toast-region .toast-close').click(); true`);
await waitFor(`!document.querySelector('#toast-region .toast')`, 'React feedback toast dismiss');

await evaluate(`(() => {
  const trigger=document.querySelector('#command-palette-trigger');
  trigger.focus();
  window.__feedbackCancelResult='pending';
  window.systemConfirm({title:'Cancel smoke',message:'Cancel this dialog?',confirmText:'Continue',tone:'warning'}).then((value)=>{window.__feedbackCancelResult=value;});
  return true;
})()`);
const feedbackCancel = await waitFor(`(() => {
  const backdrop=document.querySelector('#system-dialog-backdrop:not(.hidden)');
  if(!backdrop||document.activeElement?.id!=='system-dialog-confirm'||!document.body.classList.contains('system-dialog-open'))return null;
  return {title:document.querySelector('#system-dialog-title')?.textContent||'',focused:document.activeElement?.id||'',bodyLocked:true};
})()`, 'React feedback cancel dialog');
await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); true`);
await waitFor(`document.querySelector('#system-dialog-backdrop')?.classList.contains('hidden')
  && window.__feedbackCancelResult===false
  && document.activeElement?.id==='command-palette-trigger'
  && !document.body.classList.contains('system-dialog-open')`, 'React feedback cancel and focus restore');

await evaluate(`(() => {
  window.__feedbackQueueResults=[];
  window.systemConfirm({title:'Queue confirm',message:'Run the first queued action?',confirmText:'Confirm',tone:'info'}).then((value)=>window.__feedbackQueueResults.push(value));
  window.systemPrompt({title:'Queue prompt',message:'Enter the queued value.',label:'Value',value:'initial',required:true,confirmText:'Save'}).then((value)=>window.__feedbackQueueResults.push(value));
  return true;
})()`);
await waitFor(`document.querySelector('#system-dialog-backdrop:not(.hidden) #system-dialog-title')?.textContent==='Queue confirm'`, 'first queued feedback dialog');
await evaluate(`document.querySelector('#system-dialog-confirm').click(); true`);
await waitFor(`document.querySelector('#system-dialog-backdrop:not(.hidden) #system-dialog-title')?.textContent==='Queue prompt'
  && document.activeElement?.id==='system-dialog-input'`, 'second queued feedback dialog');
await evaluate(`(() => {
  const input=document.querySelector('#system-dialog-input');
  const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
  setter.call(input,'queued-value');
  input.dispatchEvent(new Event('input',{bubbles:true}));
  document.querySelector('#system-dialog-confirm').click();
  return true;
})()`);
await waitFor(`document.querySelector('#system-dialog-backdrop')?.classList.contains('hidden')
  && JSON.stringify(window.__feedbackQueueResults)===JSON.stringify([true,'queued-value'])`, 'queued feedback results');

const feedbackModalHost = await evaluate(`(() => {
  const origin=document.createElement('button');
  origin.id='feedback-modal-origin';
  origin.textContent='origin';
  document.body.append(origin);
  const host=document.createElement('div');
  host.id='feedback-modal-host';
  host.className='hidden';
  host.dataset.modalHost='';
  host.setAttribute('aria-hidden','true');
  host.innerHTML='<section id="feedback-modal-one" class="hidden" data-modal-panel tabindex="-1"><button id="feedback-modal-one-button">One</button></section><section id="feedback-modal-two" class="hidden" data-modal-panel tabindex="-1"><button id="feedback-modal-two-button">Two</button></section>';
  document.body.append(host);
  origin.focus();
  window.RemoteeModalHost.open('feedback-modal-one',{focus:'#feedback-modal-one-button'});
  return true;
})()`);
await waitFor(`document.body.classList.contains('domain-modal-open')
  && document.querySelector('#feedback-modal-host')?.dataset.activeModalPanel==='feedback-modal-one'
  && document.activeElement?.id==='feedback-modal-one-button'`, 'React modal host first panel');
await evaluate(`window.RemoteeModalHost.open('feedback-modal-two',{focus:'#feedback-modal-two-button'}); true`);
await waitFor(`document.querySelector('#feedback-modal-host')?.dataset.activeModalPanel==='feedback-modal-two'
  && document.querySelector('#feedback-modal-one')?.classList.contains('hidden')
  && document.activeElement?.id==='feedback-modal-two-button'`, 'React modal host stacked panel');
await evaluate(`window.RemoteeModalHost.close('feedback-modal-two'); true`);
await waitFor(`document.querySelector('#feedback-modal-host')?.dataset.activeModalPanel==='feedback-modal-one'
  && !document.querySelector('#feedback-modal-one')?.classList.contains('hidden')`, 'React modal host stack restore');
await evaluate(`window.RemoteeModalHost.close('feedback-modal-one'); true`);
await waitFor(`document.querySelector('#feedback-modal-host')?.classList.contains('hidden')
  && !document.body.classList.contains('domain-modal-open')
  && document.activeElement?.id==='feedback-modal-origin'`, 'React modal host close and focus restore');
await evaluate(`document.querySelector('#feedback-modal-host').remove(); document.querySelector('#feedback-modal-origin').remove(); true`);

const notifications = await waitFor(`(() => {
  const center=document.querySelector('#notification-center[data-react-notification-center="true"]');
  const status=document.querySelector('[data-react-health-status="true"]');
  if(!center||!status||!window.RemoteeNotifications)return null;
  return {
    adapter:true,
    legacyMarkup:Boolean(document.querySelector('[data-react-legacy-surfaces] #notification-center')),
    status:document.querySelector('#docker-status')?.textContent||'',
    updated:document.querySelector('#workspace-updated-at')?.textContent||''
  };
})()`, 'React Notification Provider');
if (!notifications.adapter || notifications.legacyMarkup) throw new Error(`Notification ownership invalid: ${JSON.stringify(notifications)}`);

await evaluate(`(() => {
  window.RemoteeNotifications.reportDocker({available:false,readOnly:true,message:'Notification smoke offline'});
  for(let index=1;index<=5;index+=1){
    window.RemoteeNotifications.notifyChat({conversationId:9000+index,lastMessageId:index,title:'Notification smoke '+index,message:'Synthetic unread '+index,createdAt:new Date(Date.now()-index).toISOString()});
  }
  return true;
})()`);
const notificationUnread = await waitFor(`(() => {
  const button=document.querySelector('#notification-button');
  const count=Number((button?.getAttribute('aria-label')||'').match(/(\\d+)/)?.[1]||0);
  const stored=JSON.parse(localStorage.getItem(${JSON.stringify(`remotee-notifications:${process.env.TEST_USERNAME}`)})||'{}');
  if(count<6||!button?.classList.contains('has-unread')||!document.querySelector('#notification-dot:not(.hidden)')||stored.conditions?.['docker-engine']!=='critical')return null;
  return {count,storedItems:stored.items?.length||0};
})()`, 'notification unread and persistence');

await evaluate(`document.querySelector('#notification-button').focus(); document.querySelector('#notification-button').click(); true`);
const notificationOpen = await waitFor(`(() => {
  const panel=document.querySelector('#notification-panel:not(.hidden)');
  const items=panel?.querySelectorAll('.notification-item').length||0;
  if(!panel||document.querySelector('#notification-button')?.getAttribute('aria-expanded')!=='true'||items!==4||document.querySelector('#notification-unread-label')?.textContent!=='0 mới')return null;
  return {items,footerHidden:document.querySelector('#notification-show-all')?.closest('.notification-footer')?.classList.contains('hidden')};
})()`, 'notification panel open and mark read');
if (notificationOpen.footerHidden) throw new Error('Notification show-all footer is hidden.');

await evaluate(`(() => {
  const item=[...document.querySelectorAll('#notification-list .notification-item')].find((node)=>node.textContent.includes('Notification smoke offline'));
  item?.querySelector('[data-notification-pin]')?.click();
  return Boolean(item);
})()`);
await waitFor(`(() => {
  const button=[...document.querySelectorAll('[data-notification-pin]')].find((node)=>node.closest('.notification-item')?.textContent.includes('Notification smoke offline'));
  const stored=JSON.parse(localStorage.getItem(${JSON.stringify(`remotee-notifications:${process.env.TEST_USERNAME}`)})||'{}');
  return button?.getAttribute('aria-pressed')==='true'&&stored.items?.some((item)=>item.title==='Không thể kết nối Docker Engine'&&item.pinned===true);
})()`, 'notification pin persistence');
await evaluate(`document.querySelector('#notification-show-all').click(); true`);
await waitFor(`document.querySelectorAll('#notification-list .notification-item').length>=6&&document.querySelector('#notification-show-all')?.textContent==='Thu gọn'`, 'notification show all');
await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); true`);
await waitFor(`document.querySelector('#notification-panel')?.classList.contains('hidden')
  && document.querySelector('#notification-button')?.getAttribute('aria-expanded')==='false'
  && document.activeElement?.id==='notification-button'`, 'notification Escape close and focus restore');
await evaluate(`localStorage.removeItem(${JSON.stringify(`remotee-notifications:${process.env.TEST_USERNAME}`)}); true`);

const themeBefore = await evaluate(`document.documentElement.dataset.theme`);
await evaluate(`document.querySelector('#theme-toggle').click(); true`);
const themeAfter = await waitFor(`document.documentElement.dataset.theme !== ${JSON.stringify(themeBefore)}
  && document.documentElement.dataset.theme`, 'theme toggle');
const themeState = await waitFor(`(() => {
  const theme=document.documentElement.dataset.theme;
  const button=document.querySelector('#theme-toggle');
  const cached=JSON.parse(localStorage.getItem(${JSON.stringify(`remotee-ui-settings:${process.env.TEST_USERNAME}`)})||'null');
  const current=window.RemoteePreferences?.get();
  const meta=document.querySelector('#theme-color')?.content||'';
  if(!cached||!current||current.themeMode!==theme||cached.themeMode!==theme||button?.getAttribute('aria-pressed')!==String(theme==='dark'))return null;
  if(meta!==(theme==='dark'?'#101827':'#f4f7fb'))return null;
  return {theme,mode:current.themeMode,cached:cached.themeMode,pressed:button.getAttribute('aria-pressed'),meta};
})()`, 'React theme cache and DOM synchronization');

await evaluate(`(() => {
  const current=window.RemoteePreferences.get();
  window.RemoteePreferences.preview({...current,language:window.__remoteeSmokeOriginalLanguage},false,'smoke-i18n-original-restore');
  return true;
})()`);
const i18nOriginalRestored = await waitFor(`window.RemoteePreferences?.get?.().language===window.__remoteeSmokeOriginalLanguage
  && document.documentElement.lang===window.__remoteeSmokeOriginalLanguage
  && document.documentElement.dataset.language===window.__remoteeSmokeOriginalLanguage
  && window.__remoteeSmokeOriginalLanguage`, 'original language restore');

await evaluate(`document.querySelector('#logout-button').click(); true`);
await waitFor(`location.pathname === '/login'
  && Boolean(document.querySelector('.react-login-page, .react-login-loading'))`, 'React login after logout');
const sessionStatus = await evaluate(`fetch('/api/auth/me', {credentials:'same-origin'}).then((response) => response.status)`);
if (sessionStatus !== 401) throw new Error(`Logout session status is ${sessionStatus}, want 401`);
if (browserErrors.length) throw new Error(`Browser runtime errors: ${browserErrors.join(' | ')}`);

process.stdout.write(`${JSON.stringify({ loginPage, dashboard, preferences, i18n: {original: i18nOriginalLanguage, english: i18nEnglish, boundary: i18nBoundary, vietnamese: i18nVietnamese, restored: i18nOriginalRestored}, containers, navigation: {back, forward, backAgain}, notificationHealthPolling, friendsPolling, friends, friendsQuick, commandPalette, feedback, feedbackToast, feedbackCancel, feedbackModalHost: Boolean(feedbackModalHost), notifications, notificationUnread, notificationOpen, containerView: Boolean(containerView), imageView: Boolean(imageView), themeBefore, themeAfter, themeState, logout: true })}\n`);
socket.close();
NODE
