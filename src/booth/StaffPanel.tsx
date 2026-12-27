import { useEffect, useRef, useState } from 'react';
import { APP_VERSION, DEMO } from '../shared/config';
import { isOnePiece, methodOf, SLICE_BYTES, PRINT_METHODS, type PrinterProfile } from '../shared/escpos';
import { DEFAULT_PIN } from '../shared/types';
import { engine } from './engine';
import { useEngine } from './hooks';
import { isNative, NativeKiosk, NativePrinter, type ConnectionType } from './native';
import { store, type LocalConfig, type LocalEvent } from './store';

const LOCK_AFTER = 5;
const LOCK_MS = 60_000;
let wrong = 0;
let lockedUntil = 0;

export function StaffPanel({ onClose }: { onClose: () => void }) {
  const [open, setOpen] = useState(false);
  return <div className="panel">{open ? <Tools onClose={onClose} /> : <Pin onOk={() => setOpen(true)} onClose={onClose} />}</div>;
}

function Pin({ onOk, onClose }: { onOk: () => void; onClose: () => void }) {
  const pin = useEngine().settings.pin || DEFAULT_PIN;
  const [typed, setTyped] = useState('');
  const [note, setNote] = useState('');
  // An abandoned keypad must not block the booth.
  useEffect(() => { const t = setTimeout(onClose, 30_000); return () => clearTimeout(t); }, [typed, onClose]);
  const press = (k: string) => {
    if (Date.now() < lockedUntil) { setNote('Too many tries. Wait a minute.'); return; }
    const next = typed + k;
    if (next.length < pin.length) { setTyped(next); setNote(''); return; }
    setTyped('');
    if (next === pin) { wrong = 0; onOk(); return; }
    setNote('Wrong PIN');
    void engine.log('warn', 'WRONG_PIN', 'Wrong PIN entered on the tablet');
    if (++wrong >= LOCK_AFTER) { lockedUntil = Date.now() + LOCK_MS; wrong = 0; }
  };
  return (
    <div className="pin">
      <h2>Staff PIN</h2>
      <output>{'•'.repeat(typed.length)}</output>
      <div className="keys">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((k) => <button key={k} onClick={() => press(k)}>{k}</button>)}
        <button onClick={() => setTyped('')} style={{ fontSize: 17 }}>Clear</button>
        <button onClick={() => press('0')}>0</button>
        <button onClick={onClose} style={{ fontSize: 17 }}>Close</button>
      </div>
      <div role="alert">{note}</div>
    </div>
  );
}

