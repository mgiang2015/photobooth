import { createClient } from '@supabase/supabase-js';
import { EXTENSIONS, newToken, PAGE_SIZE, type Backend, type Role } from './backend';
import { SUPABASE_KEY, SUPABASE_URL } from './config';
import { mergeSettings, type Album, type Booth, type BoothEvent, type Command, type Session, type Shot, type Template } from './types';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;

const template = (r: Row): Template => ({
  id: r.id, name: r.name, width: r.width, height: r.height, slots: r.slots,
  artworkPath: r.artwork_path, enabled: r.enabled, sort: r.sort, updatedAt: r.updated_at,
});
const session = (r: Row): Session => ({
  id: r.id, token: r.token, boothId: r.booth_id, templateName: r.template_name, createdAt: r.created_at,
  expiresAt: r.expires_at, printStatus: r.print_status, finalPath: r.final_path, photoPaths: r.photo_paths,
});
const album = (r: Row): Album => ({ id: r.id, token: r.token, name: r.name, startsAt: r.starts_at, endsAt: r.ends_at });
const command = (r: Row): Command => ({
  id: r.id, boothId: r.booth_id, kind: r.kind, payload: r.payload, status: r.status, result: r.result,
  createdAt: r.created_at,
});

/** A hung connection must not block the tablet's sync loop. */
const fetchWithTimeout: typeof fetch = (input, init) => {
  const limit = AbortSignal.timeout(45_000);
  return fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, limit]) : limit });
};

/** Functions may see the server under an internal name, so links are put back on the public address. */
const publicLink = (u: string) => u.replace(/^https?:\/\/[^/]+/, SUPABASE_URL);
const ROWS = 1000; // the most the server returns at once

function ok<T>(r: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<T>;
}

