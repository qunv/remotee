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
  if (cancelled && securityReauthReject) securityReauthReject(new Error('Đã huỷ xác minh mật khẩu.'));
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
    await api('/api/security/reauth', { method: 'POST', body: JSON.stringify({ password: $('#security-reauth-password').value }), _reauthRetried: true });
    const resolve = securityReauthResolve;
    closeSecurityReauth(false);
    resolve?.();
    toast('Đã xác minh danh tính.', 'success');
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
  const list = $('#security-session-list'); if (!list) return;
  const active = securitySessions.filter((item) => item.active);
  $('#security-active-session-count').textContent = String(active.length);
  list.innerHTML = securitySessions.length ? securitySessions.map((item) => `<article class="security-list-item ${item.current ? 'is-current' : ''}">
    <span class="security-list-icon">${securityDeviceIcon(item.deviceName)}</span><div class="security-list-copy"><div><strong>${escapeHtml(item.deviceName || 'Thiết bị không xác định')}</strong>${item.current ? '<span class="state-pill active-pill">Phiên hiện tại</span>' : item.active ? '<span class="state-pill active-pill">Đang hoạt động</span>' : '<span class="state-pill inactive-pill">Đã thu hồi</span>'}</div><small>${escapeHtml(item.ipAddress)} · Hoạt động ${escapeHtml(dateTime(item.lastSeenAt))}</small><small>Đăng nhập ${escapeHtml(dateTime(item.createdAt))} · Hết hạn ${escapeHtml(dateTime(item.expiresAt))}</small></div>${item.active && !item.current ? `<button class="button button-danger button-small" type="button" data-security-revoke-session="${escapeHtml(item.sessionId)}">Thu hồi</button>` : ''}
  </article>`).join('') : '<div class="security-empty">Không có phiên đăng nhập.</div>';
}

function renderSecurityNotifications() {
  const list=$('#security-notification-list'); if(!list) return;
  list.innerHTML=securityNotifications.length ? securityNotifications.map(item=>`<article class="security-list-item ${item.read?'':'is-unread'}"><span class="security-list-icon">!</span><div class="security-list-copy"><div><strong>${escapeHtml(item.title)}</strong>${item.read?'':'<span class="state-pill active-pill">Mới</span>'}</div><small>${escapeHtml(item.message)}</small><small>${escapeHtml(dateTime(item.createdAt))}</small></div></article>`).join('') : '<div class="security-empty">Chưa có cảnh báo đăng nhập mới.</div>';
}

function renderSecurityTokens() {
  const list=$('#security-token-list'); if(!list) return;
  const active=securityTokens.filter(item=>item.active); $('#security-active-token-count').textContent=String(active.length);
  list.innerHTML=securityTokens.length ? securityTokens.map(item=>`<article class="security-list-item"><span class="security-list-icon">⚿</span><div class="security-list-copy"><div><strong>${escapeHtml(item.name)}</strong>${item.active?'<span class="state-pill active-pill">Hoạt động</span>':'<span class="state-pill inactive-pill">Đã thu hồi</span>'}</div><small>${escapeHtml(item.tokenPrefix)}… · ${escapeHtml((item.scopes||[]).join(', '))}</small><small>Hết hạn ${escapeHtml(dateTime(item.expiresAt))}${item.lastUsedAt?` · Dùng gần nhất ${escapeHtml(dateTime(item.lastUsedAt))}`:''}</small></div>${item.active?`<button class="button button-danger button-small" type="button" data-security-revoke-token="${item.id}">Thu hồi</button>`:''}</article>`).join('') : '<div class="security-empty">Chưa có API token.</div>';
}

function renderSecurityAllowlist(currentIp='') {
  const list=$('#security-allowlist-list'); if(!list) return;
  $('#security-current-ip').textContent=`IP hiện tại: ${currentIp || 'không xác định'}`;
  if ($('#security-allowlist-count')) $('#security-allowlist-count').textContent=String(securityAllowlist.filter(item=>item.enabled).length);
  list.innerHTML=securityAllowlist.length ? securityAllowlist.map(item=>`<article class="security-list-item"><span class="security-list-icon">⌾</span><div class="security-list-copy"><div><strong>${escapeHtml(item.cidr)}</strong><span class="state-pill ${item.enabled?'active-pill':'inactive-pill'}">${item.enabled?'Đang áp dụng':'Tắt'}</span></div><small>${escapeHtml(item.label||'Không có nhãn')} · Tạo ${escapeHtml(dateTime(item.createdAt))}</small></div><button class="button button-danger button-small" type="button" data-security-delete-allowlist="${item.id}">Xoá</button></article>`).join('') : '<div class="security-empty">Allowlist đang trống. Admin được phép truy cập từ mọi IP.</div>';
}

