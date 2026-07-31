import { useState, type PointerEvent as ReactPointerEvent } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { useStandaloneI18n } from '../../i18n/useStandaloneI18n';
import type { MetricHistoryItem, SystemMetricsSnapshot } from '../dashboard-api';
import { formatPercent, formatRate } from '../dashboard-model';

export function GaugeCard({ id, label, value, detail }: { id: string; label: string; value?: number; detail: string }) {
  const normalized = Math.max(0, Math.min(100, Number(value) || 0));
  return <article className="resource-gauge compact-gauge"><div className="gauge-visual"><svg viewBox="0 0 200 118" role="img" aria-label={label}><path className="gauge-track" d="M18 102 A82 82 0 0 1 182 102" pathLength="100" /><path id={`gauge-${id}-arc`} className="gauge-value" d="M18 102 A82 82 0 0 1 182 102" pathLength="100" strokeDasharray={`${normalized} 100`} /></svg><div className="gauge-reading"><strong id={`gauge-${id}-value`}>{normalized.toFixed(1)}</strong><span>%</span></div></div><h4>{label}</h4><p title={detail}>{detail}</p></article>;
}

type MetricKind = 'resource' | 'network';
export function MetricChart({ kind, items }: { kind: MetricKind; items: MetricHistoryItem[] }) {
  const { locale, tx } = useStandaloneI18n();
  const [windowSeconds, setWindowSeconds] = useState(3600);
  const [hovered, setHovered] = useState<MetricHistoryItem | null>(null);
  const latest = items.at(-1)?.sampledAt ?? Date.now();
  const visible = items.filter((item) => item.sampledAt >= latest - windowSeconds * 1000);
  const plot = { left: 38, top: 16, width: 664, height: 176 };
  const start = visible.at(0)?.sampledAt ?? latest - windowSeconds * 1000;
  const end = visible.at(-1)?.sampledAt ?? latest;
  const span = Math.max(1, end - start);
  const maxRate = Math.max(1, ...visible.flatMap((item) => [item.receivedRate, item.transmittedRate]));
  const series = kind === 'resource' ? [
    { key: 'cpu' as const, label: 'CPU', className: 'chart-line-blue', maximum: 100 },
    { key: 'memory' as const, label: 'RAM', className: 'chart-line-violet', maximum: 100 },
    { key: 'disk' as const, label: 'Disk I/O', className: 'chart-line-amber', maximum: 100 },
  ] : [
    { key: 'receivedRate' as const, label: tx('dashboard.download', 'Tải xuống', 'Download'), className: 'chart-line-green', maximum: maxRate },
    { key: 'transmittedRate' as const, label: tx('dashboard.upload', 'Tải lên', 'Upload'), className: 'chart-line-blue', maximum: maxRate },
  ];
  const points = (key: keyof MetricHistoryItem, maximum: number) => visible.map((item) => `${(plot.left + ((item.sampledAt - start) / span) * plot.width).toFixed(1)},${(plot.top + plot.height - (Math.max(0, Number(item[key]) || 0) / maximum) * plot.height).toFixed(1)}`).join(' ');
  const handlePointer = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (!visible.length) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const target = start + Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) * span;
    setHovered(visible.reduce((nearest, item) => Math.abs(item.sampledAt - target) < Math.abs(nearest.sampledAt - target) ? item : nearest));
  };
  const time = (value: number) => new Date(value).toLocaleTimeString(locale);
  return <div className="react-metric-chart"><div className="chart-legend">{series.map((item) => <span className={item.className} key={item.key}>{item.label}</span>)}</div><div className="history-chart-stage"><svg className={`history-chart ${kind === 'network' ? 'network-history-chart' : ''}`} viewBox="0 0 720 210" role="img" aria-label={kind === 'resource' ? tx('dashboard.resourceHistoryLabel', 'Lịch sử CPU, RAM và Disk I/O', 'CPU, RAM, and Disk I/O history') : tx('dashboard.networkHistoryLabel', 'Lịch sử tải xuống và tải lên', 'Download and upload history')} onPointerMove={handlePointer} onPointerLeave={() => setHovered(null)}>{[0, 25, 50, 75, 100].map((value) => <line className="react-chart-grid" x1={plot.left} x2={plot.left + plot.width} y1={plot.top + plot.height * (1 - value / 100)} y2={plot.top + plot.height * (1 - value / 100)} key={value} />)}{series.map((item) => <polyline className={`react-chart-line ${item.className}`} points={points(item.key, item.maximum)} key={item.key} />)}</svg>{hovered ? <div className="history-chart-tooltip react-chart-tooltip"><strong>{time(hovered.sampledAt)}</strong>{kind === 'resource' ? <><span>CPU {formatPercent(hovered.cpu)}</span><span>RAM {formatPercent(hovered.memory)}</span><span>Disk {formatPercent(hovered.disk)}</span></> : <><span>↓ {formatRate(hovered.receivedRate)}</span><span>↑ {formatRate(hovered.transmittedRate)}</span></>}</div> : null}</div><div className="react-chart-footer"><span>{time(start)}</span><div>{[900, 3600, 10800].map((seconds) => <button className={windowSeconds === seconds ? 'is-active' : ''} type="button" onClick={() => setWindowSeconds(seconds)} key={seconds}>{seconds === 900 ? '15m' : seconds === 3600 ? '1h' : '3h'}</button>)}</div><span>{time(end)}</span></div></div>;
}

