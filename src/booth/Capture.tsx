import { useEffect, useRef, useState } from 'react';
import type { Slot } from '../shared/types';
import { cameraProblem, closeCamera, grab, openCamera } from './camera';
import { engine } from './engine';

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((ok, no) => {
    const t = setTimeout(ok, ms);
    signal.addEventListener('abort', () => { clearTimeout(t); no(signal.reason); }, { once: true });
  });

/** Takes the photos listed in `shots`, one countdown each, then hands them all back. */
export function Capture({ slots, shots, onDone, onCancel }: {
  slots: Slot[];
  shots: number[];
  onDone: (photos: Map<number, HTMLCanvasElement>) => void;
  onCancel: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const freeze = useRef<HTMLCanvasElement>(null);
  const [step, setStep] = useState(0);
  const [phase, setPhase] = useState<'start' | 'ready' | 'count' | 'shot'>('start');
  const [count, setCount] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const stop = new AbortController();
    let stream: MediaStream | null = null;
    void (async () => {
      try {
        stream = await openCamera();
        if (stop.signal.aborted) { closeCamera(stream); return; }
        // Unplugged, or taken by the system, in the middle of a session.
        stream.getVideoTracks()[0].addEventListener('ended', () => {
          stop.abort();
          const m = 'The camera stopped.';
          engine.cameraIs(m);
          setProblem(m);
        });
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        engine.cameraIs(null, `${v.videoWidth} x ${v.videoHeight}`);
        const { countdownSeconds, mirrorPhotos } = engine.state.settings;
        const taken = new Map<number, HTMLCanvasElement>();
        for (const [i, shot] of shots.entries()) {
          setStep(i);
          setPhase('ready');
          await wait(1200, stop.signal);
          setPhase('count');
          for (let n = countdownSeconds; n > 0; n--) { setCount(n); await wait(1000, stop.signal); }
          const photo = grab(v, mirrorPhotos);
          taken.set(shot, photo);
          const f = freeze.current!;
          f.width = photo.width;
          f.height = photo.height;
          f.getContext('2d')!.drawImage(photo, 0, 0);
          setPhase('shot');
          await wait(1300, stop.signal);
        }
        closeCamera(stream);
        done.current(taken);
      } catch (e) {
        closeCamera(stream);
        if (stop.signal.aborted) return;
        const m = cameraProblem(e);
        engine.cameraIs(m);
        setProblem(m);
      }
    })();
    return () => { stop.abort(); closeCamera(stream); };
  }, [shots, attempt]);

  if (problem) return (
    <div className="screen capture">
      <h2>The camera is not working</h2>
      <p style={{ maxWidth: '40ch', textAlign: 'center' }}>{problem} Please tell a member of staff.</p>
      <button className="big" style={{ background: 'var(--yolk)', color: 'var(--ink)' }}
        onClick={() => { setProblem(null); setPhase('start'); setAttempt(attempt + 1); }}>Try again</button>
      <button className="soft" style={{ color: 'var(--ink)' }} onClick={onCancel}>Back to start</button>
    </div>
  );

  const slot = slots[shots[step]];
  const ratio = slot.w / slot.h;
  return (
    <div className="screen capture">
      <h2>{phase === 'start' ? 'Starting the camera' : shots.length > 1 ? `Photo ${step + 1} of ${shots.length}` : 'Look at the camera'}</h2>
      {/* The finder has the shape of the photo window, so guests see exactly what will be kept. */}
      <div className="finder" style={{ aspectRatio: ratio, width: `min(92vw, calc(68vh * ${ratio}))` }}>
        <video ref={video} muted playsInline />
        <canvas ref={freeze} style={{ visibility: phase === 'shot' ? 'visible' : 'hidden', transform: engine.state.settings.mirrorPhotos ? undefined : 'scaleX(-1)' }} />
        {phase === 'count' && <div className="count" key={count} aria-live="assertive">{count}</div>}
        {phase === 'shot' && <div className="flash" />}
      </div>
      <div className="pips">{shots.map((s, i) => <i key={s} className={i < step || (i === step && phase === 'shot') ? 'done' : i === step ? 'now' : ''} />)}</div>
    </div>
  );
}
