// Deletes photos past their expiry date, and old log rows. Called daily by a
// cron job (x-cron-secret) and by the admin site when an admin opens it.
import { cors, json, service } from '../_shared/common.ts';

const LOG_DAYS = 30;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const db = service();
  const secret = Deno.env.get('CRON_SECRET');
  let allowed = !!secret && req.headers.get('x-cron-secret') === secret;
  if (!allowed) {
    const jwt = req.headers.get('authorization')?.replace(/^Bearer /i, '');
    const { data } = jwt ? await db.auth.getUser(jwt) : { data: { user: null } };
    if (data.user) {
      const { data: p } = await db.from('profiles').select('role').eq('user_id', data.user.id).maybeSingle();
      allowed = p?.role === 'admin';
    }
  }
  if (!allowed) return json({ error: 'not allowed' }, 401);

  try {
    let removed = 0;
    for (;;) {
      const { data, error } = await db
        .from('sessions')
        .select('id, final_path, photo_paths')
        .lt('expires_at', new Date().toISOString())
        .is('deleted_at', null)
        .limit(100);
      if (error) throw error;
      if (!data.length) break;
      const paths = data.flatMap((s) => [s.final_path, ...s.photo_paths]).filter(Boolean) as string[];
      if (paths.length) {
        const { error: rmError } = await db.storage.from('photos').remove(paths);
        if (rmError) throw rmError;
      }
      const { error: upError } = await db
        .from('sessions')
        .update({ deleted_at: new Date().toISOString(), final_path: null, photo_paths: [] })
        .in('id', data.map((s) => s.id));
      if (upError) throw upError;
      removed += data.length;
    }
    const cutoff = new Date(Date.now() - LOG_DAYS * 864e5).toISOString();
    await db.from('events').delete().lt('at', cutoff);
    await db.from('commands').delete().lt('created_at', cutoff);
    return json({ removed });
  } catch (e) {
    console.error('cleanup failed', e);
    return json({ error: 'cleanup failed' }, 500);
  }
});
