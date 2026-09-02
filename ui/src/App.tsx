import { lazy, Suspense } from 'react';

const LoginPage = lazy(() => import('./features/login/LoginPage').then((module) => ({ default: module.LoginPage })));
const LegacyApplication = lazy(() => import('./features/legacy/LegacyApplication').then((module) => ({ default: module.LegacyApplication })));

function normalizePath(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/, '');
  return trimmed || '/';
}

export function App() {
  const pathname = normalizePath(window.location.pathname);
  return (
    <Suspense fallback={<AppRouteLoading />}>
      {pathname === '/login' ? <LoginPage /> : <LegacyApplication />}
    </Suspense>
  );
}

function AppRouteLoading() {
  return (
    <main className="react-runtime-state" aria-live="polite" aria-busy="true">
      <section><h1>Remotee</h1><p>Đang tải giao diện…</p></section>
    </main>
  );
}
