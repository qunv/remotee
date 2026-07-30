import { AlertTriangle, CheckCircle2, RefreshCw } from 'lucide-react';
import type { AuditIntegrity } from '../security-api';
import { SecurityPanel } from './SecurityPanel';

export function AuditIntegrityPanel({ integrity, loading, onRefresh }: { integrity: AuditIntegrity | null; loading: boolean; onRefresh: () => void }) {
  const valid = integrity?.valid === true;
  return <SecurityPanel eyebrow="APPEND-ONLY AUDIT" title="Toàn vẹn audit log" detail="Hash chain phát hiện bản ghi bị sửa, xoá hoặc chèn trái phép." action={<button id="security-verify-audit" className="button button-secondary button-small" type="button" onClick={onRefresh} disabled={loading}><RefreshCw className={loading ? 'is-spinning' : ''} /> Kiểm tra lại</button>}>
    <div id="security-audit-integrity" className={`react-security-integrity${integrity ? valid ? ' is-valid' : ' is-invalid' : ''}`}><span>{valid ? <CheckCircle2 /> : <AlertTriangle />}</span><div><strong>{!integrity ? 'Đang kiểm tra chuỗi audit…' : valid ? 'Audit hash chain hợp lệ' : 'Audit hash chain không hợp lệ'}</strong><small>{integrity ? `${integrity.entryCount} bản ghi · head ${String(integrity.headHash || '').slice(0, 16)}` : 'Vui lòng chờ.'}</small></div></div>
  </SecurityPanel>;
}
