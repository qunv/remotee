import {
  Archive,
  Braces,
  Database,
  File,
  FileAudio,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Folder,
  Presentation,
} from 'lucide-react';
import type { FileItem } from '../files-api';
import { visualType } from '../files-model';

export function FileIcon({ item, large = false }: { item: FileItem; large?: boolean }) {
  const type = visualType(item);
  const Icon = {
    folder: Folder,
    image: FileImage,
    video: FileVideo,
    audio: FileAudio,
    pdf: FileText,
    word: FileText,
    spreadsheet: FileSpreadsheet,
    presentation: Presentation,
    archive: Archive,
    code: Braces,
    database: Database,
    text: FileText,
    file: File,
  }[type];
  return <span className={`react-file-icon is-${type}${large ? ' is-large' : ''}`} aria-hidden="true"><Icon /></span>;
}
