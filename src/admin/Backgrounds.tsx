import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { isVideo, mayMove, Motion } from '../shared/Motion';
import { canvas, toBlob } from '../shared/imaging';
import { boxStyle, builtInClip, PAGES, type PageInfo } from '../shared/pages';
import { readClip } from '../shared/videoCanvas';
import type { PageLayout } from '../shared/types';
import { dragBox, FileButton, useAction, useCloud, useLoad } from './ui';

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

const MAX_CLIP_MB = 15; // the server's limit, see supabase/migrations

/** Clips are stored as they are, after checking that they open. */
async function prepare(file: File, page: PageInfo): Promise<{ blob: Blob; warning?: string }> {
  if (!page.motion || !mayMove(file)) {
    if (file.type.startsWith('video/')) throw new Error(page.motion ? 'Use an MP4 or WebM video.' : 'Only the printing page can play a video. Choose a picture here.');
    return { blob: await shrink(file) };
  }
  if (isVideo(file) && !['video/mp4', 'video/webm'].includes(file.type)) throw new Error('Use an MP4 or WebM video.');
  if (file.size > MAX_CLIP_MB * 1024 * 1024) throw new Error(`This file is ${Math.ceil(file.size / 1024 / 1024)} MB. The limit is ${MAX_CLIP_MB} MB. Export it smaller or shorter.`);
  if (!isVideo(file)) return { blob: file };
  const clip = await readClip(file).catch(() => { throw new Error('This browser cannot play the video. Export it as MP4 with the H.264 codec.'); });
const notes = [];
  if (clip.seconds > 20) notes.push(`The clip is ${Math.round(clip.seconds)} seconds long. Guests see the first 20 seconds.`);
  // iPhones save this format. Many Android tablets play it, but not all.
  if (/hvc1|hev1/.test(new TextDecoder('latin1').decode(await file.arrayBuffer()))) notes.push('This video uses HEVC, which some tablets cannot play. MP4 with H.264 is safer. If the tablet cannot play it, the built-in page shows.');
  return { blob: file, warning: notes.join(' ') || undefined };
}

export function Backgrounds() {
  return (
    <>
      <h1>Backgrounds</h1>
      <p className="lead">Each page has its own background. Until you upload one, the built-in design shows. A picture of 800 × 1280 pixels or larger, in the shape of the tablet's screen, works best. Changes reach the tablet within about 15 seconds.</p>
      {PAGES.map((p) => <PageCard key={p.key} page={p} />)}
    </>
  );
}

