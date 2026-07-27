/* Remotee Security Center domain. Loaded after app.js. */

let securityLoadFailures = [];
let securityReauthPreviousFocus = null;
let securityModalPreviousFocus = null;

function requestSecurityReauthentication() {
  if (securityReauthResolve) return new Promise((resolve, reject) => {
    const previousResolve = securityReauthResolve;
    const previousReject = securityReauthReject;
    securityReauthResolve = () => { previousResolve(); resolve(); };
    securityReauthReject = (error) => { previousReject?.(error); reject(error); };
  });
  securityReauthPreviousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  $('#security-reauth-password').value = '';
  $('#security-reauth-modal').classList.remove('hidden');
  setTimeout(() => $('#security-reauth-password')?.focus(), 20);
  return new Promise((resolve, reject) => {
    securityReauthResolve = resolve;
    securityReauthReject = reject;
  });
}

function closeSecurityReauth(cancelled = true) {
  $('#security-reauth-modal')?.classList.add('hidden');
  if (cancelled && securityReauthReject) securityReauthReject(new Error(tr('security.cancelReauth')));
  securityReauthResolve = null;
  securityReauthReject = null;
  const previousFocus = securityReauthPreviousFocus;
  securityReauthPreviousFocus = null;
  if (previousFocus?.isConnected) previousFocus.focus();
}

async function submitSecurityReauth(event) {
  event.preventDefault();
  const button = $('#security-reauth-submit');
  button.disabled = true;
  try {
    await api('/api/security/reauth', {
      method: 'POST',
      body: JSON.stringify({ password: $('#security-reauth-password').value }),
      _reauthRetried: true
    });
    const resolve = securityReauthResolve;
    closeSecurityReauth(false);
    resolve?.();
    toast(tr('security.reauthSuccess'), 'success');
  } catch (error) {
    toast(error.message);
    $('#security-reauth-password').select();
  } finally { button.disabled = false; }
}

function securityDeviceIcon(name = '') {
  const value = String(name).toLowerCase();
  return value.includes('mobile') || value.includes('android') || value.includes('iphone') ? '▯' : value.includes('tablet') ? '▭' : '▰';
}

function renderSecuritySessions() {
  const list = $('#security-session-list');
  if (!list) return;
  const active = securitySessions.filter((item) => item.active);
  $('#security-active-session-count').textContent = String(active.length);
  list.innerHTML = securitySessions.length ? securitySessions.map((item) => {
    const stateLabel = item.current ? tr('security.currentSession') : item.active ? tr('security.activeState') : tr('security.revokedState');
    const stateClass = item.active ? 'active-pill' : 'inactive-pill';
    return `<article class="security-list-item ${item.current ? 'is-current' : ''}">
      <span class="security-list-icon">${securityDeviceIcon(item.deviceName)}</span>
      <div class="security-list-copy"><div><strong>${escapeHtml(item.deviceName || tr('security.unknownDevice'))}</strong><span class="state-pill ${stateClass}">${escapeHtml(stateLabel)}</span></div>
      <small>${escapeHtml(item.ipAddress)} · ${escapeHtml(tr('security.activityAt', { time: dateTime(item.lastSeenAt) }))}</small>
      <small>${escapeHtml(tr('security.signedInExpires', { created: dateTime(item.createdAt), expires: dateTime(item.expiresAt) }))}</small></div>
      ${item.active && !item.current ? `<button class="button button-danger button-small" type="button" data-security-revoke-session="${escapeHtml(item.sessionId)}">${escapeHtml(tr('security.revoke'))}</button>` : ''}
    </article>`;
  }).join('') : `<div class="security-empty">${escapeHtml(tr('security.noSessions'))}</div>`;
}

function renderSecurityNotifications() {
  const list = $('#security-notification-list');
  if (!list) return;
  list.innerHTML = securityNotifications.length ? securityNotifications.map((item) => `<article class="security-list-item ${item.read ? '' : 'is-unread'}"><span class="security-list-icon">!</span><div class="security-list-copy"><div><strong>${escapeHtml(item.title)}</strong>${item.read ? '' : `<span class="state-pill active-pill">${escapeHtml(tr('security.newState'))}</span>`}</div><small>${escapeHtml(item.message)}</small><small>${escapeHtml(dateTime(item.createdAt))}</small></div></article>`).join('') : `<div class="security-empty">${escapeHtml(tr('security.noLoginAlerts'))}</div>`;
}

