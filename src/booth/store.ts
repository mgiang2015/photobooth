import { openDB, type DBSchema } from 'idb';
import type { PrinterProfile } from '../shared/escpos';
import { STRIP_WIDTH } from '../shared/slots';
import type { BoothEvent, Session, Settings, Template } from '../shared/types';
import type { Connection } from './native';

/** A finished session kept on the tablet: for upload while offline, and for reprints. */
export interface LocalSession { id: string; session: Session; final: Blob; photos: Blob[]; uploaded: 0 | 1 }

export interface LocalConfig { connection: Connection; profile: PrinterProfile }

export const DEFAULT_CONFIG: LocalConfig = {
  connection: { type: 'none', address: '', name: '' },
  profile: { widthDots: STRIP_WIDTH, imageCommand: 'raster', cut: true, feedLines: 4 },
};

export type LocalEvent = Omit<BoothEvent, 'boothId'>;

interface Schema extends DBSchema {
  kv: { key: string; value: unknown };
  assets: { key: string; value: Blob };
  sessions: { key: string; value: LocalSession };
  events: { key: string; value: LocalEvent & { sent: 0 | 1 } };
}

const opening = openDB<Schema>('photobooth-tablet', 1, {
  upgrade(db) {
    db.createObjectStore('kv');
    db.createObjectStore('assets');
    db.createObjectStore('sessions', { keyPath: 'id' });
    db.createObjectStore('events', { keyPath: 'id' });
  },
});

const kv = <T>(key: string) => ({
  get: async () => (await (await opening).get('kv', key)) as T | undefined,
  set: async (v: T) => { await (await opening).put('kv', v, key); },
});

export const store = {
  settings: kv<Settings>('settings'),
  templates: kv<Template[]>('templates'),
  config: kv<LocalConfig>('config'),
  boothName: kv<string>('boothName'),

  asset: async (path: string) => (await opening).get('assets', path),
  putAsset: async (path: string, b: Blob) => { await (await opening).put('assets', b, path); },
  /** Drops cached files that no template or background uses any more. */
  async keepAssets(paths: Set<string>) {
    const db = await opening;
    for (const k of await db.getAllKeys('assets')) if (!paths.has(k)) await db.delete('assets', k);
  },

  sessions: async () => (await (await opening).getAll('sessions')).sort((a, b) => a.session.createdAt.localeCompare(b.session.createdAt)),
  session: async (id: string) => (await opening).get('sessions', id),
  putSession: async (s: LocalSession) => { await (await opening).put('sessions', s); },
  /** Changes a stored session without bringing back one that was deleted meanwhile. */
  async patchSession(id: string, patch: (s: LocalSession) => LocalSession) {
    const tx = (await opening).transaction('sessions', 'readwrite');
    const s = await tx.store.get(id);
    if (s) await tx.store.put(patch(s));
    await tx.done;
    return !!s;
  },
  deleteSession: async (id: string) => { await (await opening).delete('sessions', id); },

  events: async () => (await (await opening).getAll('events')).sort((a, b) => b.at.localeCompare(a.at)),
  putEvent: async (e: LocalEvent, sent: 0 | 1 = 0) => { await (await opening).put('events', { ...e, sent }); },
  deleteEvent: async (id: string) => { await (await opening).delete('events', id); },
};
