import { useEffect } from 'react';
import type { FileItem } from '../files-api';

export function useFilesModalLifecycle({ previewItem, infoItem, mutationOpen, moveOpen, editorOpen, closePreview, closeInfo, closeMutation, closeMove, closeEditor }: {
  previewItem: FileItem | null;
  infoItem: FileItem | null;
  mutationOpen: boolean;
  moveOpen: boolean;
  editorOpen: boolean;
  closePreview: () => void;
  closeInfo: () => void;
  closeMutation: () => void;
  closeMove: () => void;
  closeEditor: () => void;
}) {
  const modalOpen = Boolean(previewItem || infoItem || mutationOpen || moveOpen || editorOpen);
  useEffect(() => {
    document.body.classList.toggle('react-domain-modal-open', modalOpen);
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !modalOpen) return;
      if (!document.querySelector('#security-reauth-modal')?.classList.contains('hidden')) return;
      if (document.querySelector('#file-workflow-modal-host:not(.hidden)')) return;
      if (editorOpen) closeEditor();
      else if (moveOpen) closeMove();
      else if (mutationOpen) closeMutation();
      else if (previewItem) closePreview();
      else closeInfo();
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    document.addEventListener('keydown', closeOnEscape, true);
    return () => {
      document.body.classList.remove('react-domain-modal-open');
      document.removeEventListener('keydown', closeOnEscape, true);
    };
  }, [closeEditor, closeInfo, closeMove, closeMutation, closePreview, editorOpen, modalOpen, moveOpen, mutationOpen, previewItem]);
}
