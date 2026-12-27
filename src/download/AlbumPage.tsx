import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router';
import { saveZip, zipSummary } from '../shared/album';
import { getBackend } from '../shared/backend';
import type { AlbumResult, Shot } from '../shared/types';
import './download.css';
import { Item } from './DownloadPage';

const day = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
const fetchPage = async (token: string, page: number): Promise<AlbumResult> => {
  try { return await (await getBackend('guest')).album(token, page); } catch { return { status: 'error' }; }
};

/** Every photo of one event, for whoever has the link. */
export default function AlbumPage() {
  const { token = '' } = useParams();
  const [first, setFirst] = useState<AlbumResult>();
  const [shots, setShots] = useState<Shot[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [open, setOpen] = useState<Shot | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  const load = async (page: number) => {
    setBusy(true);
    setNote('');
    const r = await fetchPage(token, page);
    if (r.status === 'ready') {
      setShots((old) => (page ? [...old, ...r.shots] : r.shots));
      setNext(r.more ? page + 1 : null);
    } else if (page) setNote('Cannot load more photos. Check your connection and try again.');
    if (!page) setFirst(r);
    setBusy(false);
  };
  useEffect(() => { void load(0); }, [token]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (open) dialog.current?.showModal(); }, [open]);

  if (!first) return <main className="dl"><p role="status">Opening the photos…</p></main>;
  if (first.status !== 'ready') {
    const [title, text] = {
      error: ['Cannot reach the photos', 'Check your connection and try again.'],
      expired: ['These photos are gone', 'They were deleted after the event, as promised, and cannot be brought back.'],
      invalid: ['This link does not work', 'It is not complete, or it was switched off. Ask the person who sent it for a new one.'],
    }[first.status];
    return (
      <main className="dl">
        <h1>{title}</h1><p role="status">{text}</p>
        {first.status === 'error' && <button disabled={busy} onClick={() => void load(0)}>Try again</button>}
      </main>
    );
  }

  const zip = async (singles: boolean) => {
    setBusy(true);
    setNote('Preparing the download. Keep this page open.');
    async function* pages() {
      for (let page = 0; ; page++) {
        const r = await fetchPage(token, page);
        if (r.status !== 'ready') throw new Error('The download stopped. Check your connection and try again.');
        yield r.shots;
        if (!r.more) return;
      }
    }
    const { total, name } = first;
    try { setNote(zipSummary(await saveZip(name, pages(), singles, (n) => setNote(`Downloading ${n} of ${total}. Keep this page open.`)))); }
    catch (e) { setNote(e instanceof Error ? e.message : String(e)); }
    setBusy(false);
  };

  return (
    <main className="dl wide">
      <h1>{first.name}</h1>
      {!shots.length ? <p role="status">No photos yet. Open this page again once guests have used the booth.</p> : (
        <>
          <p>{first.total} strip{first.total === 1 ? '' : 's'}. Tap one to see it and save it. Photos are deleted from {day(Math.min(...shots.map((s) => Date.parse(s.expiresAt))))}, so save what you want to keep.</p>
          <div className="all">
            <button disabled={busy} onClick={() => void zip(false)}>Download all strips</button>
            <button disabled={busy} onClick={() => void zip(true)}>Download strips and single photos</button>
          </div>
          {note && <p role="status">{note}</p>}
          <div className="grid">
            {shots.map((s, i) => (
              <button key={s.strip} onClick={() => setOpen(s)} aria-label={`Open strip ${i + 1}`}><img src={s.strip} alt="" loading="lazy" /></button>
            ))}
          </div>
          {next !== null && <button disabled={busy} onClick={() => void load(next)}>Show more photos</button>}
        </>
      )}
      <dialog ref={dialog} onClose={() => setOpen(null)} aria-label="Strip and photos">
        {open && (
          <>
            <button className="close" onClick={() => dialog.current?.close()}>Close</button>
            <Item url={open.strip} name="photobooth-strip.jpg" label="Strip" big />
            <div className="shots">{open.photos.map((u, i) => <Item key={u} url={u} name={`photobooth-${i + 1}.jpg`} label={`Photo ${i + 1}`} />)}</div>
          </>
        )}
      </dialog>
    </main>
  );
}
