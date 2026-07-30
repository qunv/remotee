import { apiRequest } from '../../lib/api';
import type { DashboardResponse, SystemMetricsSnapshot } from '../dashboard/dashboard-api';
import type { NotificationHealthSnapshot } from './notification-types';

export const notificationApi = {
  health: async (signal?: AbortSignal): Promise<NotificationHealthSnapshot> => {
    const [dashboard, metrics] = await Promise.allSettled([
      apiRequest<DashboardResponse>('/api/dashboard', { signal }),
      apiRequest<SystemMetricsSnapshot>('/api/system/metrics', { signal }),
    ]);
    return {
      docker: dashboard.status === 'fulfilled' ? dashboard.value.docker : undefined,
      dockerError: dashboard.status === 'rejected' ? errorMessage(dashboard.reason, 'Không thể kiểm tra Docker Engine.') : undefined,
      metrics: metrics.status === 'fulfilled' ? metrics.value : undefined,
      metricsError: metrics.status === 'rejected' ? errorMessage(metrics.reason, 'Không thể tải dữ liệu tài nguyên hệ thống.') : undefined,
      checkedAt: Date.now(),
    };
  },
};

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}