function renderSecurityTokens() {
  const list = $('#security-token-list');
  if (!list) return;
  const active = securityTokens.filter((item) => item.active);
  $('#security-active-token-count').textContent = String(active.length);
  list.innerHTML = securityTokens.length ? securityTokens.map((item) => {
    const scopes = window.RemoteeI18n?.formatList(item.scopes || [], { style: 'short', type: 'conjunction' }) || (item.scopes || []).join(', ');
    const lastUsed = item.lastUsedAt ? ` · ${tr('security.lastUsed', { time: dateTime(item.lastUsedAt) })}` : '';
    return `<article class="security-list-item"><span class="security-list-icon">⚿</span><div class="security-list-copy"><div><strong>${escapeHtml(item.name)}</strong><span class="state-pill ${item.active ? 'active-pill' : 'inactive-pill'}">${escapeHtml(tr(item.active ? 'security.activeState' : 'security.revokedState'))}</span></div><small>${escapeHtml(tr('security.tokenPrefixScopes', { prefix: item.tokenPrefix, scopes }))}</small><small>${escapeHtml(tr('security.expires', { time: dateTime(item.expiresAt) }))}${escapeHtml(lastUsed)}</small></div>${item.active ? `<button class="button button-danger button-small" type="button" data-security-revoke-token="${item.id}">${escapeHtml(tr('security.revoke'))}</button>` : ''}</article>`;
  }).join('') : `<div class="security-empty">${escapeHtml(tr('security.noTokens'))}</div>`;
}

function renderSecurityAllowlist(currentIp = '') {
  const list = $('#security-allowlist-list');
  if (!list) return;
  $('#security-current-ip').dataset.currentIp = currentIp || '';
  $('#security-current-ip').textContent = tr('security.currentIp', { ip: currentIp || tr('security.unknownIp') });
  if ($('#security-allowlist-count')) $('#security-allowlist-count').textContent = String(securityAllowlist.filter((item) => item.enabled).length);
  list.innerHTML = securityAllowlist.length ? securityAllowlist.map((item) => `<article class="security-list-item"><span class="security-list-icon">⌾</span><div class="security-list-copy"><div><strong>${escapeHtml(item.cidr)}</strong><span class="state-pill ${item.enabled ? 'active-pill' : 'inactive-pill'}">${escapeHtml(tr(item.enabled ? 'security.enabled' : 'security.disabled'))}</span></div><small>${escapeHtml(item.label || tr('security.noLabel'))} · ${escapeHtml(tr('security.createdAt', { time: dateTime(item.createdAt) }))}</small></div><button class="button button-danger button-small" type="button" data-security-delete-allowlist="${item.id}">${escapeHtml(tr('common.delete'))}</button></article>`).join('') : `<div class="security-empty">${escapeHtml(tr('security.emptyAllowlist'))}</div>`;
}

function renderSecurityVault() {
  const list = $('#security-vault-list');
  if (!list) return;
  list.innerHTML = securityVault.length ? securityVault.map((item) => `<article class="security-list-item"><span class="security-list-icon">◆</span><div class="security-list-copy"><div><strong>${escapeHtml(item.name)}</strong><span class="state-pill active-pill">${escapeHtml(tr('security.encrypted'))}</span></div><small>${escapeHtml(item.description || tr('security.noDescription'))}</small><small>${escapeHtml(tr('security.updatedBy', { time: dateTime(item.updatedAt), actor: item.createdByName || 'Admin' }))}</small></div><button class="button button-danger button-small" type="button" data-security-delete-secret="${item.id}">${escapeHtml(tr('common.delete'))}</button></article>`).join('') : `<div class="security-empty">${escapeHtml(tr('security.emptyVault'))}</div>`;
}

