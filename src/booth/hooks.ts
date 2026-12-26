import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { isVideo, mayMove } from '../shared/Motion';
import { boxStyle, hasOwnText, zoneBox } from '../shared/pages';
import type { PageKey } from '../shared/types';
import { readClip } from '../shared/videoCanvas';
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

interface Picture {
  /** A still: the picture itself, or the first frame of a clip. */
  url: string;
  ratio: number;
  /** Set when the picture may move. */
  motion?: Blob;
  /** Length of a video, when known. */
  seconds: number;
}
/** Kept for the life of the app, so a page never flashes the built-in design while its picture loads. */
const pictures = new Map<string, Promise<Picture | null>>();
const ready = new Map<string, Picture>();

async function open(page: PageKey, path: string): Promise<Picture | null> {
  const blob = await engine.background(page);
  if (!blob) { pictures.delete(path); return null; } // not downloaded yet, so worth another try
  try {
    let p: Picture;
    if (isVideo(blob)) {
      const clip = await readClip(blob);
      p = { url: URL.createObjectURL(clip.still), ratio: clip.ratio, motion: blob, seconds: clip.seconds };
    } else {
      const img = await createImageBitmap(blob);
      p = { url: URL.createObjectURL(blob), ratio: img.width / img.height, motion: mayMove(blob) ? blob : undefined, seconds: 0 };
      img.close();
    }
    ready.set(path, p);
    return p;
  } catch (e) {
    void engine.log('warn', 'BACKGROUND_UNREADABLE', `This device cannot show the ${page} background: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

function loadPicture(page: PageKey, path: string) {
  let p = pictures.get(path);
  if (!p) { p = open(page, path); pictures.set(path, p); }
  return p;
}

/** Fetches every page's picture ahead of time. */
export function usePreloadedPages() {
  const { backgrounds } = useEngine().settings;
  useEffect(() => {
    for (const [page, path] of Object.entries(backgrounds)) if (path) void loadPicture(page as PageKey, path);
  }, [backgrounds]);
}

/** What a page looks like: the built-in design, or the admin's picture with or without its own text and buttons. */
export function usePage(page: PageKey) {
  const { settings } = useEngine();
  const path = settings.backgrounds[page];
  const [result, setResult] = useState<{ path: string; ok: boolean } | null>(null);
  useEffect(() => {
    if (!path) return;
    let live = true;
    void loadPicture(page, path).then((p) => { if (live) setResult({ path, ok: Boolean(p) }); });
    return () => { live = false; };
  }, [page, path]);
  const picture = path ? ready.get(path) : undefined;
  const loading = Boolean(path) && !picture && !(result?.path === path && !result.ok);
  return {
    page, picture, loading,
    ownText: Boolean(picture) && hasOwnText(settings, page),
    zone: (key: string) => boxStyle(zoneBox(settings, page, key)),
  };
}
export type PageLook = ReturnType<typeof usePage>;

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
