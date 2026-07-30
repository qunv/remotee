import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { RemoteeUser } from '../../lib/api';
import {
  canOpenScreen,
  historyStateForRoute,
  isScreenName,
  pathForRoute,
  routeForScreen,
  routeFromLocation,
  routesEqual,
  type NavigationOptions,
  type ScreenName,
  type ScreenRoute,
} from './navigation';
import { mountScreen, refreshScreen, unmountScreen, type ScreenLifecycleAdapter } from './screen-lifecycle';

interface NavigationContextValue {
  route: ScreenRoute;
  activeScreen: ScreenName;
  languageRevision: number;
  registerScreenHost: (host: HTMLElement | null) => void;
  navigate: (screen: ScreenName, options?: NavigationOptions) => Promise<boolean>;
  refresh: () => Promise<void>;
  canOpen: (screen: ScreenName) => boolean;
}

const NavigationContext = createContext<NavigationContextValue | null>(null);

function enqueue<T>(queue: { current: Promise<unknown> }, work: () => Promise<T>): Promise<T> {
  const next = queue.current.then(work, work);
  queue.current = next.then(() => undefined, () => undefined);
  return next;
}

function dispatchNavigation(route: ScreenRoute): void {
  window.dispatchEvent(new CustomEvent('remotee-navigation-change', { detail: { screen: route.screen, route } }));
}

function writeHistory(user: RemoteeUser, route: ScreenRoute, mode: NavigationOptions['history']): void {
  if (!mode || mode === 'none') return;
  const target = pathForRoute(user, route);
  const current = `${window.location.pathname}${window.location.search}`;
  if (mode === 'replace') window.history.replaceState(historyStateForRoute(route), '', target);
  else if (current !== target) window.history.pushState(historyStateForRoute(route), '', target);
}

function renderLoading(host: HTMLElement): void {
  host.setAttribute('aria-busy', 'true');
  const loading = document.createElement('div');
  loading.className = 'screen-loading';
  loading.textContent = window.RemoteeI18n?.t?.('screen.loading', {}, { defaultValue: 'Đang tải…' }) ?? 'Đang tải…';
  host.replaceChildren(loading);
}

function renderError(host: HTMLElement, error: unknown): void {
  host.setAttribute('aria-busy', 'false');
  const notice = document.createElement('div');
  notice.className = 'notice';
  notice.textContent = error instanceof Error ? error.message : String(error);
  host.replaceChildren(notice);
}

