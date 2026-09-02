import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import '@xterm/xterm/css/xterm.css';
import { CloudCog, Copy, ExternalLink, Play, RefreshCw, ShieldCheck, SquareTerminal } from 'lucide-react';
import { useStandaloneI18n } from '../i18n/useStandaloneI18n';
import { dockerApi, type StackDetail, type StackPreviewPolicy } from './docker-api';
import { formatDate, toast } from './docker-ui';

interface Props {
  detail: StackDetail;
  canOperate: boolean;
}

export function StackScalePane({ detail, canOperate }: Props) {
  const { tx } = useStandaloneI18n();
  const previews = useQuery({
    queryKey: ['docker', 'stack', detail.id, 'previews'],
    queryFn: () => dockerApi.stackPreviews(detail.id),
    refetchInterval: 5_000,
  });
  const configuredServices = useMemo(() => Object.keys(asRecord(detail.config.services)), [detail.config.services]);
  const firstService = configuredServices[0] ?? '';
  const [provider, setProvider] = useState<StackPreviewPolicy['provider']>('generic');
  const [domainSuffix, setDomainSuffix] = useState('');
  const [serviceName, setServiceName] = useState(firstService);
  const [targetPort, setTargetPort] = useState(80);
  const [publishedPortEnv, setPublishedPortEnv] = useState('PREVIEW_PORT');
  const [ttlMinutes, setTtlMinutes] = useState(1440);
  const [maxPreviews, setMaxPreviews] = useState(5);
  const [allowForks, setAllowForks] = useState(false);
  const [secretPolicy, setSecretPolicy] = useState<StackPreviewPolicy['secretPolicy']>('none');
  const [callbackUrl, setCallbackUrl] = useState('');
  const [previewCredentials, setPreviewCredentials] = useState<{ hookPath: string; webhookSecret: string; callbackSecret?: string } | null>(null);
  const [terminalService, setTerminalService] = useState(firstService);
  const [terminalCommand, setTerminalCommand] = useState('["sh"]');
  const [terminalSession, setTerminalSession] = useState<{ path: string; service: string } | null>(null);

  useEffect(() => {
    const policy = previews.data?.policy;
    if (!policy) return;
    setProvider(policy.provider);
    setDomainSuffix(policy.domainSuffix);
    setServiceName(policy.serviceName);
    setTargetPort(policy.targetPort);
    setPublishedPortEnv(policy.publishedPortEnv);
    setTtlMinutes(policy.ttlMinutes);
    setMaxPreviews(policy.maxPreviews);
    setAllowForks(policy.allowForks);
    setSecretPolicy(policy.secretPolicy);
    setCallbackUrl(policy.callbackUrl);
  }, [previews.data?.policy]);

  const savePreview = useMutation({
    mutationFn: () => dockerApi.saveStackPreviewPolicy(detail.id, {
      enabled: true,
      provider,
      domainSuffix: domainSuffix.trim(),
      serviceName,
      targetPort,
      publishedPortEnv: publishedPortEnv.trim(),
      ttlMinutes,
      maxPreviews,
      allowForks,
      secretPolicy,
      callbackUrl: callbackUrl.trim(),
    }),
    onSuccess: async (result) => {
      setPreviewCredentials({ hookPath: result.hookPath, webhookSecret: result.webhookSecret, callbackSecret: result.callbackSecret });
      toast(tx('docker.previewPolicySaved', 'Đã lưu preview policy và xoay webhook secret.', 'Preview policy saved and webhook secret rotated.'), 'success');
      await previews.refetch();
    },
    onError: showError,
  });

  const openTerminal = useMutation({
    mutationFn: async () => {
      const command = parseCommand(terminalCommand);
      return dockerApi.createTerminalCapability(detail.id, { serviceName: terminalService, command });
    },
    onSuccess: (result) => setTerminalSession({ path: result.websocketPath, service: result.serviceName }),
    onError: showError,
  });

  return <section className="stack-detail-pane stack-scale-pane">
    <div className="stack-scope-banner"><span><CloudCog /></span><div><strong>{detail.scope.projectName} / {detail.scope.environmentName}</strong><small>{detail.scope.projectKey}/{detail.scope.environmentKey} · {detail.scope.serverName} ({detail.scope.serverType}) · {detail.scope.role}</small></div><ShieldCheck /></div>
    <div className="stack-scale-pane-grid">
      <article className="stack-automation-card"><CardTitle icon={<ExternalLink />} title={tx('docker.previewEnvironments', 'Preview environments', 'Preview environments')} detail={tx('docker.previewEnvironmentsDetail', 'Webhook PR/MR tạo stack tạm theo revision, quota và TTL.', 'PR/MR webhooks create revision-pinned ephemeral stacks with quota and TTL.')} />
        {previews.error ? <div className="notice">{errorText(previews.error)}</div> : null}
        <div className="stack-automation-form"><label>Provider<select value={provider} onChange={(event) => setProvider(event.target.value as StackPreviewPolicy['provider'])}><option value="generic">Generic</option><option value="github">GitHub</option><option value="gitlab">GitLab</option></select></label><label>{tx('docker.domainSuffix', 'Domain suffix', 'Domain suffix')}<input value={domainSuffix} onChange={(event) => setDomainSuffix(event.target.value)} placeholder="preview.example.com" /></label><label>{tx('docker.service', 'Dịch vụ', 'Service')}<select value={serviceName} onChange={(event) => setServiceName(event.target.value)}>{configuredServices.map((item) => <option key={item}>{item}</option>)}</select></label><label>{tx('docker.targetPort', 'Target port', 'Target port')}<input type="number" min={1} max={65535} value={targetPort} onChange={(event) => setTargetPort(Number(event.target.value) || 1)} /></label><label>{tx('docker.publishedPortEnv', 'Biến port published', 'Published port variable')}<input value={publishedPortEnv} onChange={(event) => setPublishedPortEnv(event.target.value)} /></label><label>TTL (minutes)<input type="number" min={5} max={10080} value={ttlMinutes} onChange={(event) => setTtlMinutes(Number(event.target.value) || 5)} /></label><label>{tx('docker.previewQuota', 'Số preview tối đa', 'Maximum previews')}<input type="number" min={1} max={100} value={maxPreviews} onChange={(event) => setMaxPreviews(Number(event.target.value) || 1)} /></label><label>{tx('docker.secretPolicy', 'Secret policy', 'Secret policy')}<select value={secretPolicy} onChange={(event) => setSecretPolicy(event.target.value as StackPreviewPolicy['secretPolicy'])}><option value="none">none</option><option value="inherit">inherit</option></select></label><label className="is-wide">Callback URL<input value={callbackUrl} onChange={(event) => setCallbackUrl(event.target.value)} placeholder="https://git.example.com/status" /></label><label className="stack-automation-toggle"><input type="checkbox" checked={allowForks} onChange={(event) => setAllowForks(event.target.checked)} />{tx('docker.allowForkPreviews', 'Cho phép preview từ fork', 'Allow fork previews')}</label></div>
        <button className="button button-primary button-small" type="button" disabled={!canOperate || !serviceName || !publishedPortEnv || savePreview.isPending} onClick={() => savePreview.mutate()}>{savePreview.isPending ? tx('common.saving', 'Đang lưu…', 'Saving…') : tx('common.save', 'Lưu', 'Save')}</button>
        {previewCredentials ? <div className="stack-automation-secret"><strong>{tx('docker.previewCredentialsOnce', 'Webhook credentials — chỉ hiển thị lần này', 'Webhook credentials — shown once')}</strong><Credential label="Path" value={previewCredentials.hookPath} /><Credential label="Secret" value={previewCredentials.webhookSecret} />{previewCredentials.callbackSecret ? <Credential label="Callback" value={previewCredentials.callbackSecret} /> : null}</div> : null}
        <div className="stack-automation-history">{previews.data?.items.map((item) => <div className="stack-automation-row" key={item.id}><div><strong>{item.environmentKey} · {item.status}</strong><small>{item.revision.slice(0, 12)} · {item.domain || 'no domain'} · expires {formatDate(item.expiresAt)}</small>{item.lastError ? <small>{item.lastError}</small> : null}</div><span className={`stack-automation-state is-${item.status}`}>{item.status}</span></div>)}{previews.data && !previews.data.items.length ? <div className="stack-empty">{tx('docker.noPreviews', 'Chưa có preview environment.', 'No preview environments yet.')}</div> : null}</div>
      </article>
      <article className="stack-automation-card"><CardTitle icon={<SquareTerminal />} title={tx('docker.containerTerminal', 'Container terminal', 'Container terminal')} detail={tx('docker.containerTerminalDetail', 'One-time capability, audit start/stop, idle timeout; không lưu raw keystroke.', 'One-time capability, audited start/stop, idle timeout; raw keystrokes are not stored.')} />
        {detail.scope.serverType !== 'local' ? <div className="notice">{tx('docker.terminalLocalOnly', 'Terminal MVP chỉ hỗ trợ local Docker target.', 'The terminal MVP supports only the local Docker target.')}</div> : <><div className="stack-automation-form"><label>{tx('docker.service', 'Dịch vụ', 'Service')}<select value={terminalService} onChange={(event) => setTerminalService(event.target.value)}>{configuredServices.map((item) => <option key={item}>{item}</option>)}</select></label><label>{tx('docker.commandJson', 'Command JSON', 'Command JSON')}<input value={terminalCommand} onChange={(event) => setTerminalCommand(event.target.value)} /></label></div><button className="button button-primary button-small" type="button" disabled={!canOperate || !terminalService || openTerminal.isPending} onClick={() => openTerminal.mutate()}><Play />{tx('docker.openTerminal', 'Mở terminal', 'Open terminal')}</button></>}
        {terminalSession ? <TerminalPanel websocketPath={terminalSession.path} service={terminalSession.service} onClose={() => setTerminalSession(null)} /> : null}
      </article>
    </div>
  </section>;
}

