/* Remotee Audit workspace domain. Loaded after app.js. */

let auditDetailPreviousFocus = null;

function auditCategory(action = '') {
  const value = String(action).toLowerCase();
  if (/(docker|stack|container|image|deploy|restart|rebuild|compose)/.test(value)) return 'infrastructure';
  if (/(user|site|role|session|token|security|allowlist|vault|password|auth|login)/.test(value)) return 'access';
  if (/(file|folder|share|upload|archive|drive|trash)/.test(value)) return 'storage';
  return 'system';
}

function auditCategoryLabel(category) {
  return tr(({
    infrastructure: 'audit.infrastructure',
    access: 'audit.accessSecurity',
    storage: 'audit.storage',
    system: 'audit.system'
  })[category] || 'audit.system');
}

function filteredAuditEvents() {
  const query = ($('#audit-search')?.value || '').trim().toLocaleLowerCase(currentLocale());
  const category = $('#audit-category-filter')?.value || 'all';
  const actor = $('#audit-actor-filter')?.value || 'all';
  return state.auditEvents.filter((event) => {
    const matchesQuery = !query || [event.actor, event.action, event.target, JSON.stringify(event.details || {})]
      .some((value) => String(value || '').toLocaleLowerCase(currentLocale()).includes(query));
    return matchesQuery && (category === 'all' || auditCategory(event.action) === category) && (actor === 'all' || event.actor === actor);
  });
}

function renderAudit() {
  if (!isMounted('activity')) return;
  const events = filteredAuditEvents();
  const categories = new Set(state.auditEvents.map((event) => auditCategory(event.action)));
  $('#audit-count').textContent = String(state.auditEvents.length);
  $('#audit-visible-count').textContent = String(events.length);
  $('#audit-actor-count').textContent = String(new Set(state.auditEvents.map((event) => event.actor)).size);
  $('#audit-category-count').textContent = String(categories.size);
  $('#audit-table-body').innerHTML = events.length ? events.map((event) => {
    const category = auditCategory(event.action);
    return `<tr><td>${escapeHtml(dateTime(event.createdAt))}</td><td>${escapeHtml(event.actor)}</td><td><span class="audit-category ${category}">${escapeHtml(auditCategoryLabel(category))}</span></td><td><span class="audit-table-action">${escapeHtml(event.action)}</span></td><td><span class="audit-target" title="${escapeHtml(event.target)}">${escapeHtml(event.target)}</span></td><td><button class="audit-open-button" type="button" data-audit-event-id="${event.id}">${escapeHtml(tr('common.inspect'))}</button></td></tr>`;
  }).join('') : `<tr><td colspan="6" class="empty-state">${escapeHtml(tr('audit.noMatches'))}</td></tr>`;
}

function closeAuditDetail() {
  $('#audit-detail-backdrop')?.classList.remove('is-open');
  const drawer = $('#audit-detail-drawer');
  drawer?.classList.remove('is-open');
  drawer?.setAttribute('aria-hidden', 'true');
  const previousFocus = auditDetailPreviousFocus;
  auditDetailPreviousFocus = null;
  if (previousFocus?.isConnected) previousFocus.focus();
  else $('#screen-root')?.focus();
}

function openAuditDetail(id) {
  const event = state.auditEvents.find((item) => Number(item.id) === Number(id));
  if (!event || !isMounted('activity')) return;
  auditDetailPreviousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const category = auditCategory(event.action);
  $('#audit-detail-title').textContent = event.action;
  $('#audit-detail-metadata').innerHTML = [
    [tr('audit.actor'), event.actor],
    [tr('audit.category'), auditCategoryLabel(category)],
    [tr('audit.target'), event.target],
    [tr('audit.createdAt'), dateTime(event.createdAt)],
    [tr('audit.eventId'), String(event.id)]
  ].map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value || '–')}</dd></div>`).join('');
  $('#audit-detail-json').textContent = JSON.stringify(event.details || {}, null, 2);
  $('#audit-detail-drawer').dataset.auditEventId = String(event.id);
  $('#audit-detail-backdrop').classList.add('is-open');
  $('#audit-detail-drawer').classList.add('is-open');
  $('#audit-detail-drawer').setAttribute('aria-hidden', 'false');
  window.setTimeout(() => $('#audit-detail-close')?.focus(), 0);
}

async function loadAudit() {
  const button = $('#audit-refresh-button');
  const panel = $('#audit-table-body')?.closest('.audit-table-panel');
  panel?.setAttribute('aria-busy', 'true');
  if (button) {
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
  }
  try {
    const data = await api('/api/audit');
    if (!isMounted('activity')) return;
    state.auditEvents = data.items || [];
    const actorFilter = $('#audit-actor-filter');
    const selected = actorFilter?.value || 'all';
    const actors = [...new Set(state.auditEvents.map((event) => event.actor))].sort((left, right) => window.RemoteeI18n?.compare(left, right) || 0);
    if (actorFilter) {
      actorFilter.innerHTML = `<option value="all">${escapeHtml(tr('audit.allActors'))}</option>` + actors.map((actor) => `<option value="${escapeHtml(actor)}">${escapeHtml(actor)}</option>`).join('');
      actorFilter.value = actors.includes(selected) ? selected : 'all';
    }
    renderAudit();
  } catch (error) {
    if (isMounted('activity')) {
      state.auditEvents = [];
      $('#audit-count').textContent = '–';
      $('#audit-visible-count').textContent = '–';
      $('#audit-actor-count').textContent = '–';
      $('#audit-category-count').textContent = '–';
      $('#audit-table-body').innerHTML = `<tr><td colspan="6" class="empty-state is-error">${escapeHtml(error.message || tr('audit.cannotRead'))}</td></tr>`;
    }
    throw error;
  } finally {
    if (button?.isConnected) {
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
    if (panel?.isConnected) panel.setAttribute('aria-busy', 'false');
  }
}
