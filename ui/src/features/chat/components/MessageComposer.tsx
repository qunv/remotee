import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { FolderOpen, Paperclip, Send } from 'lucide-react';
import type { ChatStorageAttachment, SendChatMessageInput } from '../chat-api';
import { chatToast } from '../chat-feedback';
import { useChatTyping } from '../hooks/useChatTyping';
import { PendingAttachments } from './PendingAttachments';
import { StoragePickerDialog } from './StoragePickerDialog';

export function MessageComposer({ conversationId, busy, onSend, compact = false }: {
  conversationId: number | null;
  busy: boolean;
  onSend: (input: SendChatMessageInput) => Promise<void>;
  compact?: boolean;
}) {
  const [content, setContent] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [storageFiles, setStorageFiles] = useState<ChatStorageAttachment[]>([]);
  const [storageOpen, setStorageOpen] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const typing = useChatTyping(conversationId);
  const total = files.length + storageFiles.length;
  const enabled = Boolean(conversationId && !busy);

  const addFiles = (incoming: FileList | null) => {
    if (!incoming) return;
    let skipped = 0;
    setFiles((current) => {
      const next = [...current];
      for (const file of Array.from(incoming)) {
        if (next.length + storageFiles.length >= 10) { skipped += 1; continue; }
        if (next.some((item) => item.name === file.name && item.size === file.size && item.lastModified === file.lastModified)) continue;
        next.push(file);
      }
      return next;
    });
    if (skipped) chatToast('Một số tệp đã bị bỏ qua vì mỗi tin nhắn chỉ gửi tối đa 10 tệp.', 'warning');
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const value = content.trim();
    if (!conversationId || (!value && total === 0) || busy) return;
    typing.stop(conversationId);
    try {
      await onSend({ conversationId, content: value, files, storageFiles });
      setContent('');
      setFiles([]);
      setStorageFiles([]);
    } catch (error) {
      chatToast(error instanceof Error ? error.message : 'Không thể gửi tin nhắn.');
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  };

  return (
    <>
      <form className={compact ? 'chat-pip-composer' : 'chat-composer'} onSubmit={(event) => void submit(event)}>
        <PendingAttachments
          files={files}
          storageFiles={storageFiles}
          onRemoveFile={(index) => setFiles((current) => current.filter((_, currentIndex) => currentIndex !== index))}
          onRemoveStorage={(index) => setStorageFiles((current) => current.filter((_, currentIndex) => currentIndex !== index))}
          compact={compact}
        />
        <div className={compact ? 'chat-pip-composer-row' : 'chat-composer-box'}>
          <textarea
            id={compact ? 'chat-pip-input' : 'chat-message-input'}
            rows={1}
            maxLength={4000}
            placeholder="Viết tin nhắn…"
            disabled={!enabled}
            value={content}
            onChange={(event) => {
              setContent(event.target.value);
              typing.update(Boolean(event.target.value));
            }}
            onBlur={() => typing.stop(conversationId)}
            onKeyDown={handleKeyDown}
          />
          <div className={compact ? 'chat-pip-tools' : 'chat-composer-actions'}>
            <div className={compact ? 'chat-pip-composer-tools' : 'chat-composer-tools'}>
              <button className={compact ? 'chat-pip-tool-button' : 'chat-tool-button'} type="button" onClick={() => fileInput.current?.click()} disabled={!enabled || total >= 10} title="Chọn tệp từ thiết bị">
                <Paperclip /><span>{compact ? null : 'Tệp máy'}</span>
              </button>
              <button className={compact ? 'chat-pip-tool-button' : 'chat-tool-button'} type="button" onClick={() => setStorageOpen(true)} disabled={!enabled || total >= 10} title="Chọn tệp từ Storage">
                <FolderOpen /><span>{compact ? null : 'Storage'}</span>
              </button>
              <input ref={fileInput} className="hidden" type="file" multiple onChange={(event) => { addFiles(event.target.files); event.target.value = ''; }} />
            </div>
            {!compact ? <span className="chat-composer-hint">Enter để gửi · Shift + Enter xuống dòng</span> : null}
            <button className={compact ? 'chat-pip-send' : 'button button-primary chat-send-button'} type="submit" disabled={!enabled || (!content.trim() && total === 0)} aria-label="Gửi tin nhắn">
              {!compact ? <span className="chat-send-label">{busy ? 'Đang gửi…' : 'Gửi'}</span> : null}<Send />
            </button>
          </div>
        </div>
      </form>
      <StoragePickerDialog
        open={storageOpen}
        selected={storageFiles}
        remaining={10 - files.length - storageFiles.length}
        onSelect={(item) => setStorageFiles((current) => current.some((entry) => entry.path === item.path) ? current : [...current, item])}
        onClose={() => setStorageOpen(false)}
      />
    </>
  );
}
