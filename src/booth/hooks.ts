import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { PageKey } from '../shared/types';
import { engine } from './engine';

export const useEngine = () => useSyncExternalStore(engine.subscribe, engine.get);

export function useBlobUrl(blob: Blob | null | undefined) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!blob) { setUrl(undefined); return; }
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

export function useBackground(page: PageKey) {
  const path = useEngine().settings.backgrounds[page];
  const [blob, setBlob] = useState<Blob | null>(null);
  useEffect(() => {
    let live = true;
    void engine.background(page).then((b) => { if (live) setBlob(b); });
    return () => { live = false; };
  }, [page, path]);
  return useBlobUrl(blob);
}

/** Counts down from `seconds`, restarting on any touch, and calls onIdle at zero. Null pauses it. */
export function useIdle(seconds: number | null, onIdle: () => void, resetOnTouch = true) {
  const [left, setLeft] = useState(seconds ?? 0);
  const cb = useRef(onIdle);
  cb.current = onIdle;
  useEffect(() => {
    if (seconds === null) return;
    let end = Date.now() + seconds * 1000;
    setLeft(seconds);
    const t = setInterval(() => {
      const n = Math.ceil((end - Date.now()) / 1000);
      setLeft(Math.max(0, n));
      if (n <= 0) { clearInterval(t); cb.current(); }
    }, 250);
    const touch = () => { end = Date.now() + seconds * 1000; setLeft(seconds); };
    if (resetOnTouch) addEventListener('pointerdown', touch, true);
    return () => { clearInterval(t); removeEventListener('pointerdown', touch, true); };
  }, [seconds, resetOnTouch]);
  return left;
}
