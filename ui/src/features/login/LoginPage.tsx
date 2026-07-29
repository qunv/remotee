import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Activity,
  ArrowRight,
  Boxes,
  KeyRound,
  Languages,
  LoaderCircle,
  ServerCog,
  ShieldCheck,
  UserRound,
} from 'lucide-react';
import { ApiError, authApi } from '../../lib/api';

const rememberLoginStorageKey = 'remotee-remember-login';
const rememberedUsernameStorageKey = 'remotee-remembered-username';
const preferenceMaxAgeSeconds = 365 * 24 * 60 * 60;

type Language = 'vi' | 'en';

const copy = {
  vi: {
    restoring: 'Đang khôi phục phiên đăng nhập…',
    restoringDetail: 'Đang xác thực và mở lại trang bạn vừa sử dụng.',
    language: 'Ngôn ngữ',
    securityBadge: 'Trung tâm điều phối server',
    heroLine1: 'Nắm toàn bộ máy chủ.',
    heroLine2: 'Ra quyết định trong vài giây.',
    heroDetail: 'Remotee hợp nhất giám sát hạ tầng, điều phối dịch vụ và kiểm soát truy cập để đội ngũ vận hành quản lý server nhanh, rõ và an toàn.',
    inventory: 'Inventory',
    inventoryDetail: 'Máy chủ, container, service',
    observability: 'Observability',
    observabilityDetail: 'CPU, RAM, network, logs',
    control: 'Control',
    controlDetail: 'Deploy, restart, access policy',
    command: 'SERVER COMMAND',
    title: 'Đăng nhập trung tâm vận hành',
    detail: 'Truy cập workspace để theo dõi máy chủ, xử lý cảnh báo và điều phối dịch vụ.',
    username: 'Tài khoản',
    usernamePlaceholder: 'Nhập tài khoản',
    password: 'Mật khẩu',
    passwordPlaceholder: 'Nhập mật khẩu',
    remember: 'Ghi nhớ tài khoản trên thiết bị này',
    signIn: 'Mở bảng điều khiển',
    signingIn: 'Đang đăng nhập…',
    trust: 'Kết nối mã hoá, thao tác được kiểm soát và mọi phiên đều được ghi log',
    unknownError: 'Không thể đăng nhập. Vui lòng thử lại.',
  },
  en: {
    restoring: 'Restoring your session…',
    restoringDetail: 'Authenticating and reopening your previous workspace.',
    language: 'Language',
    securityBadge: 'Server operations command center',
    heroLine1: 'See every server.',
    heroLine2: 'Decide in seconds.',
    heroDetail: 'Remotee combines infrastructure monitoring, service orchestration, and access control so operations teams can manage servers quickly, clearly, and safely.',
    inventory: 'Inventory',
    inventoryDetail: 'Servers, containers, services',
    observability: 'Observability',
    observabilityDetail: 'CPU, memory, network, logs',
    control: 'Control',
    controlDetail: 'Deploy, restart, access policy',
    command: 'SERVER COMMAND',
    title: 'Sign in to operations',
    detail: 'Open the workspace to monitor servers, respond to alerts, and coordinate services.',
    username: 'Username',
    usernamePlaceholder: 'Enter your username',
    password: 'Password',
    passwordPlaceholder: 'Enter your password',
    remember: 'Remember this username on this device',
    signIn: 'Open dashboard',
    signingIn: 'Signing in…',
    trust: 'Encrypted connection, controlled actions, and audited sessions',
    unknownError: 'Unable to sign in. Please try again.',
  },
} as const;

function readCookie(name: string): string {
  const prefix = `${encodeURIComponent(name)}=`;
  const item = document.cookie.split(';').map((entry) => entry.trim()).find((entry) => entry.startsWith(prefix));
  if (!item) return '';
  try {
    return decodeURIComponent(item.slice(prefix.length));
  } catch {
    return '';
  }
}

function writeCookie(name: string, value: string): void {
  document.cookie = `${encodeURIComponent(name)}=${encodeURIComponent(value)}; Path=/; Max-Age=${preferenceMaxAgeSeconds}; SameSite=Lax`;
}

function deleteCookie(name: string): void {
  document.cookie = `${encodeURIComponent(name)}=; Path=/; Max-Age=0; SameSite=Lax`;
}

function initialLanguage(): Language {
  const stored = window.localStorage.getItem('remotee-language')?.toLowerCase();
  if (stored === 'vi' || stored === 'en') return stored;
  return navigator.language.toLowerCase().startsWith('en') ? 'en' : 'vi';
}

