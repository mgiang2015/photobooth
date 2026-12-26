/**
 * Runs the real app against a local Supabase stack:
 *   npx supabase start && npm run e2e:cloud
 */
import { expect, test, type Page } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { execFileSync } from 'node:child_process';

const URL_ = process.env.API_URL!, ANON = process.env.ANON_KEY!, SERVICE = process.env.SERVICE_ROLE_KEY!;
const PASSWORD = 'correct-horse-1';
const service = createClient(URL_, SERVICE, { auth: { persistSession: false } });
const people = { admin: 'admin@example.com', booth: 'booth@example.com', other: 'other@example.com', none: 'none@example.com' };
type Who = keyof typeof people;
const ids = {} as Record<Who, string>;
const as = {} as Record<Who | 'anon', SupabaseClient>;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  const { data } = await service.auth.admin.listUsers();
  for (const u of data.users) await service.auth.admin.deleteUser(u.id);
  for (const t of ['sessions', 'templates', 'booths'] as const) await service.from(t).delete().neq('id', crypto.randomUUID());
  for (const who of Object.keys(people) as Who[]) {
    const r = await service.auth.admin.createUser({ email: people[who], password: PASSWORD, email_confirm: true });
    if (r.error) throw r.error;
    ids[who] = r.data.user.id;
    if (who !== 'none') execFileSync('psql', [process.env.DB_URL!, '-qtc', `select private.set_role('${people[who]}', '${who === 'admin' ? 'admin' : 'booth'}')`]);
    as[who] = createClient(URL_, ANON, { auth: { persistSession: false, storageKey: who } });
    const s = await as[who].auth.signInWithPassword({ email: people[who], password: PASSWORD });
    if (s.error) throw s.error;
  }
  as.anon = createClient(URL_, ANON, { auth: { persistSession: false } });
});

const session = (booth: string) => ({
  id: crypto.randomUUID(), token: crypto.randomUUID().replaceAll('-', ''), booth_id: booth, template_name: 'T',
  created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 864e5).toISOString(),
});
const jpg = new Blob([Uint8Array.of(0xff, 0xd8, 0xff, 0xd9)], { type: 'image/jpeg' });

test('strangers and accounts without a role see and change nothing', async () => {
  const s = session(ids.booth);
  await service.from('booths').insert({ id: ids.booth });
  await service.from('sessions').insert(s);
  for (const who of ['anon', 'none'] as const) {
    for (const t of ['booths', 'templates', 'settings', 'sessions', 'events', 'commands'])
      expect((await as[who].from(t).select('*')).data ?? [], `${who} reads ${t}`).toEqual([]);
    expect((await as[who].from('sessions').insert(session(ids.booth))).error).toBeTruthy();
    expect((await as[who].from('profiles').insert({ user_id: ids.none, role: 'admin' })).error).toBeTruthy();
    expect((await as[who].storage.from('photos').upload(`${ids.booth}/x/${who}.jpg`, jpg)).error).toBeTruthy();
    expect((await as[who].rpc('set_role', { p_email: people.none, p_role: 'admin' })).error).toBeTruthy();
  }
  expect((await as.anon.auth.signUp({ email: 'new@example.com', password: PASSWORD })).error).toBeTruthy();
});

test('a booth is limited to its own data', async () => {
  const { booth, other } = as;
  await other.from('booths').insert({ id: ids.other });
  expect((await other.from('sessions').select('*')).data).toEqual([]);
  expect((await other.from('booths').select('id')).data).toEqual([{ id: ids.other }]);
  expect((await other.from('sessions').insert(session(ids.booth))).error).toBeTruthy();
  expect((await booth.from('settings').update({ data: { pin: '0000' } }).eq('id', 1).select()).data).toEqual([]);
  expect((await booth.from('templates').insert({ name: 'x', width: 1, height: 1, slots: [{}], artwork_path: 'x' })).error).toBeTruthy();
  expect((await booth.from('commands').insert({ booth_id: ids.booth, kind: 'reload' })).error).toBeTruthy();
  expect((await booth.from('profiles').update({ role: 'admin' }).eq('user_id', ids.booth).select()).data ?? []).toEqual([]);
  expect((await other.storage.from('photos').upload(`${ids.booth}/x/1.jpg`, jpg)).error).toBeTruthy();
  expect((await booth.storage.from('photos').upload(`${ids.booth}/x/1.jpg`, jpg)).error).toBeNull();
  expect((await other.storage.from('photos').download(`${ids.booth}/x/1.jpg`)).error).toBeTruthy();
});

test('only an admin adds page backgrounds, which may be clips', async () => {
  const clip = new Blob(['x'], { type: 'video/mp4' });
  const path = `backgrounds/${crypto.randomUUID()}.mp4`;
  expect((await as.booth.storage.from('assets').upload(path, clip, { contentType: 'video/mp4' })).error).toBeTruthy();
  expect((await as.admin.storage.from('assets').upload(path, clip, { contentType: 'video/mp4' })).error).toBeNull();
  expect((await as.booth.storage.from('assets').download(path)).data?.type).toContain('video/mp4');
  expect((await as.admin.storage.from('assets').remove([path])).error).toBeNull();
});