function Tools({ onClose }: { onClose: () => void }) {
  const s = useEngine();
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const act = (work: () => Promise<string>) => async () => {
    setBusy(true);
    setNote(null);
    try { setNote({ ok: true, text: await work() }); } catch (e) { setNote({ ok: false, text: e instanceof Error ? e.message : String(e) }); }
    setBusy(false);
  };
  return (
    <div className="inner">
      <header><h2>Staff panel</h2><button className="main" onClick={onClose}>Close</button></header>

      <section>
        <h3>Status</h3>
        <dl>
          <dt>Booth</dt><dd>{s.boothName}</dd>
          <dt>App version</dt><dd>{APP_VERSION}{DEMO && ' (demo)'}</dd>
          <dt>Server</dt><dd>{s.syncError ? `Problem: ${s.syncError}` : s.online ? 'Connected' : 'Not connected yet'}</dd>
          <dt>Last sync</dt><dd>{s.lastSync ? new Date(s.lastSync).toLocaleString() : 'Never'}</dd>
          <dt>Uploads waiting</dt><dd>{s.pendingUploads}</dd>
          <dt>Templates ready</dt><dd>{s.templates.length}</dd>
          <dt>Printer</dt><dd>{s.printer.state === 'ok' ? 'No problem reported' : s.printer.message || s.printer.state}</dd>
          <dt>Camera</dt><dd>{s.camera.message || 'Not used since the app started'}</dd>
        </dl>
        <div className="acts">
          <button disabled={busy} onClick={act(async () => { await engine.testPrint(); return 'Test strip sent. Check that the border is complete and the face is clear.'; })}>Test print</button>
          <button disabled={busy} onClick={act(() => engine.comparePrintMethods())}>Compare print methods</button>
          <button disabled={busy} onClick={act(() => engine.testCamera())}>Test camera</button>
          <button disabled={busy} onClick={act(async () => { await engine.sync(); const e = engine.state.syncError; if (e) throw new Error(e); return `Synced. ${engine.state.pendingUploads} upload(s) waiting.`; })}>Sync now</button>
          <button disabled={busy} onClick={act(async () => {
            const last = (await store.sessions()).at(-1);
            if (!last) throw new Error('There is no session to print yet.');
            const { problem } = await engine.printSession(last, 1);
            if (problem) throw new Error(problem);
            return 'Last strip sent to the printer.';
          })}>Reprint last strip</button>
          <button onClick={() => location.reload()}>Restart app</button>
          {isNative && <button onClick={act(async () => { await NativeKiosk.exit(); return 'The tablet is unlocked. Restart the app to lock it again.'; })}>Unlock tablet</button>}
          {isNative && <button disabled={busy} onClick={act(async () => {
            if (!releasing) { setReleasing(true); return 'Tap again to remove the lock for good. Locking again then needs a computer.'; }
            await NativeKiosk.release();
            return 'The lock is removed. The app can now be uninstalled.';
          })}>Remove lock for good</button>}
        </div>
        {note && <p className={`note ${note.ok ? '' : 'bad'}`} role="status">{note.text}</p>}
      </section>

      <PrinterSetup config={s.config} />
      {!DEMO && <Account signedIn={s.role === 'booth'} />}
      <Log />
    </div>
  );
}

/** Every half millimetre, up to 4 mm each way. */
const SHIFTS = Array.from({ length: 17 }, (_, i) => i / 2 - 4);

