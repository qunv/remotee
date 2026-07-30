import { Activity, Palette, Settings, UserRound } from 'lucide-react';

const sections = [
  { id: 'settings-general', title: 'Chung', detail: 'Ngôn ngữ và bảo mật', icon: Settings },
  { id: 'settings-appearance', title: 'Giao diện', detail: 'Theme, màu và mật độ', icon: Palette },
  { id: 'settings-monitoring', title: 'Giám sát', detail: 'Tần suất và ngưỡng', icon: Activity },
  { id: 'settings-account', title: 'Tài khoản', detail: 'Hồ sơ và khôi phục', icon: UserRound },
] as const;

export function SettingsNavigation({ active, reduceMotion, onNavigate }: {
  active: string;
  reduceMotion: boolean;
  onNavigate: (id: string) => void;
}) {
  const navigate = (id: string) => {
    onNavigate(id);
    document.getElementById(id)?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    const url = new URL(window.location.href);
    url.hash = id;
    window.history.replaceState(window.history.state, '', url);
  };
  return (
    <nav className="panel react-settings-navigation" aria-label="Các nhóm cài đặt">
      {sections.map(({ id, title, detail, icon: Icon }) => <button className={active === id ? 'is-active' : ''} type="button" onClick={() => navigate(id)} aria-current={active === id ? 'true' : undefined} data-settings-section-link={id} key={id}><span><Icon /></span><div><strong>{title}</strong><small>{detail}</small></div></button>)}
    </nav>
  );
}