function renderSecurityAudit(data) {
  securityAuditIntegrity = data || null;
  const card = $('#security-audit-integrity');
  if (!card) return;
  const valid = Boolean(data.valid);
  $('#security-audit-state').textContent = tr(valid ? 'security.auditValid' : 'security.auditInvalid');
  card.className = `security-integrity-card ${valid ? 'is-valid' : 'is-invalid'}`;
  card.innerHTML = `<span>${valid ? '✓' : '!'}</span><div><strong>${escapeHtml(tr(valid ? 'security.auditChainValid' : 'security.auditChainInvalid'))}</strong><small>${escapeHtml(tr('security.auditRecords', { count: Number(data.entryCount) || 0, hash: String(data.headHash || '').slice(0, 16) }))}</small></div>`;
}

function securityPostureCheck(level, title, detail) {
  const icon = level === 'healthy' ? '✓' : '!';
  const stateLabel = level === 'critical' ? tr('dashboard.critical') : level === 'warning' ? tr('security.review') : tr('security.healthy');
  return { level, title, detail, icon, stateLabel };
}

function securityFailureLabel(id) {
  return ({ sessions: 'security.activeSessions', alerts: 'security.loginAlerts', tokens: 'security.apiTokens', allowlist: 'security.ipAllowlist', vault: 'security.vault', audit: 'security.auditIntegrity' })[id] || 'common.unknown';
}

function securityPostureChecks() {
  const checks = [];
  const failed = new Set(securityLoadFailures);
  if (failed.size) {
    const labels = [...failed].map((id) => tr(securityFailureLabel(id)));
    const items = window.RemoteeI18n?.formatList(labels, { style: 'long', type: 'conjunction' }) || labels.join(', ');
    checks.push(securityPostureCheck('warning', tr('security.loadIncomplete', { count: failed.size }), tr('security.loadFailedDetail', { items })));
  }
  if (!failed.has('sessions')) {
    const activeSessions = securitySessions.filter((item) => item.active);
    const staleCutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const staleSessions = activeSessions.filter((item) => !item.current && new Date(item.lastSeenAt || 0).getTime() < staleCutoff);
    checks.push(staleSessions.length
      ? securityPostureCheck('warning', tr('security.staleSessions', { count: staleSessions.length }), tr('security.staleSessionsDetail'))
      : securityPostureCheck('healthy', tr('security.sessionsControlled'), tr('security.activeSessionCount', { count: activeSessions.length })));
  }
  if (!failed.has('tokens')) {
    const activeTokens = securityTokens.filter((item) => item.active);
    const broadScopes = new Set(['docker:write', 'files:write', 'users:manage', 'settings:manage', 'security:manage']);
    const broadTokens = activeTokens.filter((item) => (item.scopes || []).some((scope) => broadScopes.has(scope)));
    checks.push(broadTokens.length
      ? securityPostureCheck('warning', tr('security.broadTokens', { count: broadTokens.length }), tr('security.broadTokensDetail'))
      : securityPostureCheck('healthy', tr('security.leastPrivilege'), tr('security.activeTokenCount', { count: activeTokens.length })));
  }
  if (!failed.has('alerts')) {
    const unreadAlerts = securityNotifications.filter((item) => !item.read);
    checks.push(unreadAlerts.length
      ? securityPostureCheck('warning', tr('security.unreadAlerts', { count: unreadAlerts.length }), tr('security.unreadAlertsDetail'))
      : securityPostureCheck('healthy', tr('security.alertsReviewed'), tr('security.alertsReviewedDetail')));
  }
  if (state.user?.role === 'admin') {
    if (!failed.has('allowlist')) {
      const enabledRules = securityAllowlist.filter((item) => item.enabled);
      checks.push(enabledRules.length
        ? securityPostureCheck('healthy', tr('security.allowlistActive'), tr('security.cidrRuleCount', { count: enabledRules.length }))
        : securityPostureCheck('warning', tr('security.allowlistEmptyWarning'), tr('security.allowlistEmptyDetail')));
    }
    if (!failed.has('audit')) {
      checks.push(securityAuditIntegrity?.valid
        ? securityPostureCheck('healthy', tr('security.auditVerified'), tr('security.auditVerifiedDetail', { count: Number(securityAuditIntegrity.entryCount) || 0 }))
        : securityAuditIntegrity
          ? securityPostureCheck('critical', tr('security.auditCompromised'), tr('security.auditCompromisedDetail'))
          : securityPostureCheck('warning', tr('security.auditNotVerified'), tr('security.auditNotVerifiedDetail')));
    }
  }
  return checks;
}

