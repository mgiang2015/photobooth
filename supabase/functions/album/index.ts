// Public: swaps an album token for short-lived links to all photos of that event, one page at a time.
import { cors, json, service } from '../_shared/common.ts';

const LINK_SECONDS = 60 * 60;
const PAGE = 50;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const { token, page = 0 } = await req.json();
    if (typeof token !== 'string' || !/^[\w-]{20,64}$/.test(token)) return json({ status: 'invalid' }, 400);
    if (!Number.isInteger(page) || page < 0 || page > 10_000) return json({ status: 'invalid' }, 400);
    const db = service();
    const { data: album, error } = await db.from('albums').select('name, starts_at, ends_at').eq('token', token).maybeSingle();
    if (error) throw error;
    if (!album) return json({ status: 'invalid' }, 400);

    const now = new Date().toISOString();
    const inAlbum = () =>
      db.from('sessions').select('created_at, expires_at, final_path, photo_paths', { count: 'exact' })
        .gte('created_at', album.starts_at).lt('created_at', album.ends_at)
        .is('deleted_at', null).gt('expires_at', now);
    const { count, error: countError } = await inAlbum().limit(1);
    if (countError) throw countError;
    const total = count ?? 0;
    if (!total && new Date(album.ends_at) < new Date()) return json({ status: 'expired' });

    // Asking for a page past the end is an error to the database, not an empty list.
    const { data: rows, error: rowsError } = page * PAGE < total
      ? await inAlbum().order('created_at').order('id').range(page * PAGE, (page + 1) * PAGE - 1)
      : { data: [], error: null };
    if (rowsError) throw rowsError;

    const paths = rows.flatMap((s) => [s.final_path, ...s.photo_paths]).filter(Boolean) as string[];
    const links = new Map<string, string>();
    if (paths.length) {
      const { data, error: linkError } = await db.storage.from('photos').createSignedUrls(paths, LINK_SECONDS);
      if (linkError) throw linkError;
      // One missing file must not close the whole album.
      for (const l of data) if (l.path && l.signedUrl) links.set(l.path, l.signedUrl);
    }
    return json({
      status: 'ready',
      name: album.name,
      total,
      more: (page + 1) * PAGE < total,
      shots: rows
        .map((s) => ({
          createdAt: s.created_at,
          expiresAt: s.expires_at,
          strip: links.get(s.final_path),
          photos: s.photo_paths.map((p: string) => links.get(p)).filter(Boolean),
        }))
        .filter((s) => s.strip),
    });
  } catch (e) {
    console.error('album failed', e);
    return json({ status: 'error' }, 500);
  }
});