export function supabaseBackend(area: string): Backend {
  const db = createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { storageKey: `photobooth-${area}`, persistSession: area !== 'guest', detectSessionInUrl: false },
    global: { fetch: fetchWithTimeout },
  });
  const assets = db.storage.from('assets');
  const photos = db.storage.from('photos');

  const userId = async () => {
    const { data } = await db.auth.getSession();
    if (!data.session) throw new Error('Not signed in');
    return data.session.user.id;
  };
  const role = async (): Promise<Role | null> => {
    const { data } = await db.auth.getSession();
    if (!data.session) return null;
    const r = await db.from('profiles').select('role').eq('user_id', data.session.user.id).maybeSingle();
    if (r.error) throw new Error(r.error.message);
    return (r.data?.role as Role) ?? null;
  };
  const add = async (path: string, blob: Blob) => {
    const { error } = await photos.upload(path, blob, { contentType: 'image/jpeg' });
    // Already there from an earlier attempt that was cut off.
    if (error && !/exists|duplicate/i.test(error.message)) throw new Error(error.message);
  };

  return {
    role,
    async signIn(email, password) {
      const { error } = await db.auth.signInWithPassword({ email, password });
      if (error) throw new Error(error.message);
      const r = await role();
      if (!r) {
        await db.auth.signOut();
        throw new Error('This account has no role yet. A support engineer must run set_role for it.');
      }
      return r;
    },
    async signOut() { await db.auth.signOut({ scope: 'local' }); },
    getAsset: async (path) => ok(await assets.download(path)),

    async sync(status) {
      const id = await userId();
      const seen = { last_seen: new Date().toISOString(), status };
      let row = ok(await db.from('booths').update(seen).eq('id', id).select('name'))[0];
      if (!row) row = ok(await db.from('booths').insert({ id, ...seen }).select('name').single());
      const [s, t, c] = await Promise.all([
        db.from('settings').select('data').eq('id', 1).single(),
        db.from('templates').select('*').eq('enabled', true).order('sort').order('updated_at'),
        db.from('commands').select('*').eq('booth_id', id).eq('status', 'queued').order('created_at'),
      ]);
      return {
        boothName: row.name,
        settings: mergeSettings(ok(s).data),
        templates: ok(t).map(template),
        commands: ok(c).map(command),
      };
    },
    async startCommand(id) {
      ok(await db.from('commands').update({ status: 'running' }).eq('id', id).select('id'));
    },
    async finishCommand(id, success, result) {
      ok(await db.from('commands').update({
        status: success ? 'done' : 'failed', result, finished_at: new Date().toISOString(),
      }).eq('id', id).select('id'));
    },
    async uploadSession(s, final, shots) {
      const id = await userId();
      const dir = `${id}/${s.id}`;
      const photoPaths = shots.map((_, i) => `${dir}/photo-${i + 1}.jpg`);
      const finalPath = `${dir}/strip.jpg`;
      await add(finalPath, final);
      for (const [i, p] of photoPaths.entries()) await add(p, shots[i]);
      // The row goes last: the download page treats its presence as "ready".
      const { error } = await db.from('sessions').insert({
        id: s.id, token: s.token, booth_id: id, template_name: s.templateName, created_at: s.createdAt,
        expires_at: s.expiresAt, print_status: s.printStatus, final_path: finalPath, photo_paths: photoPaths,
      });
      if (error && error.code !== '23505') throw new Error(error.message);
    },
    async setPrintStatus(sessionId, status) {
      ok(await db.from('sessions').update({ print_status: status }).eq('id', sessionId).select('id'));
    },
    async sendEvents(events) {
      const id = await userId();
      const { error } = await db.from('events').insert(events.map((e) => ({ ...e, booth_id: id })));
      if (error && error.code !== '23505') throw new Error(error.message);
    },

    getSettings: async () => mergeSettings(ok(await db.from('settings').select('data').eq('id', 1).single()).data),
    async saveSettings(s) {
      ok(await db.from('settings').update({ data: s, updated_at: new Date().toISOString() }).eq('id', 1).select('id').single());
    },
    listTemplates: async () => ok(await db.from('templates').select('*').order('sort').order('updated_at')).map(template),
    async saveTemplate(t) {
      ok(await db.from('templates').upsert({
        id: t.id, name: t.name, width: t.width, height: t.height, slots: t.slots, artwork_path: t.artworkPath,
        enabled: t.enabled, sort: t.sort, updated_at: new Date().toISOString(),
      }).select('id').single());
    },
    async deleteTemplate(t) {
      ok(await db.from('templates').delete().eq('id', t.id).select('id'));
      await assets.remove([t.artworkPath]);
    },
    async putAsset(folder, file) {
      const path = `${folder}/${crypto.randomUUID()}.${EXTENSIONS[file.type] ?? 'png'}`;
      ok(await assets.upload(path, file, { contentType: file.type }));
      return path;
    },
    async deleteAsset(path) { ok(await assets.remove([path])); },
    listBooths: async () => ok(await db.from('booths').select('*').order('name')).map((r: Row): Booth => ({
      id: r.id, name: r.name, lastSeen: r.last_seen, status: r.status,
    })),
    async renameBooth(id, name) { ok(await db.from('booths').update({ name }).eq('id', id).select('id').single()); },
    async listSessions(before) {
      let q = db.from('sessions').select('*').is('deleted_at', null).order('created_at', { ascending: false }).limit(PAGE_SIZE);
      if (before) q = q.lt('created_at', before);
      return ok(await q).map(session);
    },
    async allSessions() {
      const rows: Row[] = [];
      for (;;) {
        const page = ok(await db.from('sessions').select('*').is('deleted_at', null)
          .order('created_at').order('id').range(rows.length, rows.length + ROWS - 1));
        rows.push(...page);
        if (page.length < ROWS) return rows.map(session);
      }
    },
    async photoUrls(paths) {
      if (!paths.length) return [];
      return ok(await photos.createSignedUrls(paths, 3600)).map((l) => l.signedUrl ?? '');
    },
    async deleteSession(s) {
      ok(await photos.remove([s.finalPath, ...s.photoPaths].filter((p): p is string => !!p)));
      ok(await db.from('sessions').update({
        deleted_at: new Date().toISOString(), final_path: null, photo_paths: [],
      }).eq('id', s.id).select('id').single());
    },
    listAlbums: async () => ok(await db.from('albums').select('*').order('starts_at', { ascending: false })).map(album),
    addAlbum: async (a) => album(ok(await db.from('albums')
      .insert({ token: newToken(), name: a.name, starts_at: a.startsAt, ends_at: a.endsAt }).select('*').single())),
    async deleteAlbum(id) { ok(await db.from('albums').delete().eq('id', id).select('id').single()); },
    async listEvents({ boothId, problemsOnly }) {
      let q = db.from('events').select('*').order('at', { ascending: false }).limit(200);
      if (boothId) q = q.eq('booth_id', boothId);
      if (problemsOnly) q = q.in('level', ['warn', 'error']);
      return ok(await q).map((r: Row): BoothEvent => ({
        id: r.id, boothId: r.booth_id, at: r.at, level: r.level, code: r.code, message: r.message, detail: r.detail,
      }));
    },
    async sendCommand(boothId, kind, payload = {}) {
      ok(await db.from('commands').insert({ booth_id: boothId, kind, payload }).select('id').single());
    },
    listCommands: async (boothId) =>
      ok(await db.from('commands').select('*').eq('booth_id', boothId).order('created_at', { ascending: false }).limit(8)).map(command),
    async cleanup() {
      const { error } = await db.functions.invoke('cleanup', { method: 'POST' });
      if (error) throw new Error(error.message);
    },

    async download(token) {
      const { data, error } = await db.functions.invoke('download', { body: { token } });
      if (error) return { status: error.context?.status === 400 ? 'invalid' : 'error' };
      if (data.status === 'ready') data.images = data.images.map(publicLink);
      return data;
    },
    async album(token, page) {
      const { data, error } = await db.functions.invoke('album', { body: { token, page } });
      if (error) return { status: error.context?.status === 400 ? 'invalid' : 'error' };
      if (data.status === 'ready') {
        data.shots = data.shots.map((s: Shot) => ({ ...s, strip: publicLink(s.strip), photos: s.photos.map(publicLink) }));
      }
      return data;
    },
  };
}
