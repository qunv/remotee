import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, LoaderCircle, RotateCw, ServerCog } from 'lucide-react';
import legacyDocument from '../../../legacy/index.html?raw';
import { mountDashboard, refreshDashboard, unmountDashboard } from '../dashboard/dashboard-bridge';
import { mountFiles, navigateFiles, previewFile, refreshFiles, shareFile, unmountFiles } from '../files/files-bridge';
import { mountChat, openChatConversation, openChatPip, refreshChat, startDirectChat, unmountChat } from '../chat/chat-bridge';
import { mountMembers, refreshMembers, unmountMembers } from '../members/members-bridge';
import { mountProfile, refreshProfile, unmountProfile } from '../profile/profile-bridge';
import { mountAccess, refreshAccess, unmountAccess } from '../access/access-bridge';
import { mountActivity, refreshActivity, unmountActivity } from '../activity/activity-bridge';
import { mountSettings, refreshSettings, unmountSettings } from '../settings/settings-bridge';
import { mountSecurity, refreshSecurity, unmountSecurity } from '../security/security-bridge';
import {
  focusContainer,
  mountContainers,
  openStack,
  refreshContainers,
  runContainerAction,
  unmountContainers,
} from '../containers/containers-bridge';
import { AuthenticatedShell } from '../shell/AuthenticatedShell';
import type { ScreenLifecycleAdapter } from '../shell/screen-lifecycle';
import { ApiError, authApi, type RemoteeUser } from '../../lib/api';
import { requestSecurityReauthentication } from '../security/security-reauth';
import { FeedbackProvider } from '../feedback/FeedbackProvider';

const i18nScripts = [
  '/assets/i18n-catalog.js',
  '/assets/i18n.js',
] as const;

const legacyScripts = ['/assets/app.js'] as const;

const reactScreens: ScreenLifecycleAdapter = Object.freeze({
  mountDashboard,
  unmountDashboard,
  refreshDashboard,
  mountContainers,
  unmountContainers,
  refreshContainers,
  focusContainer,
  openStack,
  runContainerAction,
  mountFiles,
  unmountFiles,
  refreshFiles,
  navigateFiles,
  previewFile,
  shareFile,
  mountChat,
  unmountChat,
  refreshChat,
  openChatConversation,
  openChatPip,
  startDirectChat,
  mountMembers,
  unmountMembers,
  refreshMembers,
  mountProfile,
  unmountProfile,
  refreshProfile,
  mountAccess,
  unmountAccess,
  refreshAccess,
  mountActivity,
  unmountActivity,
  refreshActivity,
  mountSettings,
  unmountSettings,
  refreshSettings,
  mountSecurity,
  unmountSecurity,
  refreshSecurity,
});

function extractLegacySurfaces(source: string): string {
  const documentNode = new DOMParser().parseFromString(source, 'text/html');
  documentNode.body.querySelectorAll('script').forEach((script) => script.remove());
  documentNode.querySelector('#boot-screen')?.remove();
  documentNode.querySelector('#app-shell')?.remove();
  return documentNode.body.innerHTML;
}

function loadScript(source: string): Promise<void> {
  const existing = document.querySelector<HTMLScriptElement>(`script[data-remotee-legacy-script="${source}"]`);
  if (existing?.dataset.loaded === 'true') return Promise.resolve();
  if (existing) {
    return new Promise((resolve, reject) => {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error(`Không thể tải ${source}`)), { once: true });
    });
  }
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = source;
    script.async = false;
    script.dataset.remoteeLegacyScript = source;
    script.addEventListener('load', () => {
      script.dataset.loaded = 'true';
      resolve();
    }, { once: true });
    script.addEventListener('error', () => reject(new Error(`Không thể tải ${source}`)), { once: true });
    document.body.append(script);
  });
}

async function loadI18nRuntime(): Promise<void> {
  for (const script of i18nScripts) await loadScript(script);
  if (!window.RemoteeI18n) throw new Error('I18n runtime is unavailable.');
}

