import { useEffect, useRef, useState } from 'react';
import { boxStyle } from '../shared/pages';
import type { Slot } from '../shared/types';
import { keptPart } from '../shared/slots';
import { paintVideo } from '../shared/videoCanvas';
import { cameraProblem, closeCamera, grab, openCamera } from './camera';
import { engine } from './engine';
import { useEngine, useIdle, usePage, type PageLook } from './hooks';
import { CameraArrow } from './CameraArrow';
import { Background, Stage, StillThere, ZoneButton } from './Stage';

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((ok, no) => {
    const t = setTimeout(ok, ms);
    signal.addEventListener('abort', () => { clearTimeout(t); no(signal.reason); }, { once: true });
  });

/** Pause before the countdown. The first photo gets longer, so guests can find the camera. */
const FIRST_READY_MS = 2600;
const READY_MS = 1200;

interface CaptureProps {
  slots: Slot[];
  shots: number[];
  onDone: (photos: Map<number, HTMLCanvasElement>) => void;
  onCancel: () => void;
}

/** Takes the photos listed in `shots`. The guest keeps or retakes each one before the next countdown. */
export function Capture(props: CaptureProps) {
  const now = usePage('capture');
  // The look is settled once. Swapping it halfway would remove the video element and stop the camera.
  const look = useRef<PageLook>(undefined);
  if (!look.current && !now.loading) look.current = now;
  return look.current ? <Shoot {...props} look={look.current} /> : <Background look={now} />;
}

function Shoot({ slots, shots, onDone, onCancel, look }: CaptureProps & { look: PageLook }) {
  const { settings } = useEngine();
  const video = useRef<HTMLVideoElement>(null);
  const screen = useRef<HTMLCanvasElement>(null);
  const [step, setStep] = useState(0);
  const [phase, setPhase] = useState<'start' | 'ready' | 'count' | 'shot' | 'choose'>('start');
  const [count, setCount] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [camera, setCamera] = useState(0);
  const done = useRef(onDone);
  done.current = onDone;
  // In a picture with its own text, the camera fills the space that was left for it.
  const area = look.ownText ? look.box('camera') : null;
  const view = area && (area.w / area.h) * look.picture!.ratio;
  const answer = useRef<(keep: boolean) => void>(undefined);
  const left = useIdle(phase === 'choose' ? settings.idleSeconds : null, onCancel);

  useEffect(() => {
    const stop = new AbortController();
    let stream: MediaStream | null = null;
    let freeze = () => {};
    const v = video.current!;
    // Phones pause the picture after an interruption, such as a call.
    const resume = () => { if (!stop.signal.aborted) void v.play().catch(() => {}); };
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
        v.srcObject = stream;
        await v.play();
        v.addEventListener('pause', resume);
        setCamera(v.videoWidth / v.videoHeight);
        engine.cameraIs(null, `${v.videoWidth} x ${v.videoHeight}`);
        const { countdownSeconds, mirrorPhotos } = engine.state.settings;
        const taken = new Map<number, HTMLCanvasElement>();
        let ready = FIRST_READY_MS;
        for (let i = 0; i < shots.length;) {
          const slot = slots[shots[i]];
          setStep(i);
          setPhase('ready');
          freeze = paintVideo(v, screen.current!, view ?? slot.w / slot.h);
          await wait(ready, stop.signal);
          ready = READY_MS;
          setPhase('count');
          for (let n = countdownSeconds; n > 0; n--) { setCount(n); await wait(1000, stop.signal); }
          const photo = grab(v, mirrorPhotos);
          freeze();
          setPhase('shot');
          await wait(500, stop.signal);
          setPhase('choose');
          const keep = await new Promise<boolean>((ok, no) => {
            answer.current = ok;
            stop.signal.addEventListener('abort', () => no(stop.signal.reason), { once: true });
          });
          if (!keep) continue;
          taken.set(shots[i], photo);
          i++;
        }
        v.removeEventListener('pause', resume);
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
    return () => { stop.abort(); freeze(); v.removeEventListener('pause', resume); closeCamera(stream); };
  }, [shots, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  if (problem) return (
    <div className="screen capture dark">
      <h2>The camera is not working</h2>
      <p style={{ maxWidth: '40ch', textAlign: 'center' }}>{problem} Please tell a member of staff.</p>
      <button className="big" style={{ background: 'var(--yolk)', color: 'var(--ink)' }}
        onClick={() => { setProblem(null); setPhase('start'); setAttempt(attempt + 1); }}>Try again</button>
      <button className="soft" style={{ color: 'var(--ink)' }} onClick={onCancel}>Back to start</button>
    </div>
  );

  const slot = slots[shots[step]];
  const ratio = slot.w / slot.h;
  const choosing = phase === 'choose';
  const own = look.ownText;
  const last = step === shots.length - 1;
  // Where the finder does not have the shape of the photo window, corner marks show what will be kept.
  const kept = view && camera ? keptPart(camera, view, ratio) : null;
  const finder = (
    <div className="finder" style={own ? undefined : { aspectRatio: ratio, width: `min(92vw, calc(58vh * ${ratio}))` }}>
      <canvas ref={screen} />
      <video className="unseen" ref={video} muted playsInline autoPlay disablePictureInPicture aria-hidden tabIndex={-1} />
      {kept && <div className="kept" style={boxStyle(kept)} />}
      {phase === 'count' && <div className="count" key={count} aria-live="assertive">{count}</div>}
      {phase === 'shot' && <div className="flash" />}
      {own && shots.length > 1 && <span className="nth">{step + 1} / {shots.length}</span>}
    </div>
  );
  return (
    <>
      <Background look={look} />
      {own ? (
        <Stage look={look}>
          <div className="zone" style={look.zone('camera')}>{finder}</div>
          <ZoneButton look={look} zone="retake" label="Retake" disabled={!choosing} onClick={() => answer.current?.(false)} />
          <ZoneButton look={look} zone="confirm" label="Confirm" disabled={!choosing} onClick={() => answer.current?.(true)} />
        </Stage>
      ) : (
        <div className={`screen capture ${look.picture ? 'over' : ''}`}>
          <h2>{phase === 'start' ? 'Starting the camera' : choosing ? last ? 'Happy with this one?' : 'Retake, or next photo?' : shots.length > 1 ? `Photo ${step + 1} of ${shots.length}` : 'Look at the camera'}</h2>
          {finder}
          <div className="pair" style={{ visibility: choosing ? 'visible' : 'hidden' }}>
            <button className="soft" onClick={() => answer.current?.(false)}>Retake</button>
            <button className="soft go" onClick={() => answer.current?.(true)}>{last ? 'See my strip' : 'Next photo'}</button>
          </div>
          <div className="pips">{shots.map((s, i) => <i key={s} className={i < step || (i === step && (phase === 'shot' || choosing)) ? 'done' : i === step ? 'now' : ''} />)}</div>
        </div>
      )}
      {(phase === 'ready' || phase === 'count') && <CameraArrow side={settings.cameraSide} leaving={phase === 'count'} />}
      {choosing && <StillThere left={left} />}
    </>
  );
}