function PrinterSetup({ config }: { config: LocalConfig }) {
  const [found, setFound] = useState<{ address: string; name: string }[] | null>(null);
  const [note, setNote] = useState('');
  const { connection: c, profile: p } = config;
  const [address, setAddress] = useState(c.address);
  const save = (patch: Partial<LocalConfig>) => void engine.setConfig({ ...config, ...patch });
  const profile = (patch: Partial<PrinterProfile>) => save({ profile: { ...p, ...patch } });
  const choose = (type: ConnectionType) => { setFound(null); setNote(''); setAddress(''); save({ connection: { type, address: '', name: '' } }); };
  const search = async () => {
    setNote('Searching');
    try {
      const { devices } = await NativePrinter.list({ type: c.type as 'usb' | 'bluetooth' });
      setFound(devices);
      setNote(devices.length ? '' : c.type === 'usb'
        ? 'No USB printer found. Check the cable and adapter, and that the printer is on.'
        : 'No paired printer found. Pair it first in Android Settings > Bluetooth, then search again.');
    } catch (e) { setNote(e instanceof Error ? e.message : String(e)); }
  };
  return (
    <section>
      <h3>Printer</h3>
      <div className="grid">
        <label>Connection
          <select value={c.type} onChange={(e) => choose(e.target.value as ConnectionType)}>
            <option value="none">Not set up</option>
            {isNative && <option value="usb">USB cable</option>}
            {isNative && <option value="bluetooth">Bluetooth</option>}
            {isNative && <option value="network">Network (IP address)</option>}
            <option value="simulated">Simulated (no paper)</option>
          </select>
        </label>
        {c.type === 'network' && (
          <label>IP address
            <input value={address} placeholder="192.168.1.50" inputMode="decimal" onChange={(e) => setAddress(e.target.value)}
              onBlur={() => save({ connection: { ...c, address: address.trim(), name: address.trim() } })} />
          </label>
        )}
        <label>Print width
          <select value={p.widthDots} onChange={(e) => profile({ widthDots: Number(e.target.value) })}>
            <option value={945}>945 dots (80 mm, 300 dpi)</option>
            <option value={640}>640 dots (80 mm, 203 dpi)</option>
            <option value={576}>576 dots (72 mm, 203 dpi)</option>
            <option value={512}>512 dots (64 mm, 203 dpi)</option>
            <option value={420}>420 dots (58 mm paper)</option>
            <option value={384}>384 dots (58 mm paper)</option>
          </select>
        </label>
        <label>Centre the print
          <select value={p.shiftMm ?? 0} onChange={(e) => profile({ shiftMm: Number(e.target.value) })}>
            {SHIFTS.map((mm) => <option key={mm} value={mm}>{mm === 0 ? 'Not moved' : `${Math.abs(mm)} mm to the ${mm < 0 ? 'left' : 'right'}`}</option>)}
          </select>
        </label>
        <label>Print method
          <select value={methodOf(p).letter} disabled={isOnePiece(p)} onChange={(e) => {
            const { imageCommand, sliceBytes } = PRINT_METHODS.find((m) => m.letter === e.target.value)!;
            profile({ imageCommand, sliceBytes });
          }}>
            {PRINT_METHODS.slice(1).map((m) => <option key={m.letter} value={m.letter}>{m.letter}: {m.label}</option>)}
          </select>
        </label>
        <label className="row"><input type="checkbox" checked={isOnePiece(p)} onChange={(e) => profile({
          onePiece: e.target.checked, sliceBytes: p.sliceBytes === SLICE_BYTES.whole ? undefined : p.sliceBytes,
        })} />Send the whole strip in one piece</label>
        <label className="row"><input type="checkbox" checked={p.cut} onChange={(e) => profile({ cut: e.target.checked })} />Cut the paper after each strip</label>
      </div>
      {(c.type === 'usb' || c.type === 'bluetooth') && (
        <>
          <p>Chosen printer: <b>{c.name || 'none'}</b></p>
          <div className="acts">
            <button onClick={search}>Search for printers</button>
            {found?.map((d) => (
              <button key={d.address} className={d.address === c.address ? 'main' : ''} onClick={() => save({ connection: { ...c, ...d } })}>{d.name}</button>
            ))}
          </div>
        </>
      )}
      {note && <p className="note">{note}</p>}
    </section>
  );
}

function Account({ signedIn }: { signedIn: boolean }) {
  const form = useRef<HTMLFormElement>(null);
  const [note, setNote] = useState('');
  if (signedIn) return (
    <section>
      <h3>Booth account</h3>
      <p>This tablet is signed in.</p>
      <button onClick={() => void engine.signOut()}>Sign out</button>
    </section>
  );
  return (
    <section>
      <h3>Booth account</h3>
      <form ref={form} onSubmit={async (e) => {
        e.preventDefault();
        const d = new FormData(form.current!);
        setNote('Signing in');
        try { await engine.signIn(String(d.get('email')), String(d.get('password'))); setNote(''); } catch (err) { setNote(err instanceof Error ? err.message : String(err)); }
      }}>
        <div className="grid">
          <label>Email<input name="email" type="email" required autoComplete="off" /></label>
          <label>Password<input name="password" type="password" required autoComplete="off" /></label>
        </div>
        <div className="acts"><button className="main">Sign in</button></div>
        {note && <p className="note" role="status">{note}</p>}
      </form>
    </section>
  );
}

function Log() {
  const [events, setEvents] = useState<LocalEvent[]>([]);
  useEffect(() => {
    const load = () => void store.events().then((e) => setEvents(e.slice(0, 60)));
    load();
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, []);
  return (
    <section>
      <h3>Recent log</h3>
      <ol className="log">
        {events.map((e) => (
          <li key={e.id}>{new Date(e.at).toLocaleString()} {e.level === 'info' ? e.code : <b>{e.code}</b>} {e.message}</li>
        ))}
      </ol>
    </section>
  );
}
