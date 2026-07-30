import { ExternalLink, Globe2, Pencil, Trash2 } from 'lucide-react';
import type { ManagedSite } from '../access-api';

export function SitesWorkspace({ sites, loading, busySiteId, onEdit, onDelete }: {
  sites: ManagedSite[];
  loading: boolean;
  busySiteId: number | null;
  onEdit: (site: ManagedSite) => void;
  onDelete: (site: ManagedSite) => void;
}) {
  return (
    <section className="panel react-access-workspace" data-access-workspace="sites">
      <header><div><p className="eyebrow">RESOURCE SCOPES</p><h3>Sites được quản lý</h3><p className="muted">Khai báo scope một lần rồi cấp trực tiếp trong hồ sơ người dùng.</p></div></header>
      <div id="sites-list" className="react-access-sites" aria-busy={loading}>
        {sites.map((site) => <article className="react-access-site-card" data-access-site-id={site.id} key={site.id}>
          <span className="react-access-site-icon"><Globe2 /></span>
          <div><div className="react-access-site-title"><strong>{site.displayName}</strong><span className={`state-pill ${site.active ? 'active-pill' : 'inactive-pill'}`}>{site.active ? 'Đang hoạt động' : 'Đã tắt'}</span></div><code>{site.siteKey}</code>{site.url ? <a href={site.url} target="_blank" rel="noopener noreferrer">{site.url}<ExternalLink /></a> : <small>Chưa cấu hình URL</small>}</div>
          <footer><button className="button button-small button-secondary" type="button" data-edit-site={site.id} onClick={() => onEdit(site)} disabled={busySiteId === site.id}><Pencil /> Sửa</button><button className="button button-small button-danger" type="button" data-delete-site={site.id} onClick={() => onDelete(site)} disabled={busySiteId === site.id}><Trash2 /> Xoá</button></footer>
        </article>)}
        {!loading && !sites.length ? <p className="empty-state">Chưa có site nào.</p> : null}
        {loading && !sites.length ? <p className="empty-state">Đang tải site…</p> : null}
      </div>
    </section>
  );
}