function PageCard({ page }: { page: PageInfo }) {
  const cloud = useCloud();
  const { act, busy, note } = useAction();
  const [draft, setDraft] = useState<Blob | null>(null);
  /** Changes to the layout that are not saved yet. */
  const [layoutDraft, setLayoutDraft] = useState<PageLayout | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const saved = useLoad(async () => {
    const s = await cloud.getSettings();
    const path = s.backgrounds[page.key];
    return { path, layout: s.layouts[page.key], blob: path ? await cloud.getAsset(path) : null };
  }, [cloud, page.key]);
  const layout = layoutDraft ?? saved.data?.layout ?? { ownText: true, zones: {} };
  const blob = draft ?? saved.data?.blob ?? null;
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!blob) { setUrl(undefined); return; }
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);

  /** Undefined keeps the picture and saves only the layout. */
  const store = (next: Blob | null | undefined) => act(async () => {
    const path = next && await cloud.putAsset('backgrounds', next);
    const s = await cloud.getSettings(); // fresh, so other settings are not overwritten
    const old = s.backgrounds[page.key];
    const layouts = { ...s.layouts, [page.key]: layout };
    if (next === null) delete layouts[page.key];
    await cloud.saveSettings({ ...s, layouts, backgrounds: { ...s.backgrounds, [page.key]: path === undefined ? old : path } });
    if (old && path !== undefined) await cloud.deleteAsset(old).catch(() => {});
    setDraft(null);
    setLayoutDraft(null);
    await saved.reload();
    return next ? 'Background saved.' : next === null ? 'Back to the built-in background.' : 'Changes saved.';
  });

  const builtIn = useLoad(() => builtInClip(page.key), [page.key]).data ?? null;
  const clip = blob && page.motion && mayMove(blob) ? blob : null;
  const [ratio, setRatio] = useState(800 / 1280);
  useEffect(() => {
    if (!clip) return;
    let live = true;
    void (isVideo(clip) ? readClip(clip).then((c) => c.ratio) : createImageBitmap(clip).then((i) => i.width / i.height))
      .then((r) => { if (live) setRatio(r); }).catch(() => {});
    return () => { live = false; };
  }, [clip]);

  const moving = clip ?? (blob ? null : builtIn);
  const bg = moving ? <Motion blob={moving} /> : <div className={`bg ${url ? 'custom' : page.key}`} style={url ? { backgroundImage: `url(${url})` } : undefined} />;
  return (
    <section className="card" aria-label={page.title}>
      <h2>{page.title}</h2>
      <div className="hint">{page.text} {draft ? 'Preview, not saved yet.' : saved.data?.path ? 'Showing your picture.' : 'Showing the built-in background.'}</div>
      {url && (
        <label className="c" style={{ marginTop: 14 }}>
          <input type="checkbox" checked={layout.ownText} disabled={busy} onChange={(e) => setLayoutDraft({ ...layout, ownText: e.target.checked })} />
          The picture already has the text and buttons
        </label>
      )}
      {url && layout.ownText ? (
        <>
          <p className="hint">The app hides its own text and buttons on this page. {page.zones.length > 0 && 'Drag each blue box over the matching part of your picture. Guests do not see the boxes. '}The picture fills the screen. On a screen of another shape its outer edges are cut off, so keep text and buttons away from them.</p>
          <div className="stage page" ref={stage}>
            {clip ? <div className="clip" style={{ aspectRatio: ratio }}><Motion blob={clip} /></div> : <img src={url} alt={`${page.title} picture`} draggable={false} />}
            {page.zones.map((z) => {
              const box = layout.zones[z.key] ?? z.box;
              const drag = (resize: boolean) => (e: PointerEvent) =>
                dragBox(e, { box, resize, stage: stage.current!, width: 1, height: 1, min: 0.03 }, (b) =>
                  setLayoutDraft({ ...layout, zones: { ...layout.zones, [z.key]: b } }));
              return <div key={z.key} className="slot" data-zone={z.key} style={boxStyle(box)} onPointerDown={drag(false)}><b>{z.label}</b><i onPointerDown={drag(true)} /></div>;
            })}
          </div>
        </>
      ) : <div className="crops">
        <figure><div className="crop land">{bg}</div><figcaption>Tablet on its side</figcaption></figure>
        <figure><div className="crop port">{bg}</div><figcaption>Tablet upright</figcaption></figure>
      </div>}
      {saved.error && <p className="msg bad" role="alert">{saved.error}</p>}
      {note}
      <div className="acts">
        {draft ? (
          <>
            <button className="main" disabled={busy} onClick={() => store(draft)}>Save background</button>
            <button disabled={busy} onClick={() => { setDraft(null); setLayoutDraft(null); }}>Cancel</button>
          </>
        ) : (
          <>
            {layoutDraft && <button className="main" disabled={busy} onClick={() => store(undefined)}>Save changes</button>}
            {layoutDraft && <button disabled={busy} onClick={() => setLayoutDraft(null)}>Cancel</button>}
            <FileButton main={!layoutDraft} accept={`image/png,image/jpeg,image/webp${page.motion ? ',image/gif,video/mp4,video/webm' : ''}`} onFile={(f) => act(async () => { const r = await prepare(f, page); setDraft(r.blob); return r.warning; })}>{page.motion ? 'Choose a video, GIF or picture' : 'Choose a picture'}</FileButton>
            {saved.data?.path && <button disabled={busy} onClick={() => store(null)}>Use the built-in background</button>}
          </>
        )}
      </div>
    </section>
  );
}
