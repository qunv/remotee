import { useEffect, useMemo, useState } from 'react';
import { RefreshCw, Settings2 } from 'lucide-react';
import type { RemoteeUser } from '../../lib/api';
import { useStandaloneI18n } from '../i18n/useStandaloneI18n';
import { QueryNotice } from '../../components/ui';
import { AccountSettings } from './components/AccountSettings';
import { AppearanceSettings } from './components/AppearanceSettings';
import { GeneralSettings } from './components/GeneralSettings';
import { MonitoringSettings } from './components/MonitoringSettings';
import { SettingsNavigation } from './components/SettingsNavigation';
import { SettingsSaveStatus } from './components/SettingsSaveStatus';
import { useSettingsPreferences } from './hooks/useSettingsPreferences';
import './settings.css';

const sectionIds = ['settings-general', 'settings-appearance', 'settings-monitoring', 'settings-account'] as const;

export function SettingsPage({ user }: { user: RemoteeUser }) {
  useStandaloneI18n();
  const { query, preferences, saveState, saving, update, reset } = useSettingsPreferences();
  const initialSection = useMemo(() => sectionIds.includes(window.location.hash.slice(1) as typeof sectionIds[number])
    ? window.location.hash.slice(1)
    : sectionIds[0], []);
  const [activeSection, setActiveSection] = useState(initialSection);

  useEffect(() => {
    const sections = sectionIds.map((id) => document.getElementById(id)).filter((section): section is HTMLElement => Boolean(section));
    if (!sections.length) return;
    const syncActiveSection = () => {
      const viewportAnchor = Math.min(240, Math.max(120, window.innerHeight * .27));
      let active = sections[0];
      for (const section of sections) {
        if (section.getBoundingClientRect().top <= viewportAnchor) active = section;
        else break;
      }
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 24) active = sections.at(-1) ?? active;
      setActiveSection(active.id);
    };
    syncActiveSection();
    window.addEventListener('scroll', syncActiveSection, { passive: true });
    window.addEventListener('resize', syncActiveSection, { passive: true });
    return () => {
      window.removeEventListener('scroll', syncActiveSection);
      window.removeEventListener('resize', syncActiveSection);
    };
  }, []);

  const openSecurity = () => void window.RemoteeCommandBridge?.navigate?.('security');
  const openProfile = () => void window.RemoteeCommandBridge?.openProfile?.(user.id);
  const restoreDefaults = async () => {
    const confirmed = window.RemoteeCommandBridge?.confirmAction
      ? await window.RemoteeCommandBridge.confirmAction({
          title: 'Khôi phục cài đặt mặc định',
          message: 'Khôi phục toàn bộ giao diện và nhịp giám sát về mặc định?',
          detail: 'Thay đổi được đồng bộ với database và áp dụng trên các thiết bị khác của tài khoản này.',
          confirmText: 'Khôi phục mặc định',
          tone: 'warning',
        })
      : window.confirm('Khôi phục toàn bộ cài đặt cá nhân về mặc định?');
    if (confirmed) await reset();
  };

  return (
    <section className="react-settings-page" data-react-settings="true" aria-busy={query.isFetching || saving}>
      <header className="panel react-settings-hero">
        <div className="react-settings-hero-copy">
          <span aria-hidden="true"><Settings2 /></span>
          <div>
            <p className="eyebrow">PERSONAL PREFERENCES</p>
            <h3>Không gian làm việc theo cách của bạn</h3>
            <p className="muted">Quản lý giao diện, nhịp giám sát và tuỳ chọn tài khoản. Chính sách bảo mật được quản lý riêng trong Security Center.</p>
          </div>
        </div>
        <div className="react-settings-hero-actions">
          <SettingsSaveStatus state={saveState} />
          <button className="button button-secondary button-small" type="button" onClick={() => void query.refetch()} disabled={query.isFetching || saving}>
            <RefreshCw className={query.isFetching ? 'is-spinning' : ''} /> Đồng bộ lại
          </button>
        </div>
      </header>

      {query.error ? <QueryNotice error={query.error} fallback="Không thể tải cài đặt từ database; giao diện đang dùng cache cục bộ." /> : null}

      <div className="react-settings-layout">
        <SettingsNavigation active={activeSection} reduceMotion={preferences.reduceMotion} onNavigate={setActiveSection} />
        <div className="react-settings-content">
          <GeneralSettings preferences={preferences} onChange={update} onOpenSecurity={openSecurity} />
          <AppearanceSettings preferences={preferences} onChange={update} />
          <MonitoringSettings preferences={preferences} onChange={update} />
          <AccountSettings user={user} busy={saving} onOpenProfile={openProfile} onReset={() => void restoreDefaults()} />
        </div>
      </div>
    </section>
  );
}
