import { useRef, useState, type DragEvent } from 'react';

const remoteeDragType = 'application/x-remotee-file';

export function useExternalFileDrop(options: { enabled: boolean; onUpload: (files: FileList) => void }) {
  const [visible, setVisible] = useState(false);
  const depth = useRef(0);
  const external = (event: DragEvent<HTMLElement>) => event.dataTransfer.types.includes('Files') && !event.dataTransfer.types.includes(remoteeDragType);

  return {
    visible,
    onDragEnter: (event: DragEvent<HTMLElement>) => {
      if (!options.enabled || !external(event)) return;
      event.preventDefault();
      event.stopPropagation();
      depth.current += 1;
      setVisible(true);
    },
    onDragOver: (event: DragEvent<HTMLElement>) => {
      if (!options.enabled || !external(event)) return;
      event.preventDefault();
      event.stopPropagation();
    },
    onDragLeave: (event: DragEvent<HTMLElement>) => {
      if (!external(event)) return;
      event.stopPropagation();
      depth.current = Math.max(0, depth.current - 1);
      if (!depth.current) setVisible(false);
    },
    onDrop: (event: DragEvent<HTMLElement>) => {
      if (!options.enabled || !external(event)) return;
      event.preventDefault();
      event.stopPropagation();
      depth.current = 0;
      setVisible(false);
      if (event.dataTransfer.files.length) options.onUpload(event.dataTransfer.files);
    },
  };
}
