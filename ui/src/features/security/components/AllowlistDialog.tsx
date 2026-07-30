import { FormEvent, useEffect, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import type { AllowlistInput } from '../security-api';
import { SecurityDialogFrame } from './SecurityDialogFrame';

export function AllowlistDialog({ open, busy, onClose, onCreate }: { open: boolean; busy: boolean; onClose: () => void; onCreate: (input: AllowlistInput) => Promise<boolean> }) {
  const [cidr, setCidr] = useState('');
  const [label, setLabel] = useState('');
  useEffect(() => { if (open) { setCidr(''); setLabel(''); } }, [open]);
  const submit = async (event: FormEvent) => { event.preventDefault(); if (await onCreate({ cidr: cidr.trim(), label: label.trim() })) onClose(); };
  return <SecurityDialogFrame open={open} title="Thêm CIDR được phép" eyebrow="ADMIN IP ALLOWLIST" onClose={onClose} initialFocus="#security-allowlist-cidr">
    <form id="security-allowlist-form" className="react-security-form" onSubmit={(event) => void submit(event)}>
      <label>CIDR<input id="security-allowlist-cidr" maxLength={64} placeholder="192.168.1.0/24" value={cidr} onChange={(event) => setCidr(event.target.value)} required /></label>
      <label>Nhãn<input id="security-allowlist-label" maxLength={100} placeholder="Mạng văn phòng" value={label} onChange={(event) => setLabel(event.target.value)} /></label>
      <p className="react-security-form-note">Hệ thống từ chối CIDR không chứa IP hiện tại để tránh tự khoá tài khoản.</p>
      <footer><button className="button button-secondary" type="button" onClick={onClose}>Huỷ</button><button className="button button-primary" type="submit" disabled={busy || !cidr.trim()}>{busy ? <LoaderCircle className="is-spinning" /> : null} Thêm vào allowlist</button></footer>
    </form>
  </SecurityDialogFrame>;
}
