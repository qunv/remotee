import { File, FolderOpen, X } from 'lucide-react';
import { formatBytes } from '../../files/files-model';
import type { ChatStorageAttachment } from '../chat-api';

export function PendingAttachments({ files, storageFiles, onRemoveFile, onRemoveStorage, compact = false }: {
  files: File[];
  storageFiles: ChatStorageAttachment[];
  onRemoveFile: (index: number) => void;
  onRemoveStorage: (index: number) => void;
  compact?: boolean;
}) {
  if (!files.length && !storageFiles.length) return null;
  return (
    <div className={`chat-pending-files${compact ? ' chat-pip-pending-files' : ''}`} aria-live="polite">
      {files.map((file, index) => (
        <PendingItem icon={<File />} name={file.name} meta={`${formatBytes(file.size)} · Tệp máy`} onRemove={() => onRemoveFile(index)} key={`file-${file.name}-${file.lastModified}`} />
      ))}
      {storageFiles.map((file, index) => (
        <PendingItem icon={<FolderOpen />} name={file.name} meta={`${formatBytes(file.size)} · Storage`} onRemove={() => onRemoveStorage(index)} key={`storage-${file.path}`} />
      ))}
    </div>
  );
}

function PendingItem({ icon, name, meta, onRemove }: { icon: React.ReactNode; name: string; meta: string; onRemove: () => void }) {
  return (
    <span className="chat-pending-file">
      <i>{icon}</i>
      <span><strong>{name}</strong><small>{meta}</small></span>
      <button type="button" onClick={onRemove} aria-label={`Bỏ tệp ${name}`}><X /></button>
    </span>
  );
}
