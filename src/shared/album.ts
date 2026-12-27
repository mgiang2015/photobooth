import { downloadZip } from 'client-zip';
import type { Shot } from './types';

const HOUR = 3600_000;
/** Photos further apart than this belong to different events. */
const EVENT_GAP = 6 * HOUR;
/** Phones and older computers struggle with much larger files. */
const PART_BYTES = 300 * 1024 * 1024;
const AT_ONCE = 4;

/** Guesses when the latest event was, in whole hours. While it may still be running, the end leaves room for more photos. */
export function lastEvent(times: string[], now = Date.now()): { from: Date; to: Date } | null {
  const t = times.map((x) => Date.parse(x)).sort((a, b) => b - a);
  if (!t.length) return null;
  let i = 0;
  while (i + 1 < t.length && t[i] - t[i + 1] <= EVENT_GAP) i++;
  const end = now < t[0] + EVENT_GAP ? t[0] + EVENT_GAP : t[0] + 1;
  return { from: new Date(Math.floor(t[i] / HOUR) * HOUR), to: new Date(Math.ceil(end / HOUR) * HOUR) };
}

const two = (n: number) => String(n).padStart(2, '0');

/** The local time in the form a datetime-local input wants. */
export const toInput = (d: Date) =>
  `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;

/** File names that sort by time and never collide, also with two booths at one event. */
export const fileName = (index: number, createdAt: string, kind: string) =>
  `${String(index + 1).padStart(4, '0')}_${toInput(new Date(createdAt)).replace('T', '_').replace(':', '-')}_${kind}.jpg`;

export const zipName = (event: string, part?: number) =>
  `${event.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || 'photobooth'}${part ? ` part ${part}` : ''}.zip`;

/** Null when the picture was deleted meanwhile. */
async function fetchPicture(url: string): Promise<Blob | null> {
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(url);
      if (r.ok) return await r.blob();
      if (r.status < 500 && r.status !== 429) return null;
      throw new Error(`The server answered ${r.status}.`);
    } catch (e) {
      if (attempt === 4) throw new Error('The download stopped. Check your connection and try again.', { cause: e });
      await new Promise((ok) => setTimeout(ok, attempt * 1500));
    }
  }
}

function save(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

export interface ZipResult { pictures: number; missing: number; parts: number }

/** Saves an event as one zip file, or as several when it is large. Pages are asked for one by one, so their links stay fresh. */
export async function saveZip(
  event: string, pages: AsyncIterable<Shot[]>, singles: boolean, onProgress: (sessions: number) => void, partBytes = PART_BYTES,
): Promise<ZipResult> {
  let files: File[] = [], bytes = 0, parts = 0, pictures = 0, missing = 0, sessions = 0;
  const flush = async (last: boolean) => {
    if (!files.length) return;
    parts++;
    const zip = await downloadZip(files).blob();
    save(zip, zipName(event, last && parts === 1 ? undefined : parts));
    files = [];
    bytes = 0;
  };
  for await (const shots of pages) {
    for (let i = 0; i < shots.length; i += AT_ONCE) {
      const group = shots.slice(i, i + AT_ONCE);
      const got = await Promise.all(group.map((s, k) => Promise.all(
        [s.strip, ...(singles ? s.photos : [])].map(async (url, n) => ({
          name: fileName(sessions + k, s.createdAt, n ? `photo-${n}` : 'strip'),
          at: Date.parse(s.createdAt),
          blob: await fetchPicture(url),
        })),
      )));
      for (const { name, at, blob } of got.flat()) {
        if (!blob) { missing++; continue; }
        if (bytes && bytes + blob.size > partBytes) await flush(false);
        files.push(new File([blob], name, { type: 'image/jpeg', lastModified: at }));
        bytes += blob.size;
        pictures++;
      }
      sessions += group.length;
      onProgress(sessions);
    }
  }
  await flush(true);
  return { pictures, missing, parts };
}

export const zipSummary = (r: ZipResult) => {
  if (!r.pictures) return 'There are no pictures to download.';
  const count = (n: number) => `${n} picture${n === 1 ? '' : 's'}`;
  return `${count(r.pictures)} saved in ${r.parts === 1 ? 'one zip file' : `${r.parts} zip files`}.${r.missing ? ` ${count(r.missing)} could not be found and may have been deleted.` : ''}`;
};