function safeNextPath(): string {
  const raw = new URLSearchParams(window.location.search).get('next') || '/dashboard';
  let target: URL;
  try {
    target = new URL(raw, window.location.origin);
  } catch {
    return '/dashboard';
  }
  if (target.origin !== window.location.origin) return '/dashboard';
  const path = `${target.pathname}${target.search}${target.hash}`;
  const appRoute = /^\/(?:dashboard|containers|files|chat|members|users|activity|profile|settings|security)(?:[/?#]|$)/;
  const shareRoute = /^\/share\/(?:[A-Za-z0-9-]{36}|[A-Fa-f0-9]{64})(?:\/download)?(?:[?#].*)?$/;
  return appRoute.test(path) || shareRoute.test(path) ? path : '/dashboard';
}

function restoredPreference(): { remember: boolean; username: string } {
  const remember = (window.localStorage.getItem(rememberLoginStorageKey) || readCookie(rememberLoginStorageKey)) === 'true';
  const username = window.localStorage.getItem(rememberedUsernameStorageKey) || readCookie(rememberedUsernameStorageKey);
  return { remember, username: remember ? username : '' };
}

export function LoginPage() {
  const preference = useMemo(restoredPreference, []);
  const [language, setLanguage] = useState<Language>(initialLanguage);
  const [username, setUsername] = useState(preference.username);
  const [password, setPassword] = useState('');
  const [remember, setRemember] = useState(preference.remember);
  const text = copy[language];

  const sessionQuery = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: authApi.me,
    staleTime: 0,
  });

  const loginMutation = useMutation({
    mutationFn: authApi.login,
    onSuccess: () => {
      const normalizedUsername = username.trim();
      if (remember) {
        window.localStorage.setItem(rememberLoginStorageKey, 'true');
        window.localStorage.setItem(rememberedUsernameStorageKey, normalizedUsername);
        writeCookie(rememberLoginStorageKey, 'true');
        writeCookie(rememberedUsernameStorageKey, normalizedUsername);
      } else {
        window.localStorage.removeItem(rememberLoginStorageKey);
        window.localStorage.removeItem(rememberedUsernameStorageKey);
        deleteCookie(rememberLoginStorageKey);
        deleteCookie(rememberedUsernameStorageKey);
      }
      window.location.replace(safeNextPath());
    },
  });

  useEffect(() => {
    document.documentElement.lang = language;
    window.localStorage.setItem('remotee-language', language);
  }, [language]);

  useEffect(() => {
    if (sessionQuery.data?.user) window.location.replace(safeNextPath());
  }, [sessionQuery.data]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!username.trim() || !password || loginMutation.isPending) return;
    loginMutation.mutate({ username: username.trim(), password });
  };

  if (sessionQuery.isPending) {
    return (
      <main className="react-login-loading" aria-live="polite" aria-busy="true">
        <section className="react-login-loading-card">
          <ServerCog className="size-11" aria-hidden="true" />
          <LoaderCircle className="size-7 animate-spin" aria-hidden="true" />
          <h1>{text.restoring}</h1>
          <p>{text.restoringDetail}</p>
        </section>
      </main>
    );
  }

  const error = loginMutation.error instanceof ApiError
    ? loginMutation.error.message
    : loginMutation.error
      ? text.unknownError
      : sessionQuery.error instanceof ApiError && sessionQuery.error.status !== 401
        ? sessionQuery.error.message
        : '';

  return (
    <main className="react-login-page">
      <div className="react-login-backdrop" aria-hidden="true" />
      <label className="react-language-picker">
        <Languages className="size-4" aria-hidden="true" />
        <span>{text.language}</span>
        <select value={language} onChange={(event) => setLanguage(event.target.value as Language)}>
          <option value="vi">Tiếng Việt</option>
          <option value="en">English</option>
        </select>
      </label>

      <section className="react-login-layout">
        <aside className="react-login-intro">
          <header className="flex items-center gap-3">
            <img className="size-12" src="/assets/symbol/favicon.svg" alt="" />
            <div><strong className="block text-2xl tracking-tight">Remotee</strong><span className="text-xs uppercase tracking-[0.24em] text-sky-200">command center</span></div>
          </header>
          <div className="my-auto max-w-2xl py-12">
            <span className="react-security-badge"><ShieldCheck className="size-4" />{text.securityBadge}</span>
            <h1 className="mt-7 text-4xl font-semibold leading-tight md:text-6xl">{text.heroLine1}<br /><span className="text-sky-300">{text.heroLine2}</span></h1>
            <p className="mt-6 max-w-xl text-base leading-7 text-slate-300 md:text-lg">{text.heroDetail}</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Feature icon={<Boxes />} title={text.inventory} detail={text.inventoryDetail} />
            <Feature icon={<Activity />} title={text.observability} detail={text.observabilityDetail} />
            <Feature icon={<ShieldCheck />} title={text.control} detail={text.controlDetail} />
          </div>
        </aside>

        <form className="react-login-card" onSubmit={submit} aria-busy={loginMutation.isPending}>
          <div>
            <p className="text-xs font-semibold tracking-[0.22em] text-blue-600">{text.command}</p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">{text.title}</h2>
            <p className="mt-3 leading-6 text-slate-600">{text.detail}</p>
          </div>

          <label className="react-field">
            <span>{text.username}</span>
            <div><UserRound className="size-5" aria-hidden="true" /><input autoFocus={!username} autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} placeholder={text.usernamePlaceholder} required /></div>
          </label>
          <label className="react-field">
            <span>{text.password}</span>
            <div><KeyRound className="size-5" aria-hidden="true" /><input autoFocus={Boolean(username)} type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder={text.passwordPlaceholder} required /></div>
          </label>
          <label className="flex cursor-pointer items-center gap-3 text-sm text-slate-600">
            <input className="size-4 rounded border-slate-300" type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
            <span>{text.remember}</span>
          </label>

          {error ? <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{error}</div> : null}

          <button className="react-login-submit" type="submit" disabled={loginMutation.isPending}>
            <span>{loginMutation.isPending ? text.signingIn : text.signIn}</span>
            {loginMutation.isPending ? <LoaderCircle className="size-5 animate-spin" /> : <ArrowRight className="size-5" />}
          </button>
          <div className="flex items-start gap-2 rounded-xl bg-slate-50 px-4 py-3 text-xs leading-5 text-slate-500"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" />{text.trust}</div>
        </form>
      </section>
    </main>
  );
}

function Feature({ icon, title, detail }: { icon: React.ReactNode; title: string; detail: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/5 p-4 backdrop-blur-sm">
      <div className="mb-3 text-sky-300 [&>svg]:size-5">{icon}</div>
      <strong className="block text-sm">{title}</strong>
      <span className="mt-1 block text-xs leading-5 text-slate-400">{detail}</span>
    </div>
  );
}