export function NavigationProvider({ user, screens, children }: { user: RemoteeUser; screens: ScreenLifecycleAdapter; children: ReactNode }) {
  const initialRoute = useMemo(() => routeFromLocation(user), [user]);
  const [route, setRoute] = useState(initialRoute);
  const [screenHost, setScreenHost] = useState<HTMLElement | null>(null);
  const [languageRevision, setLanguageRevision] = useState(0);
  const routeRef = useRef(initialRoute);
  const mountedRouteRef = useRef<ScreenRoute | null>(null);
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());

  const registerScreenHost = useCallback((host: HTMLElement | null) => setScreenHost(host), []);
  const canOpen = useCallback((screen: ScreenName) => canOpenScreen(user, screen), [user]);

  const transition = useCallback(async (nextRoute: ScreenRoute, history: NavigationOptions['history'] = 'push'): Promise<boolean> => {
    if (!screenHost || !canOpenScreen(user, nextRoute.screen)) return false;
    writeHistory(user, nextRoute, history);

    const currentMounted = mountedRouteRef.current;
    routeRef.current = nextRoute;
    setRoute(nextRoute);

    if (routesEqual(currentMounted, nextRoute)) {
      window.RemoteeLegacyScreenAdapter?.syncRoute?.(nextRoute);
      return true;
    }

    if (currentMounted?.screen === 'files' && nextRoute.screen === 'files') {
      screens.navigateFiles(nextRoute.fileVolumeId, nextRoute.filePath);
      mountedRouteRef.current = nextRoute;
      dispatchNavigation(nextRoute);
      window.RemoteeLegacyScreenAdapter?.syncRoute?.(nextRoute);
      await window.RemoteeLegacyScreenAdapter?.handleLocationChange?.(nextRoute);
      return true;
    }

    dispatchNavigation(nextRoute);
    if (currentMounted) {
      try {
        await window.RemoteeLegacyScreenAdapter?.beforeUnmount?.(currentMounted.screen);
      } catch (error) {
        console.error('Legacy screen cleanup failed.', error);
      }
      unmountScreen(screens, currentMounted.screen);
      mountedRouteRef.current = null;
    }

    renderLoading(screenHost);
    try {
      mountScreen(screens, screenHost, user, nextRoute);
      mountedRouteRef.current = nextRoute;
      screenHost.setAttribute('aria-busy', 'false');
      window.RemoteeLegacyScreenAdapter?.syncRoute?.(nextRoute);
      return true;
    } catch (error) {
      renderError(screenHost, error);
      return false;
    }
  }, [screenHost, screens, user]);

  const navigate = useCallback((screen: ScreenName, options: NavigationOptions = {}) => {
    const nextRoute = routeForScreen(user, screen, options);
    if (!nextRoute) return Promise.resolve(false);
    return enqueue(queueRef, () => transition(nextRoute, options.history ?? 'push'));
  }, [transition, user]);

  const refresh = useCallback(async () => {
    await enqueue(queueRef, async () => {
      const current = mountedRouteRef.current;
      if (current) await refreshScreen(screens, current.screen);
    });
  }, [screens]);

  useLayoutEffect(() => {
    const adapter: RemoteeNavigationApi = Object.freeze({
      canOpenScreen: (screen) => isScreenName(screen) && canOpenScreen(user, screen),
      navigate: (screen, options = {}) => isScreenName(screen) ? navigate(screen, options) : Promise.resolve(false),
      refresh,
      getRoute: () => ({ ...routeRef.current }),
    });
    window.RemoteeNavigation = adapter;
    return () => {
      if (window.RemoteeNavigation === adapter) delete window.RemoteeNavigation;
    };
  }, [navigate, refresh, user]);

  useEffect(() => {
    if (!screenHost) return;
    const requested = routeFromLocation(user);
    const target = pathForRoute(user, requested);
    const current = `${window.location.pathname}${window.location.search}`;
    const history = current === target ? 'none' : 'replace';
    void enqueue(queueRef, () => transition(requested, history));
  }, [screenHost, transition, user]);

  useEffect(() => {
    const handleClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-screen]') : null;
      if (!target || (target instanceof HTMLAnchorElement && (target.target && target.target !== '_self' || target.hasAttribute('download')))) return;
      const screen = target.dataset.screen;
      if (!isScreenName(screen) || !canOpenScreen(user, screen)) return;
      event.preventDefault();
      void navigate(screen);
    };
    const handlePopState = () => {
      const requested = routeFromLocation(user);
      const target = pathForRoute(user, requested);
      const current = `${window.location.pathname}${window.location.search}`;
      void enqueue(queueRef, () => transition(requested, current === target ? 'none' : 'replace'));
    };
    document.addEventListener('click', handleClick);
    window.addEventListener('popstate', handlePopState);
    return () => {
      document.removeEventListener('click', handleClick);
      window.removeEventListener('popstate', handlePopState);
    };
  }, [navigate, transition, user]);

  useEffect(() => {
    const handleLanguageChange = () => {
      setLanguageRevision((current) => current + 1);
      void refresh();
    };
    document.addEventListener('remotee-language-change', handleLanguageChange);
    return () => document.removeEventListener('remotee-language-change', handleLanguageChange);
  }, [refresh]);

  useEffect(() => () => {
    const mounted = mountedRouteRef.current;
    if (mounted) unmountScreen(screens, mounted.screen);
    mountedRouteRef.current = null;
  }, [screens]);

  const value = useMemo<NavigationContextValue>(() => ({
    route,
    activeScreen: route.screen,
    languageRevision,
    registerScreenHost,
    navigate,
    refresh,
    canOpen,
  }), [canOpen, languageRevision, navigate, refresh, registerScreenHost, route]);

  return <NavigationContext.Provider value={value}>{children}</NavigationContext.Provider>;
}

export function useNavigation(): NavigationContextValue {
  const value = useContext(NavigationContext);
  if (!value) throw new Error('useNavigation must be used inside NavigationProvider.');
  return value;
}
