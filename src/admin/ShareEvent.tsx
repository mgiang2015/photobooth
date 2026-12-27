import { useEffect, useState } from 'react';
import { lastEvent, saveZip, toInput, zipSummary } from '../shared/album';
import { albumUrl } from '../shared/config';
import type { Session, Shot } from '../shared/types';
import { Confirm, errorText, useAction, useCloud, useLoad, when } from './ui';

const AT_ONCE = 50;
const inside = (all: Session[], from: string, to: string) => {
  const a = Date.parse(from), b = Date.parse(to);
  return all.filter((s) => { const t = Date.parse(s.createdAt); return t >= a && t < b; });
};

/** Gives the photos of one event away: as a link, or as a zip file for Dropbox, Google Photos and the like. */
export function ShareEvent() {
  const cloud = useCloud();
  const { act, busy, note } = useAction();
  const sessions = useLoad(() => cloud.allSessions(), [cloud]);
  const albums = useLoad(() => cloud.listAlbums(), [cloud]);
  const [name, setName] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [progress, setProgress] = useState('');

  useEffect(() => { void cloud.getSettings().then((s) => setName((n) => n || s.eventName), () => {}); }, [cloud]);
  useEffect(() => {
    const guess = sessions.data && !from && !to && lastEvent(sessions.data.map((s) => s.createdAt));
    if (guess) { setFrom(toInput(guess.from)); setTo(toInput(guess.to)); }
  }, [sessions.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const chosen = sessions.data && from && to ? inside(sessions.data, from, to) : [];
  const valid = !!from && !!to && from < to;
  // The website updates by itself, the server does not.
  const oldServer = /albums/.test(albums.error) && /schema cache|does not exist/.test(albums.error);

  const zip = (singles: boolean) => act(async () => {
    async function* pages(): AsyncGenerator<Shot[]> {
      const list = inside(await cloud.allSessions(), from, to);
      for (let i = 0; i < list.length; i += AT_ONCE) {
        const part = list.slice(i, i + AT_ONCE);
        const paths = part.flatMap((s) => [s.finalPath!, ...s.photoPaths]);
        const urls = await cloud.photoUrls(paths);
        const link = new Map(paths.map((p, k) => [p, urls[k]]));
        yield part.map((s) => ({
          createdAt: s.createdAt, expiresAt: s.expiresAt, strip: link.get(s.finalPath!)!, photos: s.photoPaths.map((p) => link.get(p)!),
        }));
      }
    }
    try {
      return zipSummary(await saveZip(name.trim(), pages(), singles, (n) => setProgress(`Downloading ${n} of ${chosen.length}. Keep this page open.`)));
    } finally { setProgress(''); }
  });

  return (
    <section className="card" style={{ marginTop: 14 }} aria-labelledby="share-title">
      <h2 id="share-title">Share an event</h2>
      <p className="hint">Make one link with every photo of an event, or download them all to put in Dropbox or Google Photos. The times start at your latest event.</p>
      {sessions.error && <p className="msg bad" role="alert">{sessions.error}</p>}
      <div className="form">
        <label className="f">Name<input value={name} maxLength={80} placeholder="Anna and Ben's wedding" onChange={(e) => setName(e.target.value)} /></label>
        <label className="f">From<input type="datetime-local" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="f">Until<input type="datetime-local" value={to} onChange={(e) => setTo(e.target.value)} /></label>
      </div>
      <p role="status">{progress || (!sessions.data ? 'Counting strips…' : !valid && (from || to) ? 'The end must be after the start.' : `${chosen.length} strip${chosen.length === 1 ? '' : 's'} in this time.`)}</p>
      <div className="acts">
        <button className="main" disabled={busy || !valid || !name.trim() || !!albums.error} onClick={() => act(async () => {
          await cloud.addAlbum({ name: name.trim(), startsAt: new Date(from).toISOString(), endsAt: new Date(to).toISOString() });
          await albums.reload();
          return 'The link is ready below. Anyone who has it can see every photo in it.';
        })}>Create link</button>
        <button disabled={busy || !chosen.length} onClick={() => void zip(false)}>Download strips</button>
        <button disabled={busy || !chosen.length} onClick={() => void zip(true)}>Download strips and single photos</button>
      </div>
      <div style={{ marginTop: 16 }}>{note}</div>
      {albums.error && (oldServer
        ? <p className="msg warn">Links need a one-time server update. Your support engineer finds it in the setup guide under "Update the server". Downloads work already.</p>
        : <p className="msg bad" role="alert">{albums.error}</p>)}
      {!!albums.data?.length && (
        <div className="scroll">
          <table>
            <thead><tr><th>Shared event</th><th>Photos taken</th><th>Link</th></tr></thead>
            <tbody>
              {albums.data.map((a) => (
                <tr key={a.id}>
                  <td><b>{a.name}</b></td>
                  <td>{when(a.startsAt)} to {when(a.endsAt)}</td>
                  <td>
                    <div className="acts">
                      <button onClick={() => act(async () => {
                        try { await navigator.clipboard.writeText(albumUrl(a.token)); } catch (e) { throw new Error(`Copying did not work (${errorText(e)}). Open the link and copy its address.`); }
                        return `Link to ${a.name} copied.`;
                      })}>Copy link</button>
                      <a href={albumUrl(a.token)} target="_blank" rel="noreferrer">Open</a>
                      <Confirm label="Switch off" sure="Switch off this link" disabled={busy} onYes={() => act(async () => {
                        await cloud.deleteAlbum(a.id);
                        await albums.reload();
                        return 'The link no longer works. The photos are still here.';
                      })} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