function renderSecurityVault() {
  const list=$('#security-vault-list'); if(!list) return;
  list.innerHTML=securityVault.length ? securityVault.map(item=>`<article class="security-list-item"><span class="security-list-icon">◆</span><div class="security-list-copy"><div><strong>${escapeHtml(item.name)}</strong><span class="state-pill active-pill">Đã mã hoá</span></div><small>${escapeHtml(item.description||'Không có mô tả')}</small><small>Cập nhật ${escapeHtml(dateTime(item.updatedAt))} · ${escapeHtml(item.createdByName||'Admin')}</small></div><button class="button button-danger button-small" type="button" data-security-delete-secret="${item.id}">Xoá</button></article>`).join('') : '<div class="security-empty">Secrets Vault chưa có dữ liệu.</div>';
}

function renderSecurityAudit(data) {
  securityAuditIntegrity = data || null;
  const card=$('#security-audit-integrity');
  if(!card) return;
  const valid=Boolean(data.valid); $('#security-audit-state').textContent=valid?'Toàn vẹn':'Có dấu hiệu can thiệp';
  card.className=`security-integrity-card ${valid?'is-valid':'is-invalid'}`;
  card.innerHTML=`<span>${valid?'✓':'!'}</span><div><strong>${valid?'Chuỗi audit hợp lệ':'Phát hiện chuỗi audit không hợp lệ'}</strong><small>${Number(data.entryCount)||0} bản ghi · Head hash ${escapeHtml(String(data.headHash||'').slice(0,16))}…</small></div>`;
}

function securityPostureCheck(level, title, detail) {
  const icon = level === 'critical' ? '!' : level === 'warning' ? '!' : '✓';
  const stateLabel = level === 'critical' ? 'Critical' : level === 'warning' ? 'Review' : 'Healthy';
  return { level, title, detail, icon, stateLabel };
}

