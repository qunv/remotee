import { AlertTriangle } from 'lucide-react';

export function QueryNotice({ error, fallback = 'Không thể tải dữ liệu.' }: { error: unknown; fallback?: string }) {
  return <div className="notice ui-query-notice" role="alert"><AlertTriangle aria-hidden="true" />{error instanceof Error ? error.message : fallback}</div>;
}