function renderSecurityPosture() {
  if (!isMounted('security')) return;
  const checks = securityPostureChecks();
  const critical = checks.filter((item) => item.level === 'critical').length;
  const warning = checks.filter((item) => item.level === 'warning').length;
  const banner = $('#security-posture-banner');
  banner.classList.toggle('is-critical', critical > 0);
  banner.classList.toggle('is-warning', critical === 0 && warning > 0);
  $('#security-posture-icon').textContent = critical ? '!' : warning ? '!' : '✓';
  $('#security-posture-title').textContent = tr(critical ? 'security.criticalRisk' : warning ? 'security.reviewItems' : 'security.noCriticalFindings');
  $('#security-posture-summary').textContent = tr(critical ? 'security.criticalSummary' : warning ? 'security.reviewSummary' : 'security.healthySummary');
  $('#security-posture-critical').textContent = String(critical);
  $('#security-posture-warning').textContent = String(warning);
  $('#security-posture-checks').innerHTML = checks.map((item) => `<article class="security-posture-check ${item.level === 'healthy' ? '' : `is-${item.level}`}"><span class="security-posture-check-icon">${item.icon}</span><div class="security-posture-check-copy"><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.detail)}</small></div><span class="security-posture-check-state">${escapeHtml(item.stateLabel)}</span></article>`).join('');
}

async function loadSecurityCenter() {
  if (!isMounted('security')) return;
  const button = $('#security-refresh-center');
  const banner = $('#security-posture-banner');
  banner?.setAttribute('aria-busy', 'true');
  if (button) { button.disabled = true; button.setAttribute('aria-busy', 'true'); }
  const admin = state.user?.role === 'admin';
  securityAuditIntegrity = null;
  securityLoadFailures = [];
  securitySessions = [];
  securityNotifications = [];
  securityTokens = [];
  securityAllowlist = [];
  securityVault = [];
  if ($('#security-active-session-count')) $('#security-active-session-count').textContent = '–';
  if ($('#security-active-token-count')) $('#security-active-token-count').textContent = '–';
  if ($('#security-allowlist-count')) $('#security-allowlist-count').textContent = '–';
  const jobs = [
    { id: 'sessions', target: '#security-session-list', run: () => api('/api/security/sessions').then((data) => { securitySessions = data.items || []; renderSecuritySessions(); }) },
    { id: 'alerts', target: '#security-notification-list', run: () => api('/api/security/notifications').then((data) => { securityNotifications = data.items || []; renderSecurityNotifications(); }) },
    { id: 'tokens', target: '#security-token-list', run: () => api('/api/security/tokens').then((data) => { securityTokens = data.items || []; renderSecurityTokens(); }) }
  ];
  if (admin) jobs.push(
    { id: 'allowlist', target: '#security-allowlist-list', run: () => api('/api/security/allowlist').then((data) => { securityAllowlist = data.items || []; renderSecurityAllowlist(data.currentIp); }) },
    { id: 'vault', target: '#security-vault-list', run: () => api('/api/security/vault').then((data) => { securityVault = data.items || []; renderSecurityVault(); }) },
    { id: 'audit', target: '#security-audit-integrity', run: () => api('/api/security/audit-integrity').then(renderSecurityAudit) }
  );
  try {
    const results = await Promise.allSettled(jobs.map((job) => job.run()));
    results.forEach((result, index) => {
      if (result.status === 'fulfilled') return;
      const job = jobs[index];
      securityLoadFailures.push(job.id);
      const target = $(job.target);
      if (target) target.innerHTML = `<div class="security-empty is-error">${escapeHtml(tr('security.cannotLoad', { label: tr(securityFailureLabel(job.id)) }))}</div>`;
    });
    if (isMounted('security')) renderSecurityPosture();
  } finally {
    if (button?.isConnected) { button.disabled = false; button.removeAttribute('aria-busy'); }
    if (banner?.isConnected) banner.setAttribute('aria-busy', 'false');
  }
}

