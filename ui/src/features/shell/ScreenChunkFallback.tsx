export function ScreenChunkFallback() {
  const message = window.RemoteeI18n?.t('screen.loading', {}, { defaultValue: 'Đang tải…' }) ?? 'Đang tải…';
  return <div className="screen-loading" role="status" aria-live="polite" aria-busy="true">{message}</div>;
}
