import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { canvas, toBlob } from '../shared/imaging';
import { isVideo, mayMove } from '../shared/Motion';
import { boxStyle, BUILT_IN_CLIPS, builtInClip, hasOwnText, pageInfo, zoneBox } from '../shared/pages';
import type { PageKey } from '../shared/types';
import { readClip } from '../shared/videoCanvas';
import { engine } from './engine';

export const useEngine = () => useSyncExternalStore(engine.subscribe, engine.get);

const onResize = (f: () => void) => { addEventListener('resize', f); return () => removeEventListener('resize', f); };
/** Follows the screen when the tablet turns or its system bars come and go. */
export const useScreenRatio = () => useSyncExternalStore(onResize, () => innerWidth / innerHeight);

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
  /** Length of a clip, when known. */
  seconds: number;
}
/** Kept for the life of the app, so a page never flashes the built-in design while its picture loads. */
const pictures = new Map<string, Promise<Picture | null>>();
const ready = new Map<string, Picture>();
/** Videos that did not open. A phone may allow them once the guest has touched the screen. */
const refused = new Map<string, PageKey>();
let retries = 3;

const builtIn = (page: PageKey) => (BUILT_IN_CLIPS[page] ? `built-in:${page}` : null);

async function open(page: PageKey, path: string): Promise<Picture | null> {
  const blob = path === builtIn(page) ? await builtInClip(page).catch(() => null) : await engine.background(page);
  if (!blob) { pictures.delete(path); return null; } // not downloaded yet, so worth another try
  try {
    let p: Picture;
    if (isVideo(blob)) {
      const clip = await readClip(blob);
      p = { url: URL.createObjectURL(clip.still), ratio: clip.ratio, motion: blob, seconds: clip.seconds };
    } else {
      const img = await createImageBitmap(blob);
      const moves = mayMove(blob);
      let still = blob;
      if (moves) { // the blurred edges must not move too, which would be slow
        const { el, ctx } = canvas(img.width, img.height);
        ctx.drawImage(img, 0, 0);
        still = await toBlob(el);
      }
      p = {
        url: URL.createObjectURL(still), ratio: img.width / img.height, motion: moves ? blob : undefined,
        seconds: path === builtIn(page) ? BUILT_IN_CLIPS[page]!.seconds : 0,
      };
      img.close();
    }
    ready.set(path, p);
    return p;
  } catch (e) {
    if (blob && isVideo(blob)) refused.set(path, page);
    void engine.log('warn', 'BACKGROUND_UNREADABLE', `This device cannot show the ${page} background: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

function loadPicture(page: PageKey, path: string) {
  let p = pictures.get(path);
  if (!p) { p = open(page, path); pictures.set(path, p); }
  return p;
}

function retryRefused() {
  if (!refused.size || retries <= 0) return;
  retries--;
  for (const [path, page] of refused) { pictures.delete(path); void loadPicture(page, path); }
  refused.clear();
}

/** Fetches every page's picture ahead of time. */
export function usePreloadedPages() {
  const { backgrounds } = useEngine().settings;
  useEffect(() => {
    for (const page of Object.keys(BUILT_IN_CLIPS) as PageKey[]) void loadPicture(page, builtIn(page)!);
    for (const [page, path] of Object.entries(backgrounds)) if (path) void loadPicture(page as PageKey, path);
  }, [backgrounds]);
  useEffect(() => {
    addEventListener('click', retryRefused, true);
    return () => removeEventListener('click', retryRefused, true);
  }, []);
}

/** What a page looks like: the built-in design, or the admin's picture with or without its own text and buttons. */
export function usePage(page: PageKey) {
  const { settings } = useEngine();
  const own = settings.backgrounds[page];
  const [failed, setFailed] = useState<string[]>([]);
  const [, loaded] = useState(0);
  // The admin's picture first, then the clip that ships with the app, then the drawn design.
  const path = [own, builtIn(page)].find((p) => p && !failed.includes(p)) ?? null;
  useEffect(() => {
    if (!path || ready.has(path)) return;
    let live = true;
    void loadPicture(page, path).then((p) => {
      if (!live) return;
      if (p) loaded((n) => n + 1);
      else setFailed((f) => [...f, path]);
    });
    return () => { live = false; };
  }, [page, path]);
  const picture = path ? ready.get(path) : undefined;
  return {
    page, picture,
    loading: Boolean(path) && !picture,
    ownText: Boolean(picture) && (path !== own || hasOwnText(settings, page)),
    zone: (key: string) => boxStyle(zoneBox(settings, page, key)),
    box: (key: string) => zoneBox(settings, page, key),
    boxes: pageInfo(page).zones.map((z) => zoneBox(settings, page, z.key)),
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
