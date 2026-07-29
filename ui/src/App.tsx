import { LegacyApplication } from './features/legacy/LegacyApplication';
import { LoginPage } from './features/login/LoginPage';

function normalizePath(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/, '');
  return trimmed || '/';
}

export function App() {
  const pathname = normalizePath(window.location.pathname);
  return pathname === '/login' ? <LoginPage /> : <LegacyApplication />;
}
