import { AlertTriangle, CheckCircle2, Fingerprint } from 'lucide-react';
import type { AuditIntegrity } from '../activity-api';

export function IntegrityBanner({ integrity, loading }: { integrity: AuditIntegrity | null; loading: boolean }) {
  const valid = integrity?.valid === true;
  return (
    <section className={`react-activity-integrity${integrity && !valid ? ' is-invalid' : ''}`} aria-live="polite" aria-busy={loading}>
      <span>{integrity && !valid ? <AlertTriangle /> : valid ? <CheckCircle2 /> : <Fingerprint />}</span>
      <div><p className="eyebrow">HASH CHAIN</p><strong>{loading && !integrity ? 'Đang kiểm tra audit integrity…' : valid ? 'Chuỗi audit hợp lệ' : integrity ? 'Phát hiện sai lệch audit chain' : 'Chưa có kết quả integrity'}</strong><small>{integrity ? `${integrity.entryCount} bản ghi · head ${integrity.headHash.slice(0, 16)}…` : 'Integrity được kiểm tra trực tiếp từ PostgreSQL hash chain.'}</small></div>
    </section>
  );
}
