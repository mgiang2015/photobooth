import { useEffect, useState } from 'react';
import { PAGE_SIZE } from '../shared/backend';
import { downloadUrl } from '../shared/config';
import type { Session } from '../shared/types';
import { ShareEvent } from './ShareEvent';
import { Confirm, errorText, useAction, useCloud, when } from './ui';

const PRINTED = { pending: 'Not confirmed as printed', printed: 'Printed', failed: 'Did not print' };
type Item = Session & { url: string };

export function Photos() {
  const cloud = useCloud();
  const [items, setItems] = useState<Item[]>();
  const [more, setMore] = useState(false);
  const [error, setError] = useState('');
  const { act, busy, note } = useAction();

  const load = async (before?: string) => {
    try {
      const page = await cloud.listSessions(before);
      const urls = await cloud.photoUrls(page.map((s) => s.finalPath!));
      const next = page.map((s, i) => ({ ...s, url: urls[i] }));
      setItems((old) => (before ? [...(old ?? []), ...next] : next));
      setMore(page.length === PAGE_SIZE);
      setError('');
    } catch (e) { setError(errorText(e)); }
  };
  useEffect(() => { void load(); }, [cloud]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <div className="top"><h1>Photos</h1><button onClick={() => void load()}>Refresh</button></div>
      <ShareEvent />
      <h2>All strips</h2>
      <p className="lead">Newest first. Reprinting works for the last 50 sessions, which stay on the tablet. Deleting removes the photos everywhere and closes the guest's link.</p>
      {error && <p className="msg bad" role="alert">{error}</p>}
      {note}
      {items?.length === 0 && <div className="card">No photos yet. They appear here after a guest prints a strip.</div>}
      <div className="shots">
        {items?.map((s) => (
          <article key={s.id} className="card">
            <img src={s.url} alt={`Strip from ${when(s.createdAt)}`} loading="lazy" />
            <p><b>{when(s.createdAt)}</b><br />{s.templateName}<br />{PRINTED[s.printStatus]}</p>
            <div className="acts">
              <a href={downloadUrl(s.token)} target="_blank" rel="noreferrer">Guest page</a>
              <button disabled={busy || !s.boothId} onClick={() => act(async () => {
                await cloud.sendCommand(s.boothId!, 'reprint', { sessionId: s.id });
                return 'Reprint sent. The result shows under Booths.';
              })}>Reprint</button>
              <Confirm label="Delete" sure="Delete for good" disabled={busy} onYes={() => act(async () => {
                await cloud.deleteSession(s);
                if (s.boothId) await cloud.sendCommand(s.boothId, 'forget', { sessionId: s.id });
                setItems((l) => l?.filter((x) => x.id !== s.id));
                return 'Deleted.';
              })} />
            </div>
          </article>
        ))}
      </div>
      {more && <p><button onClick={() => void load(items!.at(-1)!.createdAt)}>Show older photos</button></p>}
    </>
  );
}
