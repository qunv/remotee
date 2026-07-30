import { Users } from 'lucide-react';
import { chatInitials } from '../chat-model';

export function ChatAvatar({ name, group = false, className = '' }: { name: string; group?: boolean; className?: string }) {
  return (
    <span className={`chat-avatar${group ? ' is-group' : ''}${className ? ` ${className}` : ''}`} aria-hidden="true">
      {group ? <Users /> : chatInitials(name)}
    </span>
  );
}