async function loadLegacyRuntime(user: RemoteeUser): Promise<void> {
  if (!window.RemoteeLegacyRuntimeLoaded) {
    for (const script of legacyScripts) await loadScript(script);
    window.RemoteeLegacyRuntimeLoaded = true;
    window.RemoteeLegacyDependenciesReady = true;
  }
  if (!window.RemoteeLegacyBootstrap) throw new Error('Legacy compatibility bootstrap is unavailable.');
  await window.RemoteeLegacyBootstrap(user);
}

export function LegacyApplication() {
  const legacySurfaces = useMemo(() => extractLegacySurfaces(legacyDocument), []);
  const [i18nReady, setI18nReady] = useState(Boolean(window.RemoteeI18n));
  const [runtimeError, setRuntimeError] = useState<Error | null>(null);
  const sessionQuery = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: authApi.me,
  });

  useEffect(() => {
    if (sessionQuery.error instanceof ApiError && sessionQuery.error.status === 401) {
      const next = encodeURIComponent(`${window.location.pathname}${window.location.search}${window.location.hash}`);
      window.location.replace(`/login?next=${next}`);
    }
  }, [sessionQuery.error]);

  useEffect(() => {
    window.RemoteeReactSecurity = { requestReauthentication: requestSecurityReauthentication };
    window.RemoteeReactScreens = reactScreens;
    return () => {
      if (window.RemoteeReactScreens === reactScreens) delete window.RemoteeReactScreens;
      delete window.RemoteeReactSecurity;
    };
  }, []);

  useEffect(() => {
    if (!sessionQuery.data?.user || i18nReady) return;
    let active = true;
    loadI18nRuntime()
      .then(() => { if (active) setI18nReady(true); })
      .catch((error: unknown) => {
        if (active) setRuntimeError(error instanceof Error ? error : new Error(String(error)));
      });
    return () => { active = false; };
  }, [i18nReady, sessionQuery.data?.user.id]);

  useEffect(() => {
    if (!sessionQuery.data?.user || !i18nReady) return;
    let active = true;
    loadLegacyRuntime(sessionQuery.data.user).catch((error: unknown) => {
      if (active) setRuntimeError(error instanceof Error ? error : new Error(String(error)));
    });
    return () => { active = false; };
  }, [i18nReady, sessionQuery.data?.user.id]);

  if (sessionQuery.isPending || (sessionQuery.data?.user && !i18nReady && !runtimeError)) {
    return <LoadingState />;
  }

  if (sessionQuery.error && !(sessionQuery.error instanceof ApiError && sessionQuery.error.status === 401)) {
    return (
      <main className="react-runtime-state">
        <section>
          <AlertTriangle className="size-10 text-amber-500" />
          <h1>Không thể xác thực phiên làm việc</h1>
          <p>{sessionQuery.error instanceof Error ? sessionQuery.error.message : 'Yêu cầu không thành công.'}</p>
          <button type="button" onClick={() => void sessionQuery.refetch()}><RotateCw className="size-4" />Thử lại</button>
        </section>
      </main>
    );
  }

  if (runtimeError) {
    return (
      <main className="react-runtime-state">
        <section>
          <AlertTriangle className="size-10 text-red-500" />
          <h1>Không thể khởi tạo giao diện</h1>
          <p>{runtimeError.message}</p>
          <button type="button" onClick={() => window.location.reload()}><RotateCw className="size-4" />Tải lại</button>
        </section>
      </main>
    );
  }

  return (
    <FeedbackProvider>
      <AuthenticatedShell user={sessionQuery.data.user} screens={reactScreens} />
      <div data-react-legacy-surfaces dangerouslySetInnerHTML={{ __html: legacySurfaces }} />
    </FeedbackProvider>
  );
}

function LoadingState() {
  return (
    <main className="react-runtime-state" aria-live="polite" aria-busy="true">
      <section>
        <ServerCog className="size-11 text-blue-600" />
        <LoaderCircle className="size-7 animate-spin text-blue-600" />
        <h1>Đang mở Remotee…</h1>
        <p>React Query đang xác thực phiên và chuẩn bị dữ liệu giao diện.</p>
      </section>
    </main>
  );
}
