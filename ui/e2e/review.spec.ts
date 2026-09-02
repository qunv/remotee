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
  const viewport = page.viewportSize();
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

  const targets = await page.locator('button, input:not([type="hidden"]), select, textarea, summary, [role="button"], [role="tab"]').evaluateAll((elements) => {
    const issues: Array<Record<string, unknown>> = [];
    for (const element of elements) {
      if (!(element instanceof HTMLElement)) continue;
      const style = getComputedStyle(element);
      if (element.hidden || style.display === 'none' || style.visibility === 'hidden' || element.getClientRects().length === 0) continue;
      if ('disabled' in element && (element as HTMLButtonElement).disabled) continue;
      const input = element as HTMLInputElement;
      const clickTarget = ['checkbox', 'radio'].includes(input.type) && input.labels?.length ? input.labels[0] : element;
      const rect = clickTarget.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      if (rect.width >= 40 && rect.height >= 36) continue;
      issues.push({
        tag: element.tagName,
        id: element.id,
        type: input.type || '',
        className: String(element.className || '').slice(0, 160),
        text: (element.getAttribute('aria-label') || element.textContent || '').trim().slice(0, 100),
        width: Math.round(rect.width * 10) / 10,
        height: Math.round(rect.height * 10) / 10,
      });
      if (issues.length >= 30) break;
    }
    return issues;
  });
  if (targets.length) {
    const belowWebMinimum = targets.filter((item) => Number(item.width) < 24 || Number(item.height) < 24);
    findings.push({
      severity: belowWebMinimum.length ? 'high' : viewport && viewport.width <= 600 ? 'medium' : 'low',
      category: 'ux',
      route,
      message: `${targets.length} interactive target(s) are below the Remotee 40×36px quality target${belowWebMinimum.length ? `; ${belowWebMinimum.length} fall below 24px in one dimension` : ''}`,
      detail: targets,
    });
  }

  const tinyText = await page.locator('button, a, label, small, p, td, th, .eyebrow, .nav-item').evaluateAll((elements) => {
    const issues: Array<Record<string, unknown>> = [];
    for (const element of elements) {
      if (!(element instanceof HTMLElement)) continue;
      const style = getComputedStyle(element);
      const text = (element.textContent || '').replace(/\s+/g, ' ').trim();
      if (!text || element.hidden || style.display === 'none' || style.visibility === 'hidden' || element.getClientRects().length === 0) continue;
      const size = Number.parseFloat(style.fontSize);
      if (!Number.isFinite(size) || size >= 10) continue;
      issues.push({
        tag: element.tagName,
        id: element.id,
        className: String(element.className || '').slice(0, 160),
        text: text.slice(0, 100),
        fontSize: size,
      });
      if (issues.length >= 30) break;
    }
    return issues;
  });
  if (tinyText.length) {
    findings.push({
      severity: 'medium',
      category: 'ux',
      route,
      message: `${tinyText.length} visible text element(s) render below 10px`,
      detail: tinyText,
    });
  }

  if (viewport && viewport.width <= 600 && route !== '/login') {
    const mobileNav = await page.locator('.sidebar .nav-item[data-screen]').evaluateAll((items) => items.filter((item) => {
      const style = getComputedStyle(item);
      return style.display !== 'none' && style.visibility !== 'hidden' && (item as HTMLElement).getClientRects().length > 0;
    }).length);
    if (mobileNav > 5) {
      findings.push({
        severity: 'high',
        category: 'ux',
        route,
        message: `Mobile primary navigation exposes ${mobileNav} destinations; quality target is at most 5`,
      });
    }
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

test('screen chunks load on demand and cold commands wait for readiness', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'Bundle loading is verified once on the desktop project.');
  const loadedScripts: string[] = [];
  page.on('response', (response) => {
    if (response.request().resourceType() === 'script') loadedScripts.push(response.url());
  });

  await login(page);
  await page.waitForLoadState('networkidle');
  expect(loadedScripts.some((url) => /ContainersPage-[^/]+\.js/.test(url)), 'Docker screen must stay lazy on dashboard').toBe(false);
  expect(loadedScripts.some((url) => /FilesPage-[^/]+\.js/.test(url)), 'Files screen must stay lazy on dashboard').toBe(false);
  expect(loadedScripts.some((url) => /xterm-[^/]+\.js/.test(url)), 'Terminal runtime must stay lazy on dashboard').toBe(false);

  const stackId = await page.evaluate(async () => {
    const response = await fetch('/api/docker/stacks');
    if (!response.ok) return null;
    const body = await response.json() as { items?: Array<{ id?: number }> };
    const id = Number(body.items?.[0]?.id);
    return Number.isFinite(id) && id > 0 ? id : null;
  });

  if (stackId) {
    const opened = await page.evaluate((id) => window.RemoteeCommandBridge?.openStack?.(id), stackId);
    expect(opened).not.toBe(false);
    await page.waitForURL('**/containers');
    await expect(page.locator('#stack-detail-modal')).toBeVisible();
  } else {
    await page.locator('a[data-screen="containers"]:visible').first().click();
    await page.waitForURL('**/containers');
    await expect(page.locator('[data-react-containers="true"]')).toBeVisible();
  }

  await expect.poll(() => loadedScripts.some((url) => /ContainersPage-[^/]+\.js/.test(url))).toBe(true);
  expect(loadedScripts.some((url) => /FilesPage-[^/]+\.js/.test(url)), 'Files chunk must remain unloaded while using Docker').toBe(false);
  expect(loadedScripts.some((url) => /xterm-[^/]+\.js/.test(url)), 'xterm must load only after opening an actual terminal').toBe(false);
});

