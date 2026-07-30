import { ShieldCheck, UserCheck, UserCog, Users } from 'lucide-react';
import type { AccessUser } from '../access-api';
import { accessSummary } from '../access-model';

export function AccessSummary({ users }: { users: AccessUser[] }) {
  const summary = accessSummary(users);
  const items = [
    { id: 'user-total', label: 'Tổng tài khoản', value: summary.total, icon: Users },
    { id: 'user-admin-count', label: 'Administrators', value: summary.administrators, icon: UserCog },
    { id: 'user-active-count', label: 'Đang hoạt động', value: summary.active, icon: UserCheck },
    { id: 'user-scoped-count', label: 'Có site scope', value: summary.scoped, icon: ShieldCheck },
  ];
  return (
    <section className="react-access-summary" aria-label="Tổng quan phân quyền">
      {items.map(({ id, label, value, icon: Icon }) => <article key={id}><span><Icon /></span><div><strong id={id}>{value}</strong><small>{label}</small></div></article>)}
      <p><strong>Least privilege:</strong> Admin quản lý access và security; Operator vận hành workload; Viewer chỉ quan sát. Site access giới hạn phạm vi tài nguyên được cấp.</p>
    </section>
  );
}
