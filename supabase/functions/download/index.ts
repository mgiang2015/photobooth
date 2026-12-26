// Public: swaps a session token for short-lived links to that session's photos.
import { cors, json, service } from '../_shared/common.ts';

const LINK_SECONDS = 60 * 60;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const { token } = await req.json();
    if (typeof token !== 'string' || !/^[\w-]{20,64}$/.test(token)) return json({ status: 'invalid' }, 400);
    const db = service();
    const { data, error } = await db
      .from('sessions')
      .select('created_at, expires_at, deleted_at, final_path, photo_paths')
      .eq('token', token)
      .maybeSingle();
    if (error) throw error;
    // The booth shows the QR code before the upload finishes, so an unknown token means "not yet".
    if (!data) return json({ status: 'pending' });
    if (data.deleted_at || new Date(data.expires_at) < new Date()) return json({ status: 'expired' });

    const paths = [data.final_path, ...data.photo_paths].filter(Boolean) as string[];
    const { data: links, error: linkError } = await db.storage.from('photos').createSignedUrls(paths, LINK_SECONDS);
    if (linkError || links.some((l) => !l.signedUrl)) throw linkError ?? new Error('missing file');
    return json({
      status: 'ready',
      expiresAt: data.expires_at,
      images: links.map((l) => l.signedUrl),
    });
  } catch (e) {
    console.error('download failed', e);
    return json({ status: 'error' }, 500);
  }
});
