import { useEffect, useState } from 'react';
import { canvas, toBlob } from '../shared/imaging';
import type { PageKey } from '../shared/types';
import { FileButton, useAction, useCloud, useLoad } from './ui';

const PAGES: { key: PageKey; title: string; text: string }[] = [
  { key: 'home', title: 'Home page', text: 'The first screen, with "Tap to start".' },
  { key: 'templates', title: 'Template selection page', text: 'Behind the row of strips that guests choose from.' },
];
const LONGEST = 2560;

/** Large camera files would slow the tablet down, so they are shrunk before upload. */
async function shrink(file: File): Promise<Blob> {
  const img = await createImageBitmap(file).catch(() => { throw new Error('This file is not a picture the browser can open. Use JPG, PNG or WebP.'); });
  const k = Math.min(1, LONGEST / Math.max(img.width, img.height));
  const { el, ctx } = canvas(img.width * k, img.height * k);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, el.width, el.height);
  ctx.drawImage(img, 0, 0, el.width, el.height);
  return toBlob(el, 'image/jpeg', 0.88);
}

export function Backgrounds() {
  return (
    <>
      <h1>Backgrounds</h1>
      <p className="lead">Each page has its own background. Until you upload one, the built-in design shows. Changes reach the tablet within about 15 seconds.</p>
      {PAGES.map((p) => <PageCard key={p.key} page={p} />)}
    </>
  );
}

function PageCard({ page }: { page: (typeof PAGES)[number] }) {
  const cloud = useCloud();
  const { act, busy, note } = useAction();
  const [draft, setDraft] = useState<Blob | null>(null);
  const saved = useLoad(async () => {
    const path = (await cloud.getSettings()).backgrounds[page.key];
    return { path, blob: path ? await cloud.getAsset(path) : null };
  }, [cloud, page.key]);
  const blob = draft ?? saved.data?.blob ?? null;
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!blob) { setUrl(undefined); return; }
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);

  const store = (next: Blob | null) => act(async () => {
    const path = next ? await cloud.putAsset('backgrounds', next) : null;
    const s = await cloud.getSettings(); // fresh, so other settings are not overwritten
    const old = s.backgrounds[page.key];
    await cloud.saveSettings({ ...s, backgrounds: { ...s.backgrounds, [page.key]: path } });
    if (old) await cloud.deleteAsset(old).catch(() => {});
    setDraft(null);
    await saved.reload();
    return next ? 'Background saved.' : 'Back to the built-in background.';
  });

  const bg = <div className={`bg ${url ? 'custom' : page.key}`} style={url ? { backgroundImage: `url(${url})` } : undefined} />;
  return (
    <section className="card" aria-label={page.title}>
      <h2>{page.title}</h2>
      <div className="hint">{page.text} {draft ? 'Preview, not saved yet.' : saved.data?.path ? 'Showing your picture.' : 'Showing the built-in background.'}</div>
      <div className="crops">
        <figure><div className="crop land">{bg}</div><figcaption>Tablet on its side</figcaption></figure>
        <figure><div className="crop port">{bg}</div><figcaption>Tablet upright</figcaption></figure>
      </div>
      {saved.error && <p className="msg bad" role="alert">{saved.error}</p>}
      {note}
      <div className="acts">
        {draft ? (
          <>
            <button className="main" disabled={busy} onClick={() => store(draft)}>Save background</button>
            <button disabled={busy} onClick={() => setDraft(null)}>Cancel</button>
          </>
        ) : (
          <>
            <FileButton main accept="image/png,image/jpeg,image/webp" onFile={(f) => act(async () => setDraft(await shrink(f)))}>Choose a picture</FileButton>
            {saved.data?.path && <button disabled={busy} onClick={() => store(null)}>Use the built-in background</button>}
          </>
        )}
      </div>
    </section>
  );
}
