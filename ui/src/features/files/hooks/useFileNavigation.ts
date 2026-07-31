import { useCallback, useEffect, useMemo, useState } from 'react';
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
    const current = `${window.location.pathname}${window.location.search}`;
    if (history === 'replace') window.history.replaceState({ screen: 'files', fileVolumeId: nextVolume, filePath: normalized }, '', target);
    else if (current !== target) window.history.pushState({ screen: 'files', fileVolumeId: nextVolume, filePath: normalized }, '', target);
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

  const open = useCallback((nextPath: string) => updateLocation(volume, nextPath), [updateLocation, volume]);
  const up = useCallback(() => updateLocation(volume, parentDirectory(path)), [path, updateLocation, volume]);
  const selectVolume = useCallback((nextVolume: string) => updateLocation(nextVolume, ''), [updateLocation]);
  const reveal = useCallback((nextVolume: string, itemPath: string) => updateLocation(nextVolume, parentDirectory(itemPath)), [updateLocation]);
  const replace = useCallback((nextVolume: string, nextPath: string) => updateLocation(nextVolume, nextPath, 'replace'), [updateLocation]);

  return useMemo(() => ({ volume, path, open, up, selectVolume, reveal, replace }), [open, path, replace, reveal, selectVolume, up, volume]);
}
