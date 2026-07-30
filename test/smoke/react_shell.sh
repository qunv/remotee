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
await command('Page.navigate', { url: `${baseUrl}/login` });
await waitFor(`document.readyState === 'complete' && location.pathname === '/login'`, 'login page');

const loginResult = await evaluate(`fetch('/api/auth/login', {
  method: 'POST',
  headers: {'Content-Type': 'application/json'},
  credentials: 'same-origin',
  body: JSON.stringify({
    username: ${JSON.stringify(process.env.TEST_USERNAME)},
    password: ${JSON.stringify(process.env.AUTH_INPUT)}
  })
}).then(async (response) => ({status: response.status, body: await response.text()}))`);
if (loginResult.status !== 200) throw new Error(`Login failed with status ${loginResult.status}`);

await command('Page.navigate', { url: `${baseUrl}/dashboard` });
const dashboard = await waitFor(`(() => {
  const root = document.querySelector('#screen-root');
  if (location.pathname !== '/dashboard' || root?.getAttribute('aria-busy') !== 'false') return null;
  return {
    shellCount: document.querySelectorAll('#app-shell').length,
    reactShell: document.querySelector('#app-shell')?.dataset.reactShell,
    legacyContainsShell: Boolean(document.querySelector('[data-react-legacy-surfaces] #app-shell')),
    dashboardMounted: Boolean(root.querySelector('[data-react-dashboard="true"]')),
    gauges: root.querySelectorAll('[id^="gauge-"][id$="-value"]').length,
    reactQueryStatus: root.querySelector('.react-dashboard-toolbar .muted')?.textContent || '',
    legacyDashboardRequested: performance.getEntriesByType('resource').some((entry) => entry.name.includes('/assets/screens/dashboard.html')),
    title: document.querySelector('#page-title')?.textContent || ''
  };
})()`, 'dashboard shell');
if (dashboard.shellCount !== 1 || dashboard.reactShell !== 'true' || dashboard.legacyContainsShell || !dashboard.dashboardMounted || dashboard.gauges !== 4 || dashboard.legacyDashboardRequested || !dashboard.reactQueryStatus.includes('React Query')) {
  throw new Error(`Dashboard shell invalid: ${JSON.stringify(dashboard)}`);
}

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
    legacyDockerCssRequested: performance.getEntriesByType('resource').some((entry) => entry.name.includes('/assets/docker-operations.css'))
  };
})()`, 'React Containers screen');
if (!containers.mounted || containers.tabs !== 3 || containers.legacyContainersRequested || containers.legacyDockerCssRequested) {
  throw new Error(`Containers screen invalid: ${JSON.stringify(containers)}`);
}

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
await waitFor(`location.pathname === '/dashboard'
  && document.querySelector('#screen-root')?.getAttribute('aria-busy') === 'false'
  && Boolean(document.querySelector('[data-react-dashboard="true"]'))`, 'browser Back navigation');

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

const themeBefore = await evaluate(`document.documentElement.dataset.theme`);
await evaluate(`document.querySelector('#theme-toggle').click(); true`);
const themeAfter = await waitFor(`document.documentElement.dataset.theme !== ${JSON.stringify(themeBefore)}
  && document.documentElement.dataset.theme`, 'theme toggle');

await evaluate(`document.querySelector('#logout-button').click(); true`);
await waitFor(`location.pathname === '/login'
  && Boolean(document.querySelector('.react-login-page, .react-login-loading'))`, 'React login after logout');
const sessionStatus = await evaluate(`fetch('/api/auth/me', {credentials:'same-origin'}).then((response) => response.status)`);
if (sessionStatus !== 401) throw new Error(`Logout session status is ${sessionStatus}, want 401`);
if (browserErrors.length) throw new Error(`Browser runtime errors: ${browserErrors.join(' | ')}`);

process.stdout.write(`${JSON.stringify({ dashboard, containers, commandPalette, containerView: Boolean(containerView), imageView: Boolean(imageView), back: true, themeBefore, themeAfter, logout: true })}\n`);
socket.close();
NODE
