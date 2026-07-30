import { FormEvent, useEffect, useRef, useState } from 'react';
import { KeyRound, LoaderCircle, X } from 'lucide-react';
import { securityApi } from '../security-api';
import { rejectSecurityReauthentication, resolveSecurityReauthentication, subscribeSecurityReauthentication } from '../security-reauth';

export function SecurityReauthDialog() {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  useEffect(() => subscribeSecurityReauthentication((nextOpen) => {
    setOpen(nextOpen);
    if (nextOpen) {
      previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setPassword('');
      window.requestAnimationFrame(() => inputRef.current?.focus());
    } else {
      window.requestAnimationFrame(() => previousFocus.current?.isConnected && previousFocus.current.focus());
    }
  }), []);

  useEffect(() => {
    document.body.classList.toggle('domain-modal-open', open);
    if (!open) return () => document.body.classList.remove('domain-modal-open');
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || busy) return;
      event.preventDefault();
      rejectSecurityReauthentication();
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => { document.body.classList.remove('domain-modal-open'); document.removeEventListener('keydown', onKeyDown, true); };
  }, [busy, open]);

  if (!open) return null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await securityApi.reauthenticate(password);
      window.RemoteeCommandBridge?.toast?.('Đã xác minh lại danh tính.', 'success');
      resolveSecurityReauthentication();
    } catch (error) {
      window.RemoteeCommandBridge?.toast?.(error instanceof Error ? error.message : 'Không thể xác minh mật khẩu.', 'error');
      inputRef.current?.select();
    } finally { setBusy(false); }
  };

  const cancel = () => { if (!busy) rejectSecurityReauthentication(); };
  return (
    <div id="security-reauth-modal" className="react-security-modal-backdrop" data-react-security-reauth="true" onMouseDown={(event) => { if (event.target === event.currentTarget) cancel(); }}>
      <section className="react-security-modal" role="dialog" aria-modal="true" aria-labelledby="react-security-reauth-title">
        <header><div><p className="eyebrow">CONFIRM YOUR IDENTITY</p><h3 id="react-security-reauth-title">Nhập lại mật khẩu</h3><p className="muted">Thao tác này có thể thay đổi hệ thống hoặc quyền truy cập.</p></div><button type="button" aria-label="Đóng" onClick={cancel} disabled={busy}><X /></button></header>
        <form id="security-reauth-form" className="react-security-form" onSubmit={(event) => void submit(event)}>
          <label>Mật khẩu hiện tại<input id="security-reauth-password" ref={inputRef} type="password" maxLength={256} autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
          <p className="react-security-form-note"><KeyRound /> Sau khi xác minh, các thao tác nhạy cảm được phép trong thời gian ngắn.</p>
          <footer><button className="button button-secondary" type="button" onClick={cancel} disabled={busy}>Huỷ</button><button id="security-reauth-submit" className="button button-primary" type="submit" disabled={busy || !password}>{busy ? <LoaderCircle className="is-spinning" /> : null} Xác minh và tiếp tục</button></footer>
        </form>
      </section>
    </div>
  );
}