function TerminalPanel({ websocketPath, service, onClose }: { websocketPath: string; service: string; onClose: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const [runtimeState, setRuntimeState] = useState<'loading' | 'ready' | 'error'>('loading');
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let disposed = false;
    let disposeSession: (() => void) | null = null;
    setRuntimeState('loading');
    void Promise.all([import('@xterm/xterm'), import('@xterm/addon-fit')])
      .then(([xtermModule, fitModule]) => {
        if (disposed || !element.isConnected) return;
        const terminal = new xtermModule.Terminal({ cursorBlink: true, convertEol: true, fontSize: 12, scrollback: 3000 });
        const fit = new fitModule.FitAddon();
        terminal.loadAddon(fit);
        terminal.open(element);
        fit.fit();
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const socket = new WebSocket(`${protocol}//${window.location.host}${websocketPath}`);
        socket.binaryType = 'arraybuffer';
        socket.addEventListener('open', () => terminal.focus());
        socket.addEventListener('message', (event) => {
          if (event.data instanceof ArrayBuffer) terminal.write(new Uint8Array(event.data));
          else terminal.write(String(event.data));
        });
        socket.addEventListener('close', () => terminal.writeln('\r\n[session closed]'));
        socket.addEventListener('error', () => terminal.writeln('\r\n[terminal connection failed]'));
        const input = terminal.onData((data) => { if (socket.readyState === WebSocket.OPEN) socket.send(data); });
        const resize = new ResizeObserver(() => fit.fit());
        resize.observe(element);
        disposeSession = () => { resize.disconnect(); input.dispose(); socket.close(); terminal.dispose(); };
        setRuntimeState('ready');
      })
      .catch(() => { if (!disposed) setRuntimeState('error'); });
    return () => {
      disposed = true;
      disposeSession?.();
      element.replaceChildren();
    };
  }, [websocketPath]);
  const english = window.RemoteeI18n?.getLanguage() === 'en';
  return <div className="stack-terminal-shell"><header><strong>{service}</strong><button className="button button-secondary button-small" type="button" onClick={onClose}>Close</button></header>{runtimeState === 'loading' ? <div className="stack-terminal-runtime-state" role="status">{english ? 'Loading terminal runtime…' : 'Đang tải terminal…'}</div> : null}{runtimeState === 'error' ? <div className="notice stack-terminal-runtime-state" role="alert">{english ? 'Unable to load terminal runtime.' : 'Không thể tải terminal runtime.'}</div> : null}<div className="stack-terminal-host" ref={host} aria-busy={runtimeState === 'loading'} /></div>;
}

function CardTitle({ icon, title, detail }: { icon: React.ReactNode; title: string; detail: string }) { return <header className="stack-automation-card-title"><span>{icon}</span><div><h5>{title}</h5><p>{detail}</p></div></header>; }
function Credential({ label, value }: { label: string; value: string }) { return <div><span>{label}</span><code>{value}</code><button className="icon-button" type="button" onClick={() => void navigator.clipboard.writeText(value)}><Copy /></button></div>; }
function parseCommand(value: string): string[] { const parsed: unknown = JSON.parse(value); if (!Array.isArray(parsed) || !parsed.length || parsed.some((item) => typeof item !== 'string' || !item.trim())) throw new Error('Command must be a non-empty JSON string array.'); return parsed; }
function asRecord(value: unknown): Record<string, unknown> { return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}; }
function errorText(error: unknown) { return error instanceof Error ? error.message : String(error); }
function showError(error: unknown) { toast(errorText(error)); }
