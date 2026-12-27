import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { getBackend } from '../shared/backend';
import type { DownloadResult } from '../shared/types';
import './download.css';

const RETRY_MS = 5000;

export default function DownloadPage() {
  const { token = '' } = useParams();
  const [result, setResult] = useState<DownloadResult | null>(null);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let live = true;
    let t: ReturnType<typeof setTimeout>;
    void getBackend('guest').then((b) => b.download(token)).catch((): DownloadResult => ({ status: 'error' })).then((r) => {
      if (!live) return;
      setResult(r);
      if (r.status === 'pending' || r.status === 'error') t = setTimeout(() => setTries((n) => n + 1), RETRY_MS);
    });
    return () => { live = false; clearTimeout(t); };
  }, [token, tries]);

  if (!result) return <main className="dl"><p role="status">Opening your photos…</p></main>;
  if (result.status === 'ready') {
    const [strip, ...photos] = result.images;
    return (
      <main className="dl">
        <h1>Here are your photos</h1>
        <p>Save them now. This page closes on {new Date(result.expiresAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}.</p>
        <Item url={strip} name="photobooth-strip.jpg" label="Your strip" big />
        <div className="shots">{photos.map((u, i) => <Item key={u} url={u} name={`photobooth-${i + 1}.jpg`} label={`Photo ${i + 1}`} />)}</div>
      </main>
    );
  }
  const says = {
    pending: ['Your photos are on their way', tries > 24
      ? 'This is taking longer than usual. The booth may be offline. Keep this link: it will work as soon as the booth is back online.'
      : 'The booth is still sending them. This page updates by itself.'],
    error: ['Cannot reach your photos', 'Check your connection. This page keeps trying.'],
    expired: ['These photos are gone', 'They were deleted after the event, as promised, and cannot be brought back.'],
    invalid: ['This link is not complete', 'Scan the code on the booth or on your strip again.'],
  }[result.status];
  return <main className="dl"><h1>{says[0]}</h1><p role="status">{says[1]}</p></main>;
}

export function Item({ url, name, label, big }: { url: string; name: string; label: string; big?: boolean }) {
  const [note, setNote] = useState('');
  // The share sheet is the only way to put a picture into the iPhone photo library from a page.
  const save = async () => {
    setNote('');
    try {
      const blob = await (await fetch(url)).blob();
      const file = new File([blob], name, { type: 'image/jpeg' });
      if (navigator.maxTouchPoints > 0 && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file] });
        return;
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return; // closed the share sheet
      setNote('That did not work. Press and hold the picture to save it.');
    }
  };
  return (
    <figure className={big ? 'big' : ''}>
      <img src={url} alt={label} />
      <figcaption><button onClick={save}>Save {label.toLowerCase()}</button>{note && <p role="alert">{note}</p>}</figcaption>
    </figure>
  );
}