test('cleanup removes expired photos and refuses strangers', async () => {
  const s = { ...session(ids.booth), expires_at: new Date(Date.now() - 1000).toISOString(), final_path: `${ids.booth}/old/strip.jpg` };
  await as.booth.storage.from('photos').upload(s.final_path, jpg);
  await service.from('sessions').insert(s);
  expect((await as.anon.functions.invoke('cleanup')).error).toBeTruthy();
  expect((await as.booth.functions.invoke('cleanup')).error).toBeTruthy();
  expect((await service.storage.from('photos').download(s.final_path)).error).toBeNull();
  expect((await as.admin.functions.invoke('cleanup')).error).toBeNull();
  expect((await service.storage.from('photos').download(s.final_path)).error).toBeTruthy();
  expect((await as.anon.functions.invoke('download', { body: { token: s.token } })).data).toEqual({ status: 'expired' });
});

const signInTablet = async (page: Page) => {
  await page.getByRole('button', { name: /Staff/ }).hover();
  await page.mouse.down();
  await expect(page.getByText('Staff PIN')).toBeVisible({ timeout: 6000 });
  await page.mouse.up();
  for (const d of '2468') await page.getByRole('button', { name: d, exact: true }).click();
  await page.getByLabel('Email').fill(people.booth);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('This tablet is signed in.')).toBeVisible({ timeout: 15_000 });
};

test('admin, booth and guest work together, also through an outage', async ({ browser }) => {
  test.setTimeout(150_000);
  const [adminCtx, boothCtx, guestCtx] = await Promise.all([1, 2, 3].map(() => browser.newContext()));
  await boothCtx.grantPermissions(['camera']);
  const admin = await adminCtx.newPage(), booth = await boothCtx.newPage(), guest = await guestCtx.newPage();

  await admin.goto('/admin');
  await admin.getByLabel('Email').fill(people.booth);
  await admin.getByLabel('Password').fill(PASSWORD);
  await admin.getByRole('button', { name: 'Sign in' }).click();
  await expect(admin.getByText('This is a booth account')).toBeVisible();
  await admin.getByLabel('Email').fill(people.admin);
  await admin.getByRole('button', { name: 'Sign in' }).click();
  await admin.getByRole('link', { name: 'Templates' }).click();
  await admin.getByRole('button', { name: 'Add sample templates' }).click();
  await expect(admin.getByText('Three sample templates added')).toBeVisible();

  await booth.goto('/booth');
  await signInTablet(booth);
  await booth.getByRole('button', { name: 'Close' }).click();
  await booth.getByRole('button', { name: 'Tap to start' }).click();

  // The network drops after the template was chosen. The guest must not notice.
  const block = (r: { abort(): Promise<void> }) => r.abort();
  await booth.route(`${URL_}/**`, block);
  await booth.getByRole('button', { name: /Double take/ }).click();
  await booth.getByRole('button', { name: 'Confirm' }).click();
  await booth.getByRole('button', { name: 'Next photo' }).click({ timeout: 20_000 });
  await booth.getByRole('button', { name: 'See my strip' }).click({ timeout: 20_000 });
  await booth.getByRole('button', { name: 'Print it' }).click({ timeout: 40_000 });
  await expect(booth.getByText('on its way out')).toBeVisible({ timeout: 20_000 });
  const url = (await booth.locator('.qr').getAttribute('data-url'))!;
  await guest.goto(url);
  await expect(guest.getByText('on their way')).toBeVisible();

  await booth.waitForTimeout(10_000); // the client retries for about 7 seconds before it reports a failure
  await booth.unroute(`${URL_}/**`, block);
  await expect(guest.getByText('Here are your photos')).toBeVisible({ timeout: 40_000 });
  await expect(guest.locator('figure img')).toHaveCount(3);
  expect(await guest.locator('figure img').first().evaluate((i: HTMLImageElement) => i.decode().then(() => i.naturalWidth))).toBe(945);

  await admin.getByRole('link', { name: 'Photos' }).click();
  await expect(admin.locator('article', { hasText: 'Double take' })).toContainText('Printed');
  await admin.locator('article', { hasText: 'Double take' }).getByRole('button', { name: 'Delete' }).click();
  await admin.getByRole('button', { name: 'Delete for good' }).click();
  await expect(admin.getByText('Deleted.')).toBeVisible();
  await guest.reload();
  await expect(guest.getByText('These photos are gone')).toBeVisible();

  await admin.getByRole('link', { name: 'Booths' }).click();
  await expect(admin.getByText('Online', { exact: true })).toBeVisible();
  await expect(admin.getByText(/Done: Removed from the tablet/)).toBeVisible({ timeout: 25_000 });
  await admin.getByRole('link', { name: 'Log' }).click();
  await expect(admin.getByText('SYNC_FAILED').first()).toBeVisible({ timeout: 20_000 });
});