test('user reduced-motion preference disables global motion', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'Preference behavior is verified once on desktop.');
  await login(page);
  const result = await page.evaluate(() => {
    const preferences = window.RemoteePreferences?.get();
    if (!preferences || !window.RemoteePreferences) throw new Error('Preferences bridge is unavailable.');
    window.RemoteePreferences.preview({ ...preferences, reduceMotion: true }, false, 'playwright-reduced-motion');
    const target = document.querySelector<HTMLElement>('.nav-item');
    const style = target ? getComputedStyle(target) : null;
    const state = {
      attribute: document.documentElement.dataset.reduceMotion,
      transitionDuration: style?.transitionDuration ?? '',
      animationDuration: style?.animationDuration ?? '',
    };
    window.RemoteePreferences.preview(preferences, false, 'playwright-reduced-motion-restore');
    return state;
  });
  const maxDurationSeconds = (value: string) => Math.max(...value.split(',').map((part) => {
    const token = part.trim();
    const number = Number.parseFloat(token);
    if (!Number.isFinite(number)) return Number.POSITIVE_INFINITY;
    return token.endsWith('ms') ? number / 1000 : number;
  }));
  expect(result.attribute).toBe('true');
  expect(maxDurationSeconds(result.transitionDuration)).toBeLessThanOrEqual(0.001);
  expect(maxDurationSeconds(result.animationDuration)).toBeLessThanOrEqual(0.001);
});

test('shell keyboard and navigation interactions', async ({ page }) => {
  await login(page);

  const commandTrigger = page.locator('#command-palette-trigger');
  await commandTrigger.focus();
  await commandTrigger.click();
  await expect(page.locator('#command-palette-backdrop')).toBeVisible();
  await expect(page.locator('#command-palette-input')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#command-palette-backdrop')).toHaveCount(0);
  await expect(commandTrigger).toBeFocused();

  const themeToggle = page.locator('#theme-toggle');
  const initialThemeState = await themeToggle.getAttribute('aria-pressed');
  await themeToggle.click();
  await expect.poll(() => themeToggle.getAttribute('aria-pressed')).not.toBe(initialThemeState);
  await themeToggle.click();
  await expect.poll(() => themeToggle.getAttribute('aria-pressed')).toBe(initialThemeState);

  const filesLink = page.locator('a[data-screen="files"]:visible').first();
  await filesLink.click();
  await page.waitForURL('**/files');
  await page.goBack();
  await page.waitForURL('**/dashboard');
  await expect(page.locator('#screen-root')).toBeVisible();

  const viewport = page.viewportSize();
  if (viewport && viewport.width <= 600) {
    await expect(page.locator('.mobile-navigation .nav-item[data-screen]')).toHaveCount(4);
    const moreTrigger = page.locator('#mobile-more-trigger');
    await moreTrigger.click();
    await expect(page.locator('#mobile-more-panel')).toBeVisible();
    await expect(page.locator('#mobile-more-panel a, #mobile-more-panel button').first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('#mobile-more-panel')).toHaveCount(0);
    await expect(moreTrigger).toBeFocused();
  }
});
