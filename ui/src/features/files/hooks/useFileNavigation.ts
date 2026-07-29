import { useCallback, useEffect, useState } from 'react';
import { normalizeFilePath, parentDirectory } from '../files-model';

function readLocation(): { volume: string; path: string } {
  const search = new URLSearchParams(window.location.search);
  return { volume: search.get('volume') || 'samba', path: normalizeFilePath(search.get('path') || '') };
}

export function useFileNavigation() {
  const initial = readLocation();
  const [volume, setVolumeState] = useState(initial.volume);
  const [path, setPathState] = useState(initial.path);

  const updateLocation = useCallback((nextVolume: string, nextPath: string, history: 'push' | 'replace' = 'push') => {
    const normalized = normalizeFilePath(nextPath);
    const search = new URLSearchParams();
    if (nextVolume !== 'samba') search.set('volume', nextVolume);
    if (normalized) search.set('path', normalized);
    const target = `/files${search.size ? `?${search}` : ''}`;
    if (history === 'replace') window.history.replaceState({ screen: 'files', fileVolumeId: nextVolume, filePath: normalized }, '', target);
    else window.history.pushState({ screen: 'files', fileVolumeId: nextVolume, filePath: normalized }, '', target);
    setVolumeState(nextVolume);
    setPathState(normalized);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const next = readLocation();
      setVolumeState(next.volume);
      setPathState(next.path);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  return {
    volume,
    path,
    open: (nextPath: string) => updateLocation(volume, nextPath),
    up: () => updateLocation(volume, parentDirectory(path)),
    selectVolume: (nextVolume: string) => updateLocation(nextVolume, ''),
    reveal: (nextVolume: string, itemPath: string) => updateLocation(nextVolume, parentDirectory(itemPath)),
    replace: (nextVolume: string, nextPath: string) => updateLocation(nextVolume, nextPath, 'replace'),
  };
}
