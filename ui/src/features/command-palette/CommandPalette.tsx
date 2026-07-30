import { useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Box,
  Command,
  File,
  Folder,
  History,
  MessageSquare,
  Play,
  RefreshCw,
  Search,
  Share2,
  Square,
  SunMoon,
  User,
} from 'lucide-react';
import { commandPaletteKeys } from './command-palette-api';
import { commandPaletteLanguage, groupCommandResults, type CommandPaletteIcon, type CommandPaletteResult } from './command-palette-model';
import { useCommandPalette } from './hooks/useCommandPalette';
import './command-palette.css';

export function CommandPalette({ open, initialValue, onOpen, onClose }: {
  open: boolean;
  initialValue: string;
  onOpen: (initialValue?: string) => void;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [language, setLanguage] = useState<'vi' | 'en'>(commandPaletteLanguage);
  const [activeIndex, setActiveIndex] = useState(0);
  const [confirming, setConfirming] = useState<CommandPaletteResult | null>(null);
  const [executing, setExecuting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const resultRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const previousFocus = useRef<HTMLElement | null>(null);
  const { results, loading, error, copy } = useCommandPalette(open, debouncedQuery, language);
  const groups = useMemo(() => groupCommandResults(results), [results]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const syncLanguage = () => setLanguage(commandPaletteLanguage());
    document.addEventListener('remotee-language-change', syncLanguage);
    return () => document.removeEventListener('remotee-language-change', syncLanguage);
  }, []);

  useEffect(() => {
    if (!open) return;
    setLanguage(commandPaletteLanguage());
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setQuery(initialValue);
    setDebouncedQuery(initialValue);
    setActiveIndex(0);
    setConfirming(null);
    document.body.classList.add('command-palette-open');
    window.requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => {
      document.body.classList.remove('command-palette-open');
      window.requestAnimationFrame(() => previousFocus.current?.isConnected && previousFocus.current.focus({ preventScroll: true }));
    };
  }, [initialValue, open]);

  useEffect(() => {
    setActiveIndex(0);
    setConfirming(null);
  }, [debouncedQuery]);

  useEffect(() => {
    if (!results.length) setActiveIndex(0);
    else setActiveIndex((current) => Math.min(current, results.length - 1));
  }, [results.length]);

  useEffect(() => {
    resultRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  useEffect(() => {
    window.RemoteeCommandPalette = {
      open: (value = '') => onOpen(value),
      close: onClose,
      clearCache: () => queryClient.removeQueries({ queryKey: commandPaletteKeys.root }),
    };
    return () => { delete window.RemoteeCommandPalette; };
  }, [onClose, onOpen, queryClient]);

  const execute = async (result: CommandPaletteResult | null) => {
    if (!result || executing) return;
    if (result.confirm && confirming?.id !== result.id) {
      setConfirming(result);
      return;
    }
    setExecuting(true);
    try {
      const completed = await result.action();
      if (completed !== false) onClose();
    } catch (actionError) {
      window.RemoteeCommandBridge?.toast?.(actionError instanceof Error ? actionError.message : copy.failed, 'error');
    } finally {
      setExecuting(false);
    }
  };

  useEffect(() => {
    const handleKeydown = (event: KeyboardEvent) => {
      const shortcut = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k';
      if (shortcut) {
        event.preventDefault();
        open ? onClose() : onOpen();
        return;
      }
      if (!open) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        if (confirming) setConfirming(null);
        else onClose();
        return;
      }
      if (event.key === 'ArrowDown' && !confirming) {
        event.preventDefault();
        if (results.length) setActiveIndex((current) => (current + 1) % results.length);
        return;
      }
      if (event.key === 'ArrowUp' && !confirming) {
        event.preventDefault();
        if (results.length) setActiveIndex((current) => (current - 1 + results.length) % results.length);
        return;
      }
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        void execute(confirming ?? results[activeIndex] ?? null);
        return;
      }
      if (event.key === 'Tab') {
        const dialog = dialogRef.current;
        if (!dialog) return;
        const focusable = [...dialog.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])')]
          .filter((element) => element.offsetParent !== null);
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable.at(-1)!;
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', handleKeydown, true);
    return () => document.removeEventListener('keydown', handleKeydown, true);
  }, [activeIndex, confirming, copy.failed, executing, onClose, onOpen, open, results]);

  if (!open) return null;

  return (
    <div id="command-palette-backdrop" className="command-palette-backdrop" role="presentation" data-i18n-ignore="true" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section ref={dialogRef} className="command-palette" role="dialog" aria-modal="true" aria-labelledby={confirming ? 'command-palette-confirm-title' : 'command-palette-title'}>
        <header className="command-palette-search">
          <span aria-hidden="true"><Search /></span>
          <input
            ref={inputRef}
            id="command-palette-input"
            type="search"
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={copy.placeholder}
            aria-label={copy.placeholder}
          />
          <button id="command-palette-close" type="button" aria-label={copy.closeAriaLabel} onClick={onClose}>Esc</button>
        </header>

        {confirming ? (
          <section id="command-palette-confirm" className="command-palette-confirm" aria-live="polite">
            <span className="command-palette-confirm-icon" aria-hidden="true"><AlertTriangle /></span>
            <div><p className="eyebrow">CONFIRMATION</p><h3 id="command-palette-confirm-title">{copy.confirmTitle}</h3><p id="command-palette-confirm-message">{confirming.confirm}</p></div>
            <div className="command-palette-confirm-actions">
              <button id="command-palette-confirm-cancel" className="button button-secondary" type="button" disabled={executing} onClick={() => { setConfirming(null); inputRef.current?.focus(); }}>{copy.cancelButton}</button>
              <button id="command-palette-confirm-action" className="button button-primary" type="button" disabled={executing} aria-busy={executing} onClick={() => void execute(confirming)}>{copy.confirmButton}</button>
            </div>
          </section>
        ) : (
          <>
            <div className="command-palette-heading">
              <div><p className="eyebrow">COMMAND PALETTE</p><h2 id="command-palette-title">{copy.title}</h2></div>
              <span id="command-palette-status" role="status">{loading ? copy.searching : copy.resultCount(results.length)}</span>
            </div>
            <div id="command-palette-results" className="command-palette-results">
              {loading ? <LoadingState /> : error && !results.length ? <EmptyState title={error instanceof Error ? error.message : copy.failed} /> : !results.length ? <EmptyState title={copy.empty} detail={copy.hint} /> : groups.map((group) => (
                <section className="command-palette-group" key={group.kind}>
                  <h3>{copy.groups[group.kind]}</h3>
                  {group.items.map((result) => {
                    const index = results.findIndex((item) => item.id === result.id);
                    return (
                      <button
                        key={result.id}
                        ref={(element) => { resultRefs.current[index] = element; }}
                        type="button"
                        className={`command-palette-result ${index === activeIndex ? 'is-active' : ''}`}
                        data-command-result={index}
                        onMouseMove={() => setActiveIndex(index)}
                        onClick={() => void execute(result)}
                      >
                        <span className="command-palette-result-icon" aria-hidden="true"><ResultIcon icon={result.icon} /></span>
                        <span className="command-palette-result-copy"><strong>{result.title}</strong><small>{result.subtitle}</small></span>
                        <span className="command-palette-result-enter">↵</span>
                      </button>
                    );
                  })}
                </section>
              ))}
            </div>
          </>
        )}

        <footer className="command-palette-footer"><span id="command-palette-hint">{copy.hint}</span><span><kbd>↑↓</kbd> {copy.chooseLabel} <kbd>↵</kbd> {copy.openLabel} <kbd>Esc</kbd> {copy.closeLabel}</span></footer>
      </section>
    </div>
  );
}

function LoadingState() {
  return <div className="command-palette-loading" aria-label="Đang tải"><i /><span /><span /><span /></div>;
}

function EmptyState({ title, detail }: { title: string; detail?: string }) {
  return <div className="command-palette-empty"><span aria-hidden="true"><Search /></span><strong>{title}</strong>{detail ? <p>{detail}</p> : null}</div>;
}

function ResultIcon({ icon }: { icon: CommandPaletteIcon }) {
  const icons = {
    command: Command,
    refresh: RefreshCw,
    theme: SunMoon,
    container: Box,
    start: Play,
    stop: Square,
    restart: RefreshCw,
    file: File,
    folder: Folder,
    share: Share2,
    member: User,
    conversation: MessageSquare,
    audit: History,
  };
  const Icon = icons[icon];
  return <Icon />;
}
