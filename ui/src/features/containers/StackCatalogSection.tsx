import { useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Box, ChevronDown, Copy, Database, Layers3, Rocket, Server, X } from 'lucide-react';
import { useStandaloneI18n } from '../i18n/useStandaloneI18n';
import { dockerApi, type CatalogTemplate } from './docker-api';
import { toast } from './docker-ui';

interface Props {
  canOperate: boolean;
  onInstalled: (id: number) => Promise<void>;
}

export function StackCatalogSection({ canOperate, onInstalled }: Props) {
  const { tx } = useStandaloneI18n();
  const query = useQuery({ queryKey: ['docker', 'catalog'], queryFn: dockerApi.catalog });
  const [selected, setSelected] = useState<CatalogTemplate | null>(null);
  const templateSummary = query.data
    ? `${query.data.items.length} templates · manifest v${query.data.version}`
    : tx('common.loading', 'Đang tải…', 'Loading…');

  return <details className="stack-catalog-section">
    <summary className="stack-catalog-summary">
      <span className="stack-disclosure-icon"><Rocket /></span>
      <span className="stack-disclosure-copy">
        <strong>{tx('docker.oneClickServices', 'Cài nhanh từ Service Catalog', 'Quick install from Service Catalog')}</strong>
        <small>{tx('docker.catalogDisclosureDetail', 'Mở khi cần tạo ứng dụng từ template có version.', 'Open when you need a versioned application template.')}</small>
      </span>
      <span className="stack-disclosure-meta">{templateSummary}</span>
      <ChevronDown className="stack-disclosure-chevron" />
    </summary>
    <div className="stack-catalog-content">
      {query.error ? <div className="notice">{query.error instanceof Error ? query.error.message : String(query.error)}</div> : null}
      <div className="stack-catalog-grid">{query.data?.items.map((item) => <button className="stack-catalog-item" type="button" key={item.slug} onClick={() => setSelected(item)} disabled={!canOperate}>
        <span><CatalogIcon category={item.category} /></span>
        <div><strong>{item.name}</strong><small>{item.category} · {item.version}</small><p>{item.description}</p></div>
      </button>)}</div>
    </div>
    {selected ? <CatalogInstallModal template={selected} onClose={() => setSelected(null)} onInstalled={onInstalled} /> : null}
  </details>;
}

function CatalogInstallModal({ template, onClose, onInstalled }: { template: CatalogTemplate; onClose: () => void; onInstalled: (id: number) => Promise<void> }) {
  const { tx } = useStandaloneI18n();
  const [key, setKey] = useState(template.slug);
  const [name, setName] = useState(template.name);
  const [description, setDescription] = useState(template.description);
  const [environment, setEnvironment] = useState<Record<string, string>>(template.environment);
  const [deploy, setDeploy] = useState(true);
  const [generated, setGenerated] = useState<Record<string, string> | null>(null);
  useEffect(() => { setKey(template.slug); setName(template.name); setDescription(template.description); setEnvironment(template.environment); setGenerated(null); }, [template]);
  const install = useMutation({
    mutationFn: () => dockerApi.installCatalog(template.slug, { key: key.trim().toLowerCase(), name: name.trim(), description: description.trim(), environment, deploy }),
    onSuccess: async (result) => {
      setGenerated(result.generatedSecrets);
      toast(tx('docker.catalogInstalled', 'Đã tạo stack từ catalog.', 'Stack created from catalog.'), 'success');
      if (typeof result.id === 'number') await onInstalled(result.id);
    },
    onError: (error) => toast(error instanceof Error ? error.message : String(error)),
  });
  return <div className="modal-backdrop react-modal-backdrop" role="presentation"><div className="modal-panel react-modal-panel"><div className="modal-card stack-catalog-modal"><header className="modal-heading"><div><p className="eyebrow">{template.category}</p><h3>{template.name} <small>{template.version}</small></h3><p className="muted">{template.description}</p></div><button className="icon-button" type="button" onClick={onClose}><X /></button></header>
    <div className="form-grid"><label>{tx('docker.composeProjectKey', 'Mã project Compose', 'Compose project key')}<input value={key} onChange={(event) => setKey(event.target.value)} pattern="[a-z0-9][a-z0-9_-]+" /></label><label>{tx('docker.applicationName', 'Tên ứng dụng', 'Application name')}<input value={name} onChange={(event) => setName(event.target.value)} /></label></div><label>{tx('docker.description', 'Mô tả', 'Description')}<textarea rows={2} value={description} onChange={(event) => setDescription(event.target.value)} /></label>
    {Object.keys(environment).length ? <section className="stack-catalog-env"><strong>Environment</strong><div className="form-grid">{Object.entries(environment).map(([envName, value]) => <label key={envName}>{envName}<input value={value} onChange={(event) => setEnvironment((current) => ({ ...current, [envName]: event.target.value }))} /></label>)}</div></section> : null}
    <div className="stack-catalog-manifest"><span><Layers3 />Compose validated</span><span><Database />Persistent volumes</span><span><Server />Health policy</span><span><Box />Pinned {template.slug}@{template.version}</span></div>
    {generated && Object.keys(generated).length ? <div className="stack-automation-secret"><strong>{tx('docker.generatedSecretsOnce', 'Generated secrets — chỉ hiển thị lần này', 'Generated secrets — shown once')}</strong>{Object.entries(generated).map(([secret, value]) => <div key={secret}><span>{secret}</span><code>{value}</code><button className="icon-button" type="button" onClick={() => void navigator.clipboard.writeText(value)}><Copy /></button></div>)}</div> : null}
    <label className="checkbox-label"><input type="checkbox" checked={deploy} onChange={(event) => setDeploy(event.target.checked)} />{tx('docker.deployAfterSave', 'Deploy ngay sau khi lưu', 'Deploy immediately after saving')}</label>
    <footer className="modal-actions"><button className="button button-secondary" type="button" onClick={onClose}>{tx('common.close', 'Đóng', 'Close')}</button><button className="button button-primary" type="button" onClick={() => install.mutate()} disabled={!key.trim() || !name.trim() || install.isPending}>{install.isPending ? tx('docker.creatingStack', 'Đang tạo stack…', 'Creating stack…') : tx('docker.installTemplate', 'Cài template', 'Install template')}</button></footer>
  </div></div></div>;
}

function CatalogIcon({ category }: { category: string }) { if (category === 'database') return <Database />; if (category === 'web') return <Layers3 />; return <Server />; }
