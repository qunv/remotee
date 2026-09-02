import { Check, Minus, ShieldCheck } from 'lucide-react';
import { permissionRows } from '../access-model';

export function PermissionMatrix() {
  return (
    <section className="panel react-access-permissions">
      <header><span><ShieldCheck /></span><div><p className="eyebrow">ROLE CAPABILITIES</p><h3>Permission matrix</h3><p className="muted">Quyền mặc định của từng role trước khi áp dụng site scope.</p></div></header>
      <div className="table-wrap" tabIndex={0} aria-label="Ma trận quyền truy cập"><table><thead><tr><th>Capability</th><th>Admin</th><th>Operator</th><th>Viewer</th></tr></thead><tbody>
        {permissionRows.map((row) => <tr key={row.capability}><td>{row.capability}</td>{(['admin', 'operator', 'viewer'] as const).map((role) => <td className={row[role] ? 'is-allowed' : 'is-denied'} key={role}>{row[role] ? <Check aria-label="Cho phép" /> : <Minus aria-label="Không cho phép" />}</td>)}</tr>)}
      </tbody></table></div>
    </section>
  );
}
