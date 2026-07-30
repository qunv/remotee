import { useEffect } from 'react';
import { X } from 'lucide-react';
import type { ChatAttachment } from '../chat-api';

export function ImageLightbox({ attachment, onClose }: { attachment: ChatAttachment | null; onClose: () => void }) {
  useEffect(() => {
    if (!attachment) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); onClose(); } };
    document.addEventListener('keydown', close, true);
    return () => document.removeEventListener('keydown', close, true);
  }, [attachment, onClose]);
  if (!attachment) return null;
  return (
    <div id="react-chat-image-lightbox" className="chat-image-lightbox" role="dialog" aria-modal="true" aria-labelledby="react-chat-image-caption" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <button className="chat-image-lightbox-close" type="button" onClick={onClose} aria-label="Đóng ảnh"><X /></button>
      <figure className="chat-image-lightbox-content">
        <img src={attachment.url} alt={attachment.name} />
        <figcaption id="react-chat-image-caption">{attachment.name}</figcaption>
      </figure>
    </div>
  );
}
