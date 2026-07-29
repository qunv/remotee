import { useMemo } from 'react';
import filesDocument from '../../../../legacy/screens/files.html?raw';

function extractWorkflowMarkup(source: string): string {
  const documentNode = new DOMParser().parseFromString(source, 'text/html');
  const selectors = [
    '#file-upload-progress',
    '#file-drop-overlay',
    '#file-workflow-modal-host',
    '#file-context-menu',
    '#file-viewer-modal-host',
    '#folder-upload-input',
    '#file-upload-input',
  ];
  return selectors.map((selector) => documentNode.querySelector(selector)?.outerHTML ?? '').join('');
}

export function LegacyFileWorkflows() {
  const markup = useMemo(() => extractWorkflowMarkup(filesDocument), []);
  return <div className="react-legacy-file-workflows" data-react-legacy-file-workflows dangerouslySetInnerHTML={{ __html: markup }} />;
}
