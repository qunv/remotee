import { FormEvent, useEffect, useState } from 'react';
import { LoaderCircle, ShieldCheck } from 'lucide-react';
import type { VaultInput } from '../security-api';
import { SecurityDialogFrame } from './SecurityDialogFrame';

export function VaultDialog({ open, busy, onClose, onSave }: { open: boolean; busy: boolean; onClose: () => void; onSave: (input: VaultInput) => Promise<boolean> }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [secret, setSecret] = useState('');
  useEffect(() => { if (open) { setName(''); setDescription(''); setSecret(''); } }, [open]);
  const submit = async (event: FormEvent) => { event.preventDefault(); if (await onSave({ name: name.trim(), description: description.trim(), secret })) onClose(); };
  return <SecurityDialogFrame open={open} title="Lưu secret" eyebrow="ENCRYPTED SECRETS VAULT" detail="Giá trị được mã hoá trong database và không bao giờ trả lại qua API danh sách." onClose={onClose} initialFocus="#security-vault-name">
    <form id="security-vault-form" className="react-security-form" onSubmit={(event) => void submit(event)}>
      <label>Tên secret<input id="security-vault-name" maxLength={64} placeholder="DEPLOY_TOKEN" value={name} onChange={(event) => setName(event.target.value)} pattern="[A-Za-z][A-Za-z0-9._-]{1,63}" required /></label>
      <label>Mô tả<input id="security-vault-description" maxLength={200} value={description} onChange={(event) => setDescription(event.target.value)} /></label>
      <label>Giá trị secret<textarea id="security-vault-secret" maxLength={65536} rows={5} autoComplete="off" value={secret} onChange={(event) => setSecret(event.target.value)} required /></label>
      <p className="react-security-form-note"><ShieldCheck /> Secret sẽ không xuất hiện trong list response hoặc log UI.</p>
      <footer><button className="button button-secondary" type="button" onClick={onClose}>Huỷ</button><button className="button button-primary" type="submit" disabled={busy || !name.trim() || !secret}>{busy ? <LoaderCircle className="is-spinning" /> : null} Mã hoá và lưu</button></footer>
    </form>
  </SecurityDialogFrame>;
}