export function NetworkPanel({ metrics, history }: { metrics?: SystemMetricsSnapshot; history: MetricHistoryItem[] }) {
  const { compare, tx } = useStandaloneI18n();
  const interfaces = [...(metrics?.network.interfaces ?? [])].sort((a, b) => Number(b.primary) - Number(a.primary) || Number(b.state === 'up') - Number(a.state === 'up') || compare(a.name, b.name));
  const primary = interfaces.filter((item) => item.primary);
  const healthy = primary.some((item) => item.state === 'up') || (!primary.length && interfaces.some((item) => item.state === 'up'));
  return <div className="network-compact"><div className="network-speeds compact-speeds"><div className="network-speed download"><ArrowDown /><div><small>{tx('dashboard.download', 'TẢI XUỐNG', 'DOWNLOAD')}</small><strong>{formatRate(metrics?.network.receivedBytesPerSecond)}</strong></div></div><div className="network-speed upload"><ArrowUp /><div><small>{tx('dashboard.upload', 'TẢI LÊN', 'UPLOAD')}</small><strong>{formatRate(metrics?.network.transmittedBytesPerSecond)}</strong></div></div></div><dl className="network-details"><div><dt>{tx('dashboard.interfaces', 'Giao diện mạng', 'Interfaces')}</dt><dd>{interfaces.length}</dd></div><div><dt>{tx('dashboard.primary', 'Chính', 'Primary')}</dt><dd>{primary.map((item) => item.name).join(', ') || tx('common.unknown', 'Không xác định', 'Unknown')}</dd></div><div><dt>{tx('dashboard.health', 'Tình trạng', 'Health')}</dt><dd>{healthy ? tx('dashboard.healthy', 'Ổn định', 'Healthy') : tx('dashboard.degraded', 'Suy giảm', 'Degraded')}</dd></div></dl><div className="interface-list">{interfaces.slice(0, 8).map((item) => <span className={`interface-chip ${item.state === 'up' ? 'is-up' : ''} ${item.primary ? 'is-primary' : ''}`} key={item.name}><i />{item.name}{item.primary ? <b>{tx('dashboard.primaryInterface', 'Chính', 'Primary')}</b> : null}<small>↓ {formatRate(item.receivedBytesPerSecond)} · ↑ {formatRate(item.transmittedBytesPerSecond)}</small></span>)}{!interfaces.length ? <span className="interface-chip">{tx('dashboard.noNetworkInterfaces', 'Không tìm thấy giao diện mạng', 'No network interfaces found')}</span> : null}</div><MetricChart kind="network" items={history} /></div>;
}
