import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointer } from 'react';
import { compose, openSlots, readArtwork, samplePhoto, toBlob, type Picture } from '../shared/imaging';
import { addSamples } from '../shared/samples';
import { hasStripSize, MAX_SLOTS, STRIP_HEIGHT, STRIP_WIDTH } from '../shared/slots';
import type { Slot, Template } from '../shared/types';
import { isOnline } from './Booths';
import { Confirm, FileButton, useAction, useCloud, useLoad } from './ui';

interface Draft { template: Template; artwork: Picture; isNew: boolean; notes: string[] }

const photos = (n: number) => `${n} photo${n === 1 ? '' : 's'}`;

export function Templates() {
  const cloud = useCloud();
  const { data, error, reload } = useLoad(() => cloud.listTemplates(), [cloud]);
  const booths = useLoad(() => cloud.listBooths(), [cloud], 15_000);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [boothId, setBoothId] = useState('');
  const { act, busy, note } = useAction();
  const list = data ?? [];
  const target = booths.data?.find((b) => b.id === boothId) ?? booths.data?.find(isOnline) ?? booths.data?.[0];

  const upload = (file: File) => act(async () => {
    const r = await readArtwork(file).catch((e) => { throw e instanceof DOMException ? new Error('This file is not a picture the browser can open. Export it as PNG.') : e; });
    const notes: string[] = [];
    if (!r.slots.length) notes.push('No transparent window was found. Export the artwork as PNG with see-through areas, or add photo slots by hand.');
    if (r.slots.length > MAX_SLOTS) notes.push(`More than ${MAX_SLOTS} windows were found. Only the first ${MAX_SLOTS} are kept.`);
    if (r.sourceWidth !== STRIP_WIDTH || r.sourceHeight !== STRIP_HEIGHT) notes.push(`The artwork was ${r.sourceWidth} × ${r.sourceHeight} pixels and has been resized to ${STRIP_WIDTH} × ${STRIP_HEIGHT}.${r.sourceWidth < STRIP_WIDTH ? ' It may look soft.' : ''}`);
    setDraft({
      artwork: r.artwork, isNew: true, notes,
      template: {
        id: crypto.randomUUID(), name: file.name.replace(/\.\w+$/, '').slice(0, 40), width: STRIP_WIDTH, height: STRIP_HEIGHT,
        slots: r.slots.slice(0, MAX_SLOTS), artworkPath: '', enabled: true, sort: Math.max(-1, ...list.map((t) => t.sort)) + 1, updatedAt: '',
      },
    });
  });
  const edit = (t: Template) => act(async () => {
    setDraft({ template: t, artwork: await createImageBitmap(await cloud.getAsset(t.artworkPath)), isNew: false, notes: [] });
  });
  const move = (i: number, by: number) => act(async () => {
    const order = [...list];
    order.splice(i + by, 0, ...order.splice(i, 1));
    for (const [n, t] of order.entries()) if (t.sort !== n) await cloud.saveTemplate({ ...t, sort: n });
    await reload();
  });

  if (draft) return <Editor draft={draft} onClose={(saved) => { setDraft(null); if (saved) void reload(); }} />;
  return (
    <>
      <h1>Templates</h1>
      <p className="lead">Each transparent window in the artwork becomes one photo, so artwork with 3 windows takes 3 photos. Use a PNG of exactly {STRIP_WIDTH} × {STRIP_HEIGHT} pixels.</p>
      {error && <p className="msg bad" role="alert">{error}</p>}
      {note}
      <div className="acts" style={{ marginBottom: 20 }}>
        <FileButton main accept="image/png,image/webp,image/jpeg" onFile={upload}>Upload artwork</FileButton>
        <button disabled={busy} onClick={() => act(async () => { await addSamples(cloud, Math.max(-1, ...list.map((t) => t.sort)) + 1); await reload(); return 'Three sample templates added.'; })}>Add sample templates</button>
        {(booths.data?.length ?? 0) > 1 && (
          <label className="c">Test prints go to
            <select value={target?.id} onChange={(e) => setBoothId(e.target.value)} style={{ width: 'auto' }}>
              {booths.data!.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
        )}
      </div>
      {data?.length === 0 && <div className="card">No templates yet. Upload artwork, or add the samples to try the booth.</div>}
      {list.map((t, i) => (
        <div key={t.id} className={`card tpl ${t.enabled ? '' : 'off'}`}>
          <Thumb t={t} />
          <div>
            <h2>{t.name}</h2>
            <div className="hint">{photos(t.slots.length)}</div>
            {!hasStripSize(t) && <div className="state off">Old size, {t.width} × {t.height}. The booth hides it. Upload the artwork again at {STRIP_WIDTH} × {STRIP_HEIGHT}.</div>}
            <label className="c" style={{ marginTop: 8 }}>
              <input type="checkbox" checked={t.enabled} disabled={busy} onChange={() => act(async () => { await cloud.saveTemplate({ ...t, enabled: !t.enabled }); await reload(); })} />
              Show in the booth
            </label>
          </div>
          <div className="acts">
            <button aria-label={`Move ${t.name} up`} disabled={busy || i === 0} onClick={() => move(i, -1)}>↑</button>
            <button aria-label={`Move ${t.name} down`} disabled={busy || i === list.length - 1} onClick={() => move(i, 1)}>↓</button>
            <button disabled={busy} onClick={() => edit(t)}>Edit</button>
            <button disabled={busy || !t.enabled || !target} onClick={() => act(async () => {
              await cloud.sendCommand(target!.id, 'test_print', { templateId: t.id });
              return `Test print of "${t.name}" sent to ${target!.name}. The result shows under Booths.`;
            })}>Test print</button>
            <Confirm label="Delete" sure="Delete for good" disabled={busy} onYes={() => act(async () => { await cloud.deleteTemplate(t); await reload(); })} />
          </div>
        </div>
      ))}
    </>
  );
}

function Thumb({ t }: { t: Template }) {
  const cloud = useCloud();
  const { data } = useLoad(async () => {
    const art = await createImageBitmap(await cloud.getAsset(t.artworkPath));
    return compose(t, art, t.slots.map((_, i) => samplePhoto(i))).toDataURL('image/jpeg', 0.7);
  }, [t.artworkPath, t.updatedAt]);
  return data ? <img src={data} alt={`${t.name} with sample photos`} /> : <span />;
}

function Editor({ draft, onClose }: { draft: Draft; onClose: (saved: boolean) => void }) {
  const cloud = useCloud();
  const { act, busy, note } = useAction();
  const [t, setT] = useState(draft.template);
  const stage = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState('');
  const setSlots = (f: (s: Slot[]) => Slot[]) => setT((c) => ({ ...c, slots: f(c.slots) }));
  const samples = useMemo(() => Array.from({ length: MAX_SLOTS }, (_, i) => samplePhoto(i)), []);

  useEffect(() => {
    // Redrawing the full artwork on every pointer move is too slow, so it waits for a pause.
    const timer = setTimeout(() => {
      const { el } = openSlots(draft.artwork, t.slots);
      setPreview(compose(t, el, samples).toDataURL('image/jpeg', 0.8));
    }, 80);
    return () => clearTimeout(timer);
  }, [t.slots, draft.artwork, samples]); // eslint-disable-line react-hooks/exhaustive-deps

  const drag = (i: number, resize: boolean) => (e: RPointer) => {
    e.preventDefault();
    e.stopPropagation();
    const scale = t.width / stage.current!.clientWidth;
    const from = t.slots[i];
    const x0 = e.clientX, y0 = e.clientY;
    const fit = (v: number, lo: number, hi: number) => Math.round(Math.min(hi, Math.max(lo, v)));
    const go = (m: PointerEvent) => {
      const dx = (m.clientX - x0) * scale, dy = (m.clientY - y0) * scale;
      const next = resize
        ? { ...from, w: fit(from.w + dx, 80, t.width - from.x), h: fit(from.h + dy, 80, t.height - from.y) }
        : { ...from, x: fit(from.x + dx, 0, t.width - from.w), y: fit(from.y + dy, 0, t.height - from.h) };
      setSlots((s) => s.map((v, n) => (n === i ? next : v)));
    };
    const stop = () => { removeEventListener('pointermove', go); removeEventListener('pointerup', stop); removeEventListener('pointercancel', stop); };
    addEventListener('pointermove', go);
    addEventListener('pointerup', stop);
    addEventListener('pointercancel', stop);
  };
  const swap = (i: number) => setSlots((s) => { const n = [...s]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; return n; });

  const save = () => act(async () => {
    const { el, changed } = openSlots(draft.artwork, t.slots);
    let { artworkPath } = t;
    if (draft.isNew || changed) artworkPath = await cloud.putAsset('templates', await toBlob(el, 'image/png'));
    await cloud.saveTemplate({ ...t, name: t.name.trim() || 'Untitled', artworkPath });
    if (t.artworkPath && artworkPath !== t.artworkPath) await cloud.deleteAsset(t.artworkPath).catch(() => {});
    onClose(true);
  });

  const n = t.slots.length;
  return (
    <>
      <h1>{draft.isNew ? 'New template' : 'Edit template'}</h1>
      <p className="lead"><b>{photos(n)} found.</b> Guests take them in this order. Drag a blue box to move it, or its corner to resize it.</p>
      {draft.notes.map((m) => <p key={m} className="msg warn">{m}</p>)}
      {note}
      <div className="editor">
        <div className="stage" ref={stage} style={{ aspectRatio: t.width / t.height }}>
          {preview && <img src={preview} alt="Preview with sample photos" draggable={false} />}
          {t.slots.map((s, i) => (
            <div key={i} className="slot" onPointerDown={drag(i, false)} style={{
              left: `${(s.x / t.width) * 100}%`, top: `${(s.y / t.height) * 100}%`, width: `${(s.w / t.width) * 100}%`, height: `${(s.h / t.height) * 100}%`,
            }}><b>{i + 1}</b><i onPointerDown={drag(i, true)} /></div>
          ))}
        </div>
        <div style={{ display: 'grid', gap: 20 }}>
          <label className="f">Name <small>Guests see this under the template.</small>
            <input value={t.name} maxLength={40} onChange={(e) => setT({ ...t, name: e.target.value })} />
          </label>
          <div>
            <h2>Photo order</h2>
            <ol className="order">
              {t.slots.map((_, i) => (
                <li key={i}><span>Photo {i + 1}</span>
                  <button aria-label={`Take photo ${i + 1} earlier`} disabled={i === 0} onClick={() => swap(i)}>↑</button>
                  <button aria-label={`Take photo ${i + 1} later`} disabled={i === n - 1} onClick={() => swap(i + 1)}>↓</button>
                  <button aria-label={`Remove photo ${i + 1}`} onClick={() => setSlots((s) => s.filter((_, k) => k !== i))}>Remove</button>
                </li>
              ))}
            </ol>
            <button disabled={n >= MAX_SLOTS} onClick={() => setSlots((s) => [...s, {
              x: Math.round(t.width * 0.1), y: Math.round(t.height * 0.1), w: Math.round(t.width * 0.8), h: Math.round(Math.min(t.width * 0.6, t.height * 0.8)),
            }])}>Add a photo slot</button>
            <p className="hint">A slot you add yourself cuts a rectangle out of the artwork.</p>
          </div>
          <label className="c"><input type="checkbox" checked={t.enabled} onChange={(e) => setT({ ...t, enabled: e.target.checked })} />Show in the booth</label>
          <div className="acts">
            <button className="main" disabled={busy || !n} onClick={save}>Save template</button>
            <button disabled={busy} onClick={() => onClose(false)}>Cancel</button>
            {!n && <span className="hint">Add at least one photo slot to save.</span>}
          </div>
        </div>
      </div>
    </>
  );
}
