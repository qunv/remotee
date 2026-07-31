import { AlertTriangle, CheckCircle2, Fingerprint } from 'lucide-react';
import { useStandaloneI18n } from '../../i18n/useStandaloneI18n';
import type { AuditIntegrity } from '../activity-api';

export function IntegrityBanner({ integrity, loading }: { integrity: AuditIntegrity | null; loading: boolean }) {
  const { tx } = useStandaloneI18n();
  const valid = integrity?.valid === true;
  const title = loading && !integrity
    ? tx('audit.integrityChecking', 'Đang kiểm tra tính toàn vẹn audit…', 'Checking audit integrity…')
    : valid
      ? tx('security.auditChainValid', 'Chuỗi audit hợp lệ', 'Audit chain is valid')
      : integrity
        ? tx('security.auditChainInvalid', 'Phát hiện chuỗi audit không hợp lệ', 'Invalid audit chain detected')
        : tx('audit.integrityUnavailable', 'Chưa có kết quả kiểm tra', 'No integrity result yet');
  const detail = integrity
    ? tx('security.auditRecords', '{{count}} bản ghi · Head hash {{hash}}…', '{{count}} records · Head hash {{hash}}…', { count: integrity.entryCount, hash: integrity.headHash.slice(0, 16) })
    : tx('audit.integrityDetail', 'Tính toàn vẹn được kiểm tra trực tiếp từ chuỗi băm PostgreSQL.', 'Integrity is verified directly from the PostgreSQL hash chain.');
  return (
    <section className={`react-activity-integrity${integrity && !valid ? ' is-invalid' : ''}`} aria-live="polite" aria-busy={loading}>
      <span>{integrity && !valid ? <AlertTriangle /> : valid ? <CheckCircle2 /> : <Fingerprint />}</span>
      <div><p className="eyebrow">{tx('audit.hashChain', 'CHUỖI BĂM', 'HASH CHAIN')}</p><strong>{title}</strong><small>{detail}</small></div>
    </section>
  );
}
