import { useMemo } from 'react';
import filesDocument from '../../../../legacy/screens/files.html?raw';

const retainedWorkflowIds = ['file-share-history-modal', 'share-modal'];

function extractWorkflowMarkup(source: string): string {
  const documentNode = new DOMParser().parseFromString(source, 'text/html');
  const sourceHost = documentNode.querySelector<HTMLElement>('#file-workflow-modal-host');
  if (!sourceHost) return '';
  const host = sourceHost.cloneNode(false) as HTMLElement;
  retainedWorkflowIds.forEach((id) => {
    const panel = documentNode.getElementById(id);
    if (panel) host.append(panel.cloneNode(true));
  });
  return host.outerHTML;
}

export function LegacyFileWorkflows() {
  const markup = useMemo(() => extractWorkflowMarkup(filesDocument), []);
  return <div className="react-legacy-file-workflows" data-react-legacy-file-workflows dangerouslySetInnerHTML={{ __html: markup }} />;
}
