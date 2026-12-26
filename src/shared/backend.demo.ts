import { openDB } from 'idb';
import { PAGE_SIZE, type Backend } from './backend';
import { mergeSettings, type Booth, type BoothEvent, type Command, type Session, type Settings, type Template } from './types';

/** Demo mode: the "cloud" is this browser's own storage, shared by all three parts of the app. */
export function demoBackend(area: string): Backend {
  const opening = openDB('photobooth-demo-cloud', 1, {
    upgrade(db) {
      for (const s of ['booths', 'templates', 'sessions', 'events', 'commands']) db.createObjectStore(s, { keyPath: 'id' });
      db.createObjectStore('files');
      db.createObjectStore('settings');
    },
  });
  const all = async <T>(store: string) => (await (await opening).getAll(store)) as T[];
  const put = async (store: string, v: unknown, key?: string) => { await (await opening).put(store, v, key); };
  const del = async (store: string, key: string) => { await (await opening).delete(store, key); };
  const file = async (path: string) => {
    const f = (await (await opening).get('files', path)) as Blob | undefined;
    if (!f) throw new Error('Object not found');
    return f;
  };
  const settings = async () => mergeSettings((await (await opening).get('settings', 'one')) as Settings | undefined);
  const newest = (a: { createdAt: string }, b: { createdAt: string }) => b.createdAt.localeCompare(a.createdAt);
  const BOOTH = 'demo-booth';
  const role = area === 'admin' ? 'admin' : 'booth';
  const patchCommand = async (id: string, patch: Partial<Command>) => {
    const c = await (await opening).get('commands', id);
    if (c) await put('commands', { ...c, ...patch });
  };

  return {
    role: async () => role,
    signIn: async () => role,
    signOut: async () => {},
    getAsset: file,

    async sync(status) {
      const old = (await (await opening).get('booths', BOOTH)) as Booth | undefined;
      const booth: Booth = { id: BOOTH, name: old?.name ?? 'Demo booth', lastSeen: new Date().toISOString(), status };
      await put('booths', booth);
      return {
        boothName: booth.name,
        settings: await settings(),
        templates: (await all<Template>('templates')).filter((t) => t.enabled).sort((a, b) => a.sort - b.sort),
        commands: (await all<Command>('commands')).filter((c) => c.status === 'queued').sort((a, b) => -newest(a, b)),
      };
    },
    startCommand: (id) => patchCommand(id, { status: 'running' }),
    finishCommand: (id, ok, result) => patchCommand(id, { status: ok ? 'done' : 'failed', result }),
    async uploadSession(s, final, photos) {
      const photoPaths = photos.map((_, i) => `${s.id}/photo-${i + 1}.jpg`);
      const finalPath = `${s.id}/strip.jpg`;
      await put('files', final, finalPath);
      for (const [i, p] of photoPaths.entries()) await put('files', photos[i], p);
      await put('sessions', { ...s, boothId: BOOTH, finalPath, photoPaths });
    },
    async setPrintStatus(id, printStatus) {
      const s = await (await opening).get('sessions', id);
      if (s) await put('sessions', { ...s, printStatus });
    },
    async sendEvents(events) { for (const e of events) await put('events', { ...e, boothId: BOOTH }); },

    getSettings: settings,
    saveSettings: (s) => put('settings', s, 'one'),
    listTemplates: async () => (await all<Template>('templates')).sort((a, b) => a.sort - b.sort),
    saveTemplate: (t) => put('templates', { ...t, updatedAt: new Date().toISOString() }),
    async deleteTemplate(t) { await del('templates', t.id); await del('files', t.artworkPath); },
    async putAsset(folder, blob) {
      const path = `${folder}/${crypto.randomUUID()}`;
      await put('files', blob, path);
      return path;
    },
    deleteAsset: (path) => del('files', path),
    listBooths: () => all<Booth>('booths'),
    async renameBooth(id, name) { await put('booths', { ...(await (await opening).get('booths', id)), name }); },
    listSessions: async (before) => (await all<Session>('sessions'))
      .filter((s) => s.finalPath && (!before || s.createdAt < before)).sort(newest).slice(0, PAGE_SIZE),
    photoUrls: (paths) => Promise.all(paths.map(async (p) => URL.createObjectURL(await file(p)))),
    async deleteSession(s) {
      for (const p of [s.finalPath, ...s.photoPaths]) if (p) await del('files', p);
      await put('sessions', { ...s, finalPath: null, photoPaths: [] });
    },
    listEvents: async ({ boothId, problemsOnly }) => (await all<BoothEvent>('events'))
      .filter((e) => (!boothId || e.boothId === boothId) && (!problemsOnly || e.level !== 'info'))
      .sort((a, b) => b.at.localeCompare(a.at)).slice(0, 200),
    sendCommand: (boothId, kind, payload = {}) => put('commands', {
      id: crypto.randomUUID(), boothId, kind, payload, status: 'queued', result: null, createdAt: new Date().toISOString(),
    } satisfies Command),
    listCommands: async (boothId) => (await all<Command>('commands')).filter((c) => c.boothId === boothId).sort(newest).slice(0, 8),
    cleanup: async () => {},

    async download(token) {
      const s = (await all<Session>('sessions')).find((x) => x.token === token);
      if (!s) return { status: 'pending' };
      if (!s.finalPath || s.expiresAt < new Date().toISOString()) return { status: 'expired' };
      return { status: 'ready', expiresAt: s.expiresAt, images: await this.photoUrls([s.finalPath, ...s.photoPaths]) };
    },
  };
}
