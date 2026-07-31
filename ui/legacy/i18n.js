(() => {
  'use strict';

  const catalog = window.RemoteeI18nCatalog;
  if (!catalog) throw new Error('Remotee i18n catalog must load before i18n.js.');

  const languageStorageKey = 'remotee-language';
  const supportedLanguages = catalog.supportedLocales;
  const translatedAttributes = Object.freeze(['placeholder', 'title', 'aria-label']);
  const originalText = new WeakMap();
  const originalAttributes = new WeakMap();
  const pluralRules = new Map();
  const formatterCache = new Map();
  const catalogTextMaps = buildCatalogTextMaps();
  let currentLanguage = detectInitialLanguage();
  let translating = false;

  const legacyDynamicPatterns = Object.freeze([
    [/^(\d+) mới$/u, '$1 new'],
    [/^(\d+) lời mời$/u, '$1 requests'],
    [/^(\d+) đang hoạt động$/u, '$1 online'],
    [/^(\d+) đã chọn$/u, '$1 selected'],
    [/^(\d+) dòng · (.+)$/u, '$1 lines · $2'],
    [/^(\d+) lượt$/u, '$1 downloads'],
    [/^(\d+) giờ gần đây$/u, 'Last $1 hours'],
    [/^(\d+) ngày gần đây$/u, 'Last $1 days'],
    [/^Đang tải (.+)…$/u, 'Loading $1…'],
    [/^Tìm theo (.+)$/u, 'Search by $1'],
    [/^Ví dụ: (.+)$/u, 'Example: $1']
  ]);

  function normalizeLanguage(value) {
    const normalized = String(value || '').trim().toLowerCase().split('-')[0];
    return supportedLanguages.includes(normalized) ? normalized : 'vi';
  }

  function detectInitialLanguage() {
    try {
      const direct = normalizeLanguage(window.localStorage.getItem(languageStorageKey));
      if (window.localStorage.getItem(languageStorageKey) && supportedLanguages.includes(direct)) return direct;
      const settings = JSON.parse(window.localStorage.getItem('remotee-ui-settings') || '{}');
      if (supportedLanguages.includes(settings.language)) return settings.language;
    } catch (_) { /* Browser locale is the final startup fallback. */ }
    return normalizeLanguage(navigator.language);
  }

  function localeTag(language = currentLanguage) {
    return catalog.localeTags[normalizeLanguage(language)] || catalog.localeTags.vi;
  }

  function messageFor(key, language = currentLanguage, count) {
    const normalized = normalizeLanguage(language);
    const localeMessages = catalog.messages[normalized] || catalog.messages.vi;
    let value = localeMessages[key];
    if (value === undefined) value = catalog.messages.vi[key];
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const numericCount = Number(count);
      let category = 'other';
      if (Number.isFinite(numericCount)) {
        let rules = pluralRules.get(normalized);
        if (!rules) {
          rules = new Intl.PluralRules(localeTag(normalized));
          pluralRules.set(normalized, rules);
        }
        category = rules.select(numericCount);
      }
      value = value[category] ?? value.other ?? value.one;
    }
    return typeof value === 'string' ? value : undefined;
  }

  function interpolate(value, params = {}) {
    return String(value).replace(/\{\{\s*([\w.-]+)\s*\}\}/gu, (_, name) => {
      const replacement = params[name];
      return replacement === undefined || replacement === null ? '' : String(replacement);
    });
  }

  function t(key, params = {}, options = {}) {
    const count = params.count ?? options.count;
    const message = messageFor(key, options.language || currentLanguage, count);
    if (message !== undefined) return interpolate(message, params);
    if (options.defaultValue !== undefined) return interpolate(options.defaultValue, params);
    return String(key || '');
  }

  function compact(value) {
    return String(value || '').trim().replace(/\s+/gu, ' ');
  }

  function buildCatalogTextMaps() {
    const viToEn = new Map();
    const enToVi = new Map();
    const viMessages = catalog.messages.vi || {};
    const enMessages = catalog.messages.en || {};
    for (const key of Object.keys(viMessages)) {
      const vi = viMessages[key];
      const en = enMessages[key];
      if (typeof vi !== 'string' || typeof en !== 'string' || vi.includes('{{') || en.includes('{{')) continue;
      const normalizedVi = compact(vi);
      const normalizedEn = compact(en);
      if (normalizedVi && normalizedEn && normalizedVi !== normalizedEn) {
        if (!viToEn.has(normalizedVi)) viToEn.set(normalizedVi, normalizedEn);
        if (!enToVi.has(normalizedEn)) enToVi.set(normalizedEn, normalizedVi);
      }
    }
    for (const [vi, en] of Object.entries(catalog.legacy?.en || {})) {
      const normalizedVi = compact(vi);
      const normalizedEn = compact(en);
      if (normalizedVi && normalizedEn && normalizedVi !== normalizedEn) {
        viToEn.set(normalizedVi, normalizedEn);
        if (!enToVi.has(normalizedEn)) enToVi.set(normalizedEn, normalizedVi);
      }
    }
    return { viToEn, enToVi };
  }

  function preserveWhitespace(source, translated) {
    const leading = String(source).match(/^\s*/u)?.[0] || '';
    const trailing = String(source).match(/\s*$/u)?.[0] || '';
    return `${leading}${translated}${trailing}`;
  }

  function translateLegacy(value, language = currentLanguage) {
    const source = String(value ?? '');
    const normalizedLanguage = normalizeLanguage(language);
    const normalized = compact(source);
    if (!normalized) return source;
    if (normalizedLanguage === 'vi') {
      const direct = catalogTextMaps.enToVi.get(normalized);
      return direct ? preserveWhitespace(source, direct) : source;
    }
    const direct = catalogTextMaps.viToEn.get(normalized);
    if (direct) return preserveWhitespace(source, direct);
    for (const [pattern, replacement] of legacyDynamicPatterns) {
      if (pattern.test(normalized)) return preserveWhitespace(source, normalized.replace(pattern, replacement));
    }
    return source;
  }

  function formatter(kind, options = {}, language = currentLanguage) {
    const tag = localeTag(language);
    const cacheKey = `${kind}:${tag}:${JSON.stringify(options)}`;
    if (formatterCache.has(cacheKey)) return formatterCache.get(cacheKey);
    let instance;
    if (kind === 'date') instance = new Intl.DateTimeFormat(tag, options);
    else if (kind === 'number') instance = new Intl.NumberFormat(tag, options);
    else if (kind === 'relative') instance = new Intl.RelativeTimeFormat(tag, options);
    else if (kind === 'list') instance = new Intl.ListFormat(tag, options);
    else if (kind === 'collator') instance = new Intl.Collator(tag, options);
    formatterCache.set(cacheKey, instance);
    return instance;
  }

  function formatDate(value, options = { dateStyle: 'medium', timeStyle: 'short' }, language = currentLanguage) {
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? '–' : formatter('date', options, language).format(date);
  }

  function formatNumber(value, options = {}, language = currentLanguage) {
    return formatter('number', options, language).format(Number(value) || 0);
  }

  function formatList(values, options = { style: 'long', type: 'conjunction' }, language = currentLanguage) {
    return formatter('list', options, language).format((values || []).map(String));
  }

  function compare(left, right, options = { sensitivity: 'base' }, language = currentLanguage) {
    return formatter('collator', options, language).compare(String(left ?? ''), String(right ?? ''));
  }

  function formatRelativeTime(value, now = Date.now(), language = currentLanguage) {
    const time = value instanceof Date ? value.getTime() : new Date(value).getTime();
    if (!Number.isFinite(time)) return t('common.unknown', {}, { language });
    const deltaSeconds = Math.round((time - Number(now)) / 1000);
    const absolute = Math.abs(deltaSeconds);
    if (absolute < 45) return t('time.justNow', {}, { language });
    if (absolute < 3600) return formatter('relative', { numeric: 'always' }, language).format(Math.round(deltaSeconds / 60), 'minute');
    if (absolute < 86400) return formatter('relative', { numeric: 'always' }, language).format(Math.round(deltaSeconds / 3600), 'hour');
    if (absolute < 604800) return formatter('relative', { numeric: 'always' }, language).format(Math.round(deltaSeconds / 86400), 'day');
    return formatDate(time, { dateStyle: 'medium' }, language);
  }

  function parseParams(element) {
    const raw = element.getAttribute('data-i18n-params');
    if (!raw) return {};
    try {
      const value = JSON.parse(raw);
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch (_) { return {}; }
  }

  function elementParams(element) {
    const params = parseParams(element);
    if (element.hasAttribute('data-i18n-count')) params.count = Number(element.getAttribute('data-i18n-count'));
    return params;
  }

  function parseAttributeBindings(element) {
    return String(element.getAttribute('data-i18n-attrs') || '')
      .split(';')
      .map((entry) => entry.trim())
      .filter(Boolean)
      .map((entry) => {
        const separator = entry.indexOf(':');
        return separator > 0 ? [entry.slice(0, separator).trim(), entry.slice(separator + 1).trim()] : null;
      })
      .filter(Boolean);
  }

  function applyKeyedElement(element) {
    if (!(element instanceof Element) || element.closest('[data-i18n-ignore]')) return;
    const params = elementParams(element);
    const key = element.getAttribute('data-i18n');
    if (key) {
      const translated = t(key, params);
      if (element.textContent !== translated) element.textContent = translated;
    }
    for (const [attribute, attributeKey] of parseAttributeBindings(element)) {
      if (!attribute || !attributeKey) continue;
      const translated = t(attributeKey, params);
      if (element.getAttribute(attribute) !== translated) element.setAttribute(attribute, translated);
    }
  }

  function shouldSkipTextNode(node) {
    const parent = node.parentElement;
    if (!parent) return true;
    if (parent.closest('[data-i18n-ignore], [data-i18n]')) return true;
    return ['SCRIPT', 'STYLE', 'CODE', 'PRE', 'TEXTAREA'].includes(parent.tagName);
  }

  function translateTextNode(node) {
    if (shouldSkipTextNode(node)) return;
    const current = node.nodeValue || '';
    let source = originalText.get(node);
    if (currentLanguage === 'vi') {
      if (source === undefined) {
        originalText.set(node, current);
        return;
      }
      if (current === source) return;
      if (translateLegacy(source, 'en') === current) node.nodeValue = source;
      else originalText.set(node, current);
      return;
    }
    if (source === undefined || (current !== source && translateLegacy(source, 'en') !== current)) {
      source = current;
      originalText.set(node, source);
    }
    const translated = translateLegacy(source, 'en');
    if (translated !== current) node.nodeValue = translated;
  }

  function attributeSource(element, name, current) {
    let values = originalAttributes.get(element);
    if (!values) {
      values = new Map();
      originalAttributes.set(element, values);
    }
    let source = values.get(name);
    if (source === undefined || translateLegacy(source, 'en') !== current) {
      source = current;
      values.set(name, source);
    }
    return source;
  }

  function translateLegacyAttributes(element) {
    if (!(element instanceof Element) || element.closest('[data-i18n-ignore]')) return;
    const keyed = new Set(parseAttributeBindings(element).map(([name]) => name));
    const values = originalAttributes.get(element);
    for (const name of translatedAttributes) {
      if (keyed.has(name) || !element.hasAttribute(name)) continue;
      const current = element.getAttribute(name) || '';
      if (currentLanguage === 'vi') {
        let sources = values;
        if (!sources) {
          sources = new Map();
          originalAttributes.set(element, sources);
        }
        const source = sources.get(name);
        if (source === undefined) sources.set(name, current);
        else if (source !== current) {
          if (translateLegacy(source, 'en') === current) element.setAttribute(name, source);
          else sources.set(name, current);
        }
        continue;
      }
      const source = attributeSource(element, name, current);
      const translated = translateLegacy(source, 'en');
      if (translated !== current) element.setAttribute(name, translated);
    }
  }

  function syncLanguageSelectors(root = document) {
    const selectors = [];
    if (root instanceof Element && root.matches('[data-language-select]')) selectors.push(root);
    if (root.querySelectorAll) selectors.push(...root.querySelectorAll('[data-language-select]'));
    selectors.forEach((select) => { select.value = currentLanguage; });
  }

  function translate(root = document) {
    if (!root || translating) return;
    translating = true;
    try {
      document.documentElement.lang = currentLanguage;
      document.documentElement.dataset.language = currentLanguage;
      if (root instanceof Element) {
        applyKeyedElement(root);
        translateLegacyAttributes(root);
      }
      if (root.querySelectorAll) {
        root.querySelectorAll('[data-i18n], [data-i18n-attrs]').forEach(applyKeyedElement);
        root.querySelectorAll('*').forEach(translateLegacyAttributes);
      }
      const walker = document.createTreeWalker(
        root,
        NodeFilter.SHOW_TEXT,
        { acceptNode: (node) => shouldSkipTextNode(node) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT }
      );
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      nodes.forEach(translateTextNode);
      syncLanguageSelectors(root);
    } finally {
      translating = false;
    }
  }

  function syncDocumentLanguage() {
    document.documentElement.lang = currentLanguage;
    document.documentElement.dataset.language = currentLanguage;
  }

  function setLanguage(language, options = {}) {
    const next = normalizeLanguage(language);
    const changed = next !== currentLanguage;
    currentLanguage = next;
    syncDocumentLanguage();
    if (options.persist !== false) {
      try { window.localStorage.setItem(languageStorageKey, next); } catch (_) { /* Optional cache. */ }
    }
    if (changed) {
      window.requestAnimationFrame(() => translate(document));
    }
    if (changed && options.dispatch !== false) {
      document.dispatchEvent(new CustomEvent('remotee-language-change', {
        detail: { language: next, locale: localeTag(next) }
      }));
    }
    return next;
  }

  window.RemoteeI18n = Object.freeze({
    supportedLanguages,
    getLanguage: () => currentLanguage,
    getLocale: (language = currentLanguage) => localeTag(language),
    setLanguage,
    has: (key, language = currentLanguage) => messageFor(key, language) !== undefined,
    t,
    legacy: translateLegacy,
    translate,
    formatDate,
    formatNumber,
    formatList,
    formatRelativeTime,
    compare
  });

  const observer = new MutationObserver((records) => {
    if (translating) return;
    const roots = new Set();
    for (const record of records) {
      if (record.type === 'characterData') {
        if (record.target.parentElement) roots.add(record.target.parentElement);
        continue;
      }
      for (const node of record.addedNodes) {
        if (node instanceof Element) roots.add(node);
        else if (node.parentElement) roots.add(node.parentElement);
      }
    }
    for (const root of roots) translate(root);
  });
  if (document.documentElement) observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });

  syncDocumentLanguage();
  translate(document);
  window.dispatchEvent(new CustomEvent('remotee-i18n-ready', {
    detail: { language: currentLanguage, locale: localeTag(currentLanguage) }
  }));
})();
