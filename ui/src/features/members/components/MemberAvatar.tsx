import { memberInitials } from '../members-model';

export function MemberAvatar({ name, url, large = false }: { name: string; url?: string; large?: boolean }) {
  return (
    <span className={`react-member-avatar${url ? ' has-image' : ''}${large ? ' is-large' : ''}`} aria-hidden="true">
      {url ? <img src={url} alt="" loading="lazy" /> : memberInitials(name)}
    </span>
  );
}
