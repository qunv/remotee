import { Download, File } from 'lucide-react';
import { formatBytes } from '../../files/files-model';
import type { ChatAttachment } from '../chat-api';
import { isAudioAttachment, isImageAttachment, isVideoAttachment } from '../chat-model';

export function AttachmentList({ attachments, onOpenImage, compact = false }: {
  attachments: ChatAttachment[];
  onOpenImage: (attachment: ChatAttachment) => void;
  compact?: boolean;
}) {
  if (!attachments.length) return null;
  return (
    <div className={`chat-attachments${compact ? ' is-compact' : ''}`}>
      {attachments.map((attachment) => (
        <AttachmentItem attachment={attachment} onOpenImage={onOpenImage} key={attachment.id} />
      ))}
    </div>
  );
}

function AttachmentItem({ attachment, onOpenImage }: {
  attachment: ChatAttachment;
  onOpenImage: (attachment: ChatAttachment) => void;
}) {
  const meta = `${formatBytes(attachment.size)}${attachment.source === 'samba' ? ' · Storage' : ''}`;
  if (isImageAttachment(attachment.mimeType)) {
    return (
      <figure className="chat-media">
        <button className="chat-image-preview" type="button" onClick={() => onOpenImage(attachment)} aria-label={`Mở ảnh ${attachment.name}`}>
          <img src={attachment.url} alt={attachment.name} loading="lazy" />
        </button>
        <figcaption><span title={attachment.name}>{attachment.name}</span><small>{meta}</small></figcaption>
      </figure>
    );
  }
  if (isVideoAttachment(attachment.mimeType)) {
    return (
      <figure className="chat-media chat-video">
        <video src={attachment.url} controls preload="metadata" />
        <figcaption><a href={attachment.downloadUrl} download>{attachment.name}</a><small>{meta}</small></figcaption>
      </figure>
    );
  }
  if (isAudioAttachment(attachment.mimeType)) {
    return (
      <figure className="chat-media chat-audio">
        <audio src={attachment.url} controls preload="metadata" />
        <figcaption><a href={attachment.downloadUrl} download>{attachment.name}</a><small>{meta}</small></figcaption>
      </figure>
    );
  }
  return (
    <a className="chat-file-card" href={attachment.downloadUrl} download={attachment.name}>
      <span><File /></span>
      <span><strong>{attachment.name}</strong><small>{meta}</small></span>
      <Download />
    </a>
  );
}