function rememberSecurityModalFocus() {
  if (!securityModalPreviousFocus) securityModalPreviousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
}

function restoreSecurityModalFocus() {
  const previousFocus = securityModalPreviousFocus;
  securityModalPreviousFocus = null;
  if (previousFocus?.isConnected) previousFocus.focus();
  else $('#screen-root')?.focus();
}

function openSecurityTokenForm() {
  rememberSecurityModalFocus();
  $('#security-token-form').reset();
  $('#security-token-expiry').value = '30';
  $('#security-token-result').classList.add('hidden');
  const scopes = [
    ['read', 'security.scopeRead'], ['docker:read', 'security.scopeDockerRead'], ['files:read', 'security.scopeFilesRead'], ['security:read', 'security.scopeSecurityRead'],
    ['docker:write', 'security.scopeDockerWrite'], ['files:write', 'security.scopeFilesWrite'], ['users:manage', 'security.scopeUsersManage'], ['settings:manage', 'security.scopeSettingsManage'], ['security:manage', 'security.scopeSecurityManage'], ['audit:read', 'security.scopeAuditRead']
  ];
  $('#security-token-scopes').innerHTML = scopes.filter(([scope]) => state.user?.role === 'admin' || !['users:manage', 'settings:manage', 'security:manage', 'audit:read'].includes(scope)).map(([scope, labelKey], index) => `<label><input type="checkbox" value="${scope}" ${index === 0 ? 'checked' : ''}><span><strong>${escapeHtml(tr(labelKey))}</strong><small>${scope}</small></span></label>`).join('');
  $('#security-token-modal').classList.remove('hidden');
  $('#security-token-name').focus();
}

function openSecurityAllowlistForm() {
  rememberSecurityModalFocus();
  $('#security-allowlist-form').reset();
  $('#security-allowlist-modal').classList.remove('hidden');
  $('#security-allowlist-cidr').focus();
}

function openSecurityVaultForm() {
  rememberSecurityModalFocus();
  $('#security-vault-form').reset();
  $('#security-vault-modal').classList.remove('hidden');
  $('#security-vault-name').focus();
}

function closeSecurityModal(id) {
  $(`#${id}`)?.classList.add('hidden');
  restoreSecurityModalFocus();
}

async function submitSecurityToken(event) {
  event.preventDefault();
  const scopes = $$('#security-token-scopes input:checked').map((input) => input.value);
  try {
    const data = await api('/api/security/tokens', { method: 'POST', body: JSON.stringify({ name: $('#security-token-name').value.trim(), expiresInDays: Number($('#security-token-expiry').value), scopes }) });
    $('#security-token-raw').value = data.rawToken;
    $('#security-token-result').classList.remove('hidden');
    $('#security-token-submit').textContent = tr('security.createAnotherToken');
    await loadSecurityCenter();
    toast(tr('security.tokenCreated'), 'success');
  } catch (error) { toast(error.message); }
}

async function submitSecurityAllowlist(event) {
  event.preventDefault();
  try {
    await api('/api/security/allowlist', { method: 'POST', body: JSON.stringify({ cidr: $('#security-allowlist-cidr').value.trim(), label: $('#security-allowlist-label').value.trim() }) });
    closeSecurityModal('security-allowlist-modal');
    await loadSecurityCenter();
    toast(tr('security.cidrAdded'), 'success');
  } catch (error) { toast(error.message); }
}

async function submitSecurityVault(event) {
  event.preventDefault();
  try {
    await api('/api/security/vault', { method: 'POST', body: JSON.stringify({ name: $('#security-vault-name').value.trim(), description: $('#security-vault-description').value.trim(), secret: $('#security-vault-secret').value }) });
    closeSecurityModal('security-vault-modal');
    event.target.reset();
    await loadSecurityCenter();
    toast(tr('security.secretSaved'), 'success');
  } catch (error) { toast(error.message); }
}
