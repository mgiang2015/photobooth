import { createContext, useCallback, useContext, useEffect, useRef, useState, type PointerEvent as RPointer, type ReactNode } from 'react';
import type { Backend } from '../shared/backend';
import type { Slot } from '../shared/types';

export const Cloud = createContext<Backend>(null!);
export const useCloud = () => useContext(Cloud);

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Loads data, optionally again every `everyMs`, and keeps the last good copy when a refresh fails. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[], everyMs?: number) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  const run = useRef(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const reload = useCallback(async () => {
    const mine = ++run.current;
    try {
      const d = await load();
      if (mine === run.current) { setData(d); setError(''); }
    } catch (e) { if (mine === run.current) setError(errorText(e)); }
  }, deps);
  useEffect(() => {
    void reload();
    const t = everyMs ? setInterval(() => void reload(), everyMs) : undefined;
    return () => { run.current++; clearInterval(t); };
  }, [reload, everyMs]);
  return { data, error, reload };
}

/** Runs an action and shows how it went. */
export function useAction() {
  const [msg, setMsg] = useState<{ bad: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const act = async (work: () => Promise<string | void>) => {
    setBusy(true);
    setMsg(null);
    try {
      const t = await work();
      if (t) setMsg({ bad: false, text: t });
    } catch (e) { setMsg({ bad: true, text: errorText(e) }); }
    setBusy(false);
  };
  const note = msg && <p className={`msg ${msg.bad ? 'bad' : ''}`} role={msg.bad ? 'alert' : 'status'}>{msg.text}</p>;
  return { act, busy, note };
}

/** Asks once more before doing something that cannot be undone. */
export function Confirm({ label, sure, onYes, disabled }: { label: string; sure: string; onYes: () => void; disabled?: boolean }) {
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!asking) return;
    const t = setTimeout(() => setAsking(false), 5000);
    return () => clearTimeout(t);
  }, [asking]);
  return asking
    ? <button className="danger" onClick={() => { setAsking(false); onYes(); }}>{sure}</button>
    : <button disabled={disabled} onClick={() => setAsking(true)}>{label}</button>;
}

export function FileButton({ children, accept, onFile, main }: { children: ReactNode; accept: string; onFile: (f: File) => void; main?: boolean }) {
  return (
    <label className={`file ${main ? 'main' : ''}`}>
      {children}
      <input type="file" accept={accept} onChange={(e) => {
        const f = e.target.files?.[0];
        e.target.value = '';
        if (f) onFile(f);
      }} />
    </label>
  );
}

export const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** Follows the pointer while a box on `stage` is moved or resized, and keeps the box inside it. Units are those of width and height. */
export function dragBox(
  e: RPointer,
  o: { box: Slot; resize: boolean; stage: HTMLElement; width: number; height: number; min: number },
  onChange: (b: Slot) => void,
) {
  e.preventDefault();
  e.stopPropagation();
  const sx = o.width / o.stage.clientWidth, sy = o.height / o.stage.clientHeight;
  const x0 = e.clientX, y0 = e.clientY, from = o.box;
  const fit = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const go = (m: PointerEvent) => {
    const dx = (m.clientX - x0) * sx, dy = (m.clientY - y0) * sy;
    onChange(o.resize
      ? { ...from, w: fit(from.w + dx, o.min, o.width - from.x), h: fit(from.h + dy, o.min, o.height - from.y) }
      : { ...from, x: fit(from.x + dx, 0, o.width - from.w), y: fit(from.y + dy, 0, o.height - from.h) });
  };
  const stop = () => { removeEventListener('pointermove', go); removeEventListener('pointerup', stop); removeEventListener('pointercancel', stop); };
  addEventListener('pointermove', go);
  addEventListener('pointerup', stop);
  addEventListener('pointercancel', stop);
}
