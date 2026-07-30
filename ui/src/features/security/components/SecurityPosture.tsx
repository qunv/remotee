import { AlertTriangle, CheckCircle2, RefreshCw, ShieldAlert } from 'lucide-react';
import type { SecurityCheck, SecurityLevel } from '../security-model';

export function SecurityPosture({ level, checks, refreshing, onRefresh }: { level: SecurityLevel; checks: SecurityCheck[]; refreshing: boolean; onRefresh: () => void }) {
  const critical = checks.filter((item) => item.level === 'critical').length;
  const warning = checks.filter((item) => item.level === 'warning').length;
  const Icon = level === 'critical' ? ShieldAlert : level === 'warning' ? AlertTriangle : CheckCircle2;
  const title = level === 'critical' ? 'Có rủi ro bảo mật nghiêm trọng' : level === 'warning' ? 'Có hạng mục cần review' : 'Không có phát hiện nghiêm trọng';
  return <>
    <header className={`panel react-security-posture is-${level}`} aria-live="polite" aria-busy={refreshing}><div className="react-security-posture-main"><span><Icon /></span><div><p className="eyebrow">SECURITY POSTURE</p><h2>{title}</h2><p>Đánh giá phiên đăng nhập, API token, cảnh báo và chính sách quản trị.</p></div></div><div className="react-security-posture-metrics"><div><strong>{critical}</strong><small>Critical</small></div><div><strong>{warning}</strong><small>Review</small></div><button id="security-refresh-center" className="button button-secondary button-small" type="button" onClick={onRefresh} disabled={refreshing}><RefreshCw className={refreshing ? 'is-spinning' : ''} /> Run security check</button></div></header>
    <section className="panel react-security-checklist"><header><div><p className="eyebrow">POSTURE CHECKLIST</p><h3>Kiểm tra cần thiết</h3><p className="muted">Các điều kiện ảnh hưởng trực tiếp đến access và auditability.</p></div></header><div>{checks.map((check, index) => <article className={`is-${check.level}`} key={`${check.title}-${index}`}><span>{check.level === 'healthy' ? <CheckCircle2 /> : <AlertTriangle />}</span><div><strong>{check.title}</strong><small>{check.detail}</small></div><b>{check.level === 'healthy' ? 'Healthy' : check.level === 'warning' ? 'Review' : 'Critical'}</b></article>)}</div></section>
  </>;
}