function securityPostureChecks() {
  const checks = [];
  const failed = new Set(securityLoadFailures);
  if (failed.size) {
    checks.push(securityPostureCheck('warning', `Không thể hoàn tất ${failed.size} kiểm tra`, `Không tải được: ${[...failed].join(', ')}.`));
  }

  if (!failed.has('Sessions')) {
    const activeSessions = securitySessions.filter((item) => item.active);
    const staleCutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const staleSessions = activeSessions.filter((item) => !item.current && new Date(item.lastSeenAt || 0).getTime() < staleCutoff);
    checks.push(staleSessions.length
      ? securityPostureCheck('warning', `${staleSessions.length} phiên lâu không hoạt động`, 'Review và thu hồi các thiết bị không còn được sử dụng.')
      : securityPostureCheck('healthy', 'Các phiên đăng nhập đang được kiểm soát', `${activeSessions.length} phiên còn hiệu lực.`));
  }

  if (!failed.has('API tokens')) {
    const activeTokens = securityTokens.filter((item) => item.active);
    const broadScopes = new Set(['docker:write', 'files:write', 'users:manage', 'settings:manage', 'security:manage']);
    const broadTokens = activeTokens.filter((item) => (item.scopes || []).some((scope) => broadScopes.has(scope)));
    checks.push(broadTokens.length
      ? securityPostureCheck('warning', `${broadTokens.length} token có write/manage scope`, 'Xác nhận token vẫn cần quyền rộng và thời hạn hiện tại.')
      : securityPostureCheck('healthy', 'API token tuân theo least privilege', `${activeTokens.length} token còn hiệu lực.`));
  }

  if (!failed.has('Login alerts')) {
    const unreadAlerts = securityNotifications.filter((item) => !item.read);
    checks.push(unreadAlerts.length
      ? securityPostureCheck('warning', `${unreadAlerts.length} cảnh báo đăng nhập chưa review`, 'Kiểm tra thiết bị, IP và thời điểm đăng nhập mới.')
      : securityPostureCheck('healthy', 'Không có login alert chưa xử lý', 'Các cảnh báo đăng nhập đã được review.'));
  }

  if (state.user?.role === 'admin') {
    if (!failed.has('IP allowlist')) {
      const enabledRules = securityAllowlist.filter((item) => item.enabled);
      checks.push(enabledRules.length
        ? securityPostureCheck('healthy', 'Admin IP allowlist đang hoạt động', `${enabledRules.length} CIDR rule đang được áp dụng.`)
        : securityPostureCheck('warning', 'Admin IP allowlist đang trống', 'Admin hiện có thể đăng nhập từ mọi địa chỉ mạng.'));
    }
    if (!failed.has('Audit integrity')) {
      checks.push(securityAuditIntegrity?.valid
        ? securityPostureCheck('healthy', 'Audit hash chain hợp lệ', `${Number(securityAuditIntegrity.entryCount) || 0} bản ghi đã được xác minh.`)
        : securityAuditIntegrity
          ? securityPostureCheck('critical', 'Audit hash chain không hợp lệ', 'Có dấu hiệu bản ghi audit bị thay đổi hoặc mất liên kết.')
          : securityPostureCheck('warning', 'Chưa xác minh audit hash chain', 'Chạy lại security check để xác nhận tính toàn vẹn.'));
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
  $('#security-posture-title').textContent = critical ? 'Phát hiện rủi ro nghiêm trọng' : warning ? 'Có mục cần review' : 'Không có phát hiện nghiêm trọng';
  $('#security-posture-summary').textContent = critical
    ? 'Một hoặc nhiều kiểm tra bảo mật không đạt và cần được xử lý ngay.'
    : warning
      ? 'Hệ thống vẫn hoạt động nhưng có chính sách hoặc access cần được xác nhận.'
      : 'Phiên đăng nhập, token và các kiểm tra quản trị đang ở trạng thái tốt.';
  $('#security-posture-critical').textContent = String(critical);
  $('#security-posture-warning').textContent = String(warning);
  $('#security-posture-checks').innerHTML = checks.map((item) => `<article class="security-posture-check ${item.level === 'healthy' ? '' : `is-${item.level}`}"><span class="security-posture-check-icon">${item.icon}</span><div class="security-posture-check-copy"><strong>${escapeHtml(item.title)}</strong><small>${escapeHtml(item.detail)}</small></div><span class="security-posture-check-state">${item.stateLabel}</span></article>`).join('');
}

async function loadSecurityCenter() {
  if (!isMounted('security')) return;
  const button = $('#security-refresh-center');
  const banner = $('#security-posture-banner');
  banner?.setAttribute('aria-busy', 'true');
  if (button) {
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
  }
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
    { label: 'Sessions', target: '#security-session-list', run: () => api('/api/security/sessions').then((data) => { securitySessions = data.items || []; renderSecuritySessions(); }) },
    { label: 'Login alerts', target: '#security-notification-list', run: () => api('/api/security/notifications').then((data) => { securityNotifications = data.items || []; renderSecurityNotifications(); }) },
    { label: 'API tokens', target: '#security-token-list', run: () => api('/api/security/tokens').then((data) => { securityTokens = data.items || []; renderSecurityTokens(); }) }
  ];
  if (admin) jobs.push(
    { label: 'IP allowlist', target: '#security-allowlist-list', run: () => api('/api/security/allowlist').then((data) => { securityAllowlist = data.items || []; renderSecurityAllowlist(data.currentIp); }) },
    { label: 'Secrets Vault', target: '#security-vault-list', run: () => api('/api/security/vault').then((data) => { securityVault = data.items || []; renderSecurityVault(); }) },
    { label: 'Audit integrity', target: '#security-audit-integrity', run: () => api('/api/security/audit-integrity').then(renderSecurityAudit) }
  );
  try {
    const results = await Promise.allSettled(jobs.map((job) => job.run()));
    results.forEach((result, index) => {
      if (result.status === 'fulfilled') return;
      const job = jobs[index];
      securityLoadFailures.push(job.label);
      const target = $(job.target);
      if (target) target.innerHTML = `<div class="security-empty is-error">Không thể tải ${escapeHtml(job.label)}.</div>`;
    });
    if (isMounted('security')) renderSecurityPosture();
  } finally {
    if (button?.isConnected) {
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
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
  $('#security-token-form').reset(); $('#security-token-expiry').value='30'; $('#security-token-result').classList.add('hidden');
  const scopes=[['read','Đọc chung'],['docker:read','Đọc Docker'],['files:read','Đọc tệp'],['security:read','Đọc Security'],['docker:write','Điều khiển Docker'],['files:write','Ghi tệp'],['users:manage','Quản lý user'],['settings:manage','Quản lý cài đặt'],['security:manage','Quản lý bảo mật'],['audit:read','Đọc audit']];
  $('#security-token-scopes').innerHTML=scopes.filter(([scope])=>state.user?.role==='admin'||!['users:manage','settings:manage','security:manage','audit:read'].includes(scope)).map(([scope,label],i)=>`<label><input type="checkbox" value="${scope}" ${i===0?'checked':''}><span><strong>${label}</strong><small>${scope}</small></span></label>`).join('');
  $('#security-token-modal').classList.remove('hidden'); $('#security-token-name').focus();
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
async function submitSecurityToken(event){event.preventDefault();const scopes=$$('#security-token-scopes input:checked').map(x=>x.value);try{const d=await api('/api/security/tokens',{method:'POST',body:JSON.stringify({name:$('#security-token-name').value.trim(),expiresInDays:Number($('#security-token-expiry').value),scopes})});$('#security-token-raw').value=d.rawToken;$('#security-token-result').classList.remove('hidden');$('#security-token-submit').textContent='Tạo token khác';await loadSecurityCenter();toast('Đã tạo API token. Hãy sao chép ngay.','success');}catch(e){toast(e.message);}}
async function submitSecurityAllowlist(event){event.preventDefault();try{await api('/api/security/allowlist',{method:'POST',body:JSON.stringify({cidr:$('#security-allowlist-cidr').value.trim(),label:$('#security-allowlist-label').value.trim()})});closeSecurityModal('security-allowlist-modal');await loadSecurityCenter();toast('Đã thêm CIDR.','success');}catch(e){toast(e.message);}}
async function submitSecurityVault(event){event.preventDefault();try{await api('/api/security/vault',{method:'POST',body:JSON.stringify({name:$('#security-vault-name').value.trim(),description:$('#security-vault-description').value.trim(),secret:$('#security-vault-secret').value})});closeSecurityModal('security-vault-modal');event.target.reset();await loadSecurityCenter();toast('Secret đã được mã hoá và lưu.','success');}catch(e){toast(e.message);}}
