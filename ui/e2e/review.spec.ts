import { test, expect, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import fs from 'node:fs';
import path from 'node:path';

const username = process.env.SMOKE_USERNAME || 'admin';
const password = process.env.SMOKE_PASSWORD || process.env.REMOTEE_BOOTSTRAP_ADMIN_PASSWORD || '';
const artifactRoot = path.resolve(process.cwd(), '../artifacts/review');

type Finding = {
  severity: 'critical' | 'high' | 'medium' | 'low';
  category: 'runtime' | 'network' | 'layout' | 'accessibility' | 'ux';
  route: string;
  message: string;
  detail?: unknown;
};

function ensureDir(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
}

async function login(page: Page) {
  if (!password) throw new Error('Set SMOKE_PASSWORD or REMOTEE_BOOTSTRAP_ADMIN_PASSWORD before running UI review.');
  await page.goto('/login?next=/dashboard');
  await page.locator('input[autocomplete="username"]').fill(username);
  await page.locator('input[autocomplete="current-password"]').fill(password);
  await page.locator('.react-login-card').evaluate((form: HTMLFormElement) => form.requestSubmit());
  await page.waitForURL('**/dashboard');
  await expect(page.locator('#app-shell')).toBeVisible();
}

async function collectRoutes(page: Page): Promise<string[]> {
  const routes = await page.locator('.nav-item[data-screen]').evaluateAll((items) =>
    items
      .map((item) => (item as HTMLElement).getAttribute('href') || '')
      .filter((href) => href.startsWith('/')),
  );
  return [...new Set(['/dashboard', ...routes])];
}

async function inspectLayout(page: Page, route: string, findings: Finding[]) {
  const viewport = page.viewportSize();
  if (!viewport) return;
  const issues = await page.locator('body *').evaluateAll((elements, vp) => {
    const viewport = vp as { width: number; height: number };
    const bad: Array<Record<string, unknown>> = [];
    const badElements = new Set<Element>();

    const isContainedByIntentionalOverflow = (element: HTMLElement) => {
      let parent = element.parentElement;
      while (parent && parent !== document.body) {
        const parentStyle = getComputedStyle(parent);
        const overflowX = parentStyle.overflowX;
        if (
          ['auto', 'scroll', 'hidden', 'clip'].includes(overflowX)
          && parent.scrollWidth > parent.clientWidth + 2
        ) return true;
        parent = parent.parentElement;
      }
      return false;
    };

    for (const candidate of elements) {
      if (!(candidate instanceof HTMLElement)) continue;
      const el = candidate;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if (rect.right <= viewport.width + 4 && rect.left >= -4) continue;
      if (isContainedByIntentionalOverflow(el)) continue;
      if ([...badElements].some((ancestor) => ancestor.contains(el))) continue;

      badElements.add(el);
      bad.push({
        tag: el.tagName,
        id: el.id,
        className: String(el.className || '').slice(0, 180),
        text: (el.textContent || '').trim().slice(0, 120),
        rect: { left: rect.left, right: rect.right, width: rect.width },
      });
      if (bad.length >= 30) break;
    }
    return bad;
  }, viewport);

  if (issues.length) {
    findings.push({
      severity: issues.length >= 8 ? 'high' : 'medium',
      category: 'layout',
      route,
      message: `${issues.length} visible element(s) overflow the viewport`,
      detail: issues,
    });
  }

  const horizontalScroll = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (horizontalScroll > 4) {
    findings.push({ severity: 'high', category: 'layout', route, message: `Page has ${horizontalScroll}px horizontal overflow` });
  }
}

async function inspectLoginUX(page: Page, findings: Finding[]) {
  const card = await page.locator('.react-login-card').boundingBox();
  if (card && card.width > 470) {
    findings.push({ severity: 'medium', category: 'ux', route: '/login', message: `Login card is too wide (${Math.round(card.width)}px)` });
  }

  const checkbox = await page.locator('.react-login-checkmark').boundingBox();
  if (checkbox && (checkbox.width > 28 || checkbox.height > 28)) {
    findings.push({ severity: 'medium', category: 'ux', route: '/login', message: `Remember-me control is oversized (${Math.round(checkbox.width)}×${Math.round(checkbox.height)}px)` });
  }

  const password = page.locator('input[autocomplete="current-password"]');
  await password.focus();
  const focusStyles = await password.evaluate((input) => {
    const field = input.parentElement;
    const inputStyle = getComputedStyle(input);
    const fieldStyle = field ? getComputedStyle(field) : null;
    return { inputShadow: inputStyle.boxShadow, fieldShadow: fieldStyle?.boxShadow || 'none' };
  });
  if (focusStyles.inputShadow !== 'none') {
    findings.push({ severity: 'medium', category: 'ux', route: '/login', message: 'Password input renders an inner focus shadow in addition to the field focus ring', detail: focusStyles });
  }
}

async function inspectAccessibility(page: Page, route: string, findings: Finding[]) {
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  for (const violation of result.violations) {
    findings.push({
      severity: violation.impact === 'critical' ? 'critical' : violation.impact === 'serious' ? 'high' : 'medium',
      category: 'accessibility',
      route,
      message: `${violation.id}: ${violation.help}`,
      detail: violation.nodes.slice(0, 10).map((node) => ({ target: node.target, failureSummary: node.failureSummary })),
    });
  }
}

async function inspectUX(page: Page, route: string, findings: Finding[]) {
  const unnamed = await page.locator('button, a[href], input, select, textarea').evaluateAll((elements) =>
    elements
      .filter((el) => {
        const node = el as HTMLElement;
        const input = node as HTMLInputElement;
        const style = getComputedStyle(node);
        if (input.type === 'hidden' || node.hidden || style.display === 'none' || style.visibility === 'hidden' || node.getClientRects().length === 0) return false;
        const labelledBy = node.getAttribute('aria-labelledby');
        const labelledByText = labelledBy
          ? labelledBy.split(/\s+/).map((id) => document.getElementById(id)?.textContent?.trim() || '').join(' ').trim()
          : '';
        const associatedLabel = 'labels' in input && input.labels ? Array.from(input.labels).map((label) => label.textContent?.trim() || '').join(' ').trim() : '';
        const label = node.getAttribute('aria-label') || labelledByText || associatedLabel || node.getAttribute('title') || node.textContent?.trim();
        return !label && !(input.placeholder || input.name);
      })
      .slice(0, 20)
      .map((el) => {
        const node = el as HTMLInputElement;
        return {
          tag: el.tagName,
          id: node.id,
          type: node.type,
          name: node.name,
          className: node.className,
          placeholder: node.placeholder,
          outerHTML: node.outerHTML.slice(0, 500),
        };
      }),
  );
  if (unnamed.length) {
    findings.push({
      severity: 'medium',
      category: 'ux',
      route,
      message: `${unnamed.length} interactive element(s) have no visible or accessible label`,
      detail: unnamed,
    });
  }
}

test('authenticated application review', async ({ page }, testInfo) => {
  ensureDir(artifactRoot);
  const findings: Finding[] = [];
  const runtimeErrors: Array<Record<string, unknown>> = [];
  const failedRequests: Array<Record<string, unknown>> = [];
  const badResponses: Array<Record<string, unknown>> = [];

  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    const isExpectedAuthProbe = page.url().includes('/login') && text.includes('401 (Unauthorized)');
    if (!isExpectedAuthProbe) runtimeErrors.push({ type: 'console.error', text, url: page.url() });
  });
  page.on('pageerror', (error) => runtimeErrors.push({ type: 'pageerror', text: error.message, stack: error.stack, url: page.url() }));
  page.on('requestfailed', (request) => failedRequests.push({ url: request.url(), method: request.method(), error: request.failure()?.errorText }));
  page.on('response', (response) => {
    if (response.status() >= 500) badResponses.push({ url: response.url(), status: response.status(), method: response.request().method() });
  });

  const screenshotDir = path.join(artifactRoot, testInfo.project.name);
  ensureDir(screenshotDir);

  await page.goto('/login?next=/dashboard', { waitUntil: 'networkidle' });
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(screenshotDir, 'login.png'), fullPage: true });
  await inspectLayout(page, '/login', findings);
  await inspectAccessibility(page, '/login', findings);
  await inspectUX(page, '/login', findings);
  await inspectLoginUX(page, findings);

  await login(page);
  const routes = await collectRoutes(page);

  for (const route of routes) {
    await page.goto(route, { waitUntil: 'networkidle' });
    await page.waitForTimeout(250);
    const safeName = route.replace(/^\//, '').replace(/[^a-z0-9_-]+/gi, '-') || 'root';
    await page.screenshot({ path: path.join(screenshotDir, `${safeName}.png`), fullPage: true });
    await inspectLayout(page, route, findings);
    await inspectAccessibility(page, route, findings);
    await inspectUX(page, route, findings);
  }

  for (const item of runtimeErrors) {
    findings.push({ severity: 'high', category: 'runtime', route: String(item.url || ''), message: String(item.text || item.type), detail: item });
  }
  for (const item of failedRequests) {
    findings.push({ severity: 'high', category: 'network', route: page.url(), message: `Request failed: ${item.method} ${item.url}`, detail: item });
  }
  for (const item of badResponses) {
    findings.push({ severity: 'critical', category: 'network', route: page.url(), message: `HTTP ${item.status}: ${item.method} ${item.url}`, detail: item });
  }

  const severityRank = { critical: 0, high: 1, medium: 2, low: 3 } as const;
  findings.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);
  const report = {
    generatedAt: new Date().toISOString(),
    project: testInfo.project.name,
    routes: ['/login', ...routes],
    summary: {
      routes: routes.length + 1,
      critical: findings.filter((f) => f.severity === 'critical').length,
      high: findings.filter((f) => f.severity === 'high').length,
      medium: findings.filter((f) => f.severity === 'medium').length,
      low: findings.filter((f) => f.severity === 'low').length,
    },
    findings,
  };
  fs.writeFileSync(path.join(artifactRoot, `report-${testInfo.project.name}.json`), JSON.stringify(report, null, 2));
  console.log(`REVIEW_SUMMARY ${JSON.stringify(report.summary)}`);
  expect(runtimeErrors, 'browser runtime errors').toEqual([]);
  expect(badResponses, 'HTTP 5xx responses').toEqual([]);
});
