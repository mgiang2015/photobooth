import QRCode from 'qrcode';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { DEMO, downloadUrl } from '../shared/config';
import { bitmapCanvas, canvas, compose, renderPrint, samplePhoto } from '../shared/imaging';
import type { Template } from '../shared/types';
import './booth.css';
import { Capture } from './Capture';
import { engine } from './engine';
import { useBackground, useEngine, useIdle } from './hooks';
import { isNative, NativeKiosk } from './native';
import { StaffPanel } from './StaffPanel';
import type { LocalSession } from './store';

type Screen =
  | { at: 'home' }
  | { at: 'templates' }
  | { at: 'capture'; template: Template; shots: number[]; photos: HTMLCanvasElement[] }
  | { at: 'review'; template: Template; photos: HTMLCanvasElement[] }
  | { at: 'finish'; session: LocalSession };

const HOLD_MS = 3000;

export function BoothApp() {
  const { ready } = useEngine();
  const [screen, setScreen] = useState<Screen>({ at: 'home' });
  const [panel, setPanel] = useState(false);
  const home = useCallback(() => setScreen({ at: 'home' }), []);

  useEffect(() => { if (isNative) void NativeKiosk.enter().catch(() => {}); }, []);
  useEffect(() => { engine.busy = screen.at !== 'home' || panel; }, [screen, panel]);

  if (!ready) return <div className="booth"><Background page="home" /></div>;
  return (
    <div className="booth" onContextMenu={(e) => e.preventDefault()}>
      {screen.at === 'home' && <Home onStart={() => setScreen({ at: 'templates' })} onStaff={() => setPanel(true)} />}
      {screen.at === 'templates' && (
        <Templates onBack={home} onPick={(template) =>
          setScreen({ at: 'capture', template, photos: [], shots: template.slots.map((_, i) => i) })} />
      )}
      {screen.at === 'capture' && (
        <Capture slots={screen.template.slots} shots={screen.shots} onCancel={home}
          onDone={(taken) => setScreen({
            at: 'review', template: screen.template,
            photos: screen.template.slots.map((_, i) => taken.get(i) ?? screen.photos[i]),
          })} />
      )}
      {screen.at === 'review' && (
        <Review template={screen.template} photos={screen.photos} onIdle={home}
          onRetake={(shots) => setScreen({ at: 'capture', template: screen.template, photos: screen.photos, shots })}
          onSaved={(session) => setScreen({ at: 'finish', session })} />
      )}
      {screen.at === 'finish' && <Finish session={screen.session} onDone={home} />}
      {panel && <StaffPanel onClose={() => setPanel(false)} />}
      {DEMO && !panel && <div className="demo">Demo: photos stay in this browser</div>}
    </div>
  );
}

function Background({ page }: { page: 'home' | 'templates' }) {
  const url = useBackground(page);
  return <div className={`bg ${url ? 'custom' : page}`} data-page={page} style={url ? { backgroundImage: `url(${url})` } : undefined} />;
}

function StillThere({ left }: { left: number }) {
  if (left > 10 || left <= 0) return null;
  return <button className="still"><div className="receipt"><h1>Still there?</h1><p>Starting over in {left}. Touch to keep going.</p></div></button>;
}

function Home({ onStart, onStaff }: { onStart: () => void; onStaff: () => void }) {
  const { settings } = useEngine();
  const hold = useRef<ReturnType<typeof setTimeout>>(undefined);
  const release = () => clearTimeout(hold.current);
  useEffect(() => release, []);
  return (
    <>
      <Background page="home" />
      <button className="tapzone" tabIndex={-1} aria-hidden onClick={onStart} />
      <div className="screen welcome">
        <div className="receipt">
          {settings.eventName && <p className="event">{settings.eventName}</p>}
          <h1>Take a photo.<br />Keep the receipt.</h1>
          <button className="big" onClick={onStart}>Tap to start</button>
        </div>
      </div>
      <button className="corner" aria-label="Staff: hold for 3 seconds" onPointerUp={release} onPointerLeave={release} onPointerCancel={release}
        onPointerDown={() => { hold.current = setTimeout(onStaff, HOLD_MS); }} />
    </>
  );
}

/** The template as guests will see it, with sample people in the windows. */
function useTemplatePreview(t: Template) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    let live = true;
    void engine.asset(t.artworkPath).then(createImageBitmap).then((art) => {
      const el = compose(t, art, t.slots.map((_, i) => samplePhoto(i)));
      if (live) setSrc(el.toDataURL('image/jpeg', 0.8));
    }).catch(() => {});
    return () => { live = false; };
  }, [t.id, t.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  return src;
}

function TemplateCard({ t, onPick }: { t: Template; onPick: () => void }) {
  const src = useTemplatePreview(t);
  const n = t.slots.length;
  return (
    <button className="strip" onClick={onPick} style={{ '--ratio': t.width / t.height } as CSSProperties}>
      {src ? <img className="art" src={src} alt="" /> : <span className="art" style={{ background: 'var(--paper)' }} />}
      <span className="tag">{t.name}<small>{n} photo{n > 1 ? 's' : ''}</small></span>
    </button>
  );
}

function Templates({ onPick, onBack }: { onPick: (t: Template) => void; onBack: () => void }) {
  const { templates, settings } = useEngine();
  const left = useIdle(settings.idleSeconds, onBack);
  return (
    <>
      <Background page="templates" />
      <div className="screen picker">
        <div className="plate"><h2>{templates.length ? 'Pick your strip' : 'No templates yet'}</h2></div>
        {templates.length ? (
          <div className="strips">{templates.map((t) => <TemplateCard key={t.id} t={t} onPick={() => onPick(t)} />)}</div>
        ) : (
          <div className="plate">Please ask a member of staff to switch on a template.</div>
        )}
        <button className="soft" onClick={onBack}>Back</button>
      </div>
      <StillThere left={left} />
    </>
  );
}

function Review({ template, photos, onRetake, onSaved, onIdle }: {
  template: Template; photos: HTMLCanvasElement[];
  onRetake: (shots: number[]) => void; onSaved: (s: LocalSession) => void; onIdle: () => void;
}) {
  const { settings, config } = useEngine();
  const [strip, setStrip] = useState<HTMLCanvasElement | null>(null);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const left = useIdle(saving ? null : settings.idleSeconds, onIdle);

  useEffect(() => {
    let live = true;
    void engine.asset(template.artworkPath).then(createImageBitmap)
      .then((art) => { if (live) setStrip(compose(template, art, photos)); })
      .catch(() => setProblem('This template could not be opened. Please go back and choose another.'));
    return () => { live = false; };
  }, [template, photos]);

  const proof = useMemo(
    () => {
      if (!strip) return null;
      // Averaging the dots two by two looks like the paper does from arm's length. Unscaled dots flicker on screen.
      const dots = bitmapCanvas(renderPrint(strip, config.profile.widthDots, settings));
      const { el, ctx } = canvas(dots.width / 2, dots.height / 2);
      ctx.drawImage(dots, 0, 0, el.width, el.height);
      return el.toDataURL();
    },
    [strip, config, settings],
  );

  const accept = async () => {
    if (!strip || saving) return;
    setSaving(true);
    try { onSaved(await engine.saveSession(template, strip, photos)); } catch (e) {
      setSaving(false);
      setProblem('The photos could not be saved. The tablet may be out of space. Please tell a member of staff.');
      void engine.log('error', 'SAVE_FAILED', e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="screen split">
      {proof && <img className="proof" src={proof} alt="Your strip, as it will print" />}
      <div className="side">
        <h2>Happy with it?</h2>
        <p>Prints in black and white. Your download is in colour.</p>
        {problem && <p className="printing bad" role="alert">{problem}</p>}
        <button className="big" disabled={!strip || saving} onClick={accept}>Print it</button>
        <div className="retakes">
          {photos.length > 1 && photos.map((_, i) => (
            <button key={i} className="soft" disabled={saving} onClick={() => onRetake([i])}>Retake photo {i + 1}</button>
          ))}
          <button className="soft" disabled={saving} onClick={() => onRetake(photos.map((_, i) => i))}>{photos.length > 1 ? 'Retake all' : 'Retake'}</button>
        </div>
        {problem && <button className="soft" onClick={onIdle}>Start over</button>}
      </div>
      <StillThere left={left} />
    </div>
  );
}

function Finish({ session, onDone }: { session: LocalSession; onDone: () => void }) {
  const { settings } = useEngine();
  const url = downloadUrl(session.session.token);
  const [svg, setSvg] = useState('');
  const [print, setPrint] = useState<'busy' | 'ok' | 'bad'>('busy');
  const started = useRef(false);
  const left = useIdle(print === 'busy' ? null : settings.finishSeconds, onDone);

  const run = async () => {
    setPrint('busy');
    setPrint((await engine.printSession(session)) ? 'bad' : 'ok');
  };
  useEffect(() => {
    void QRCode.toString(url, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }).then(setSvg);
    if (!started.current) { started.current = true; void run(); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="screen split">
      <div className="qr" data-url={url} dangerouslySetInnerHTML={{ __html: svg }} />
      <div className="side">
        <h2>Scan for your photos</h2>
        <p>Point your phone's camera at the code to download them in colour. The link works for {settings.retentionDays} days.</p>
        {print === 'busy' && <p className="printing" role="status">Printing your strip…</p>}
        {print === 'ok' && <p className="printing" role="status">Your strip is on its way out of the printer.</p>}
        {print === 'bad' && (
          <>
            <p className="printing bad" role="alert">The strip did not print. Your photos are safe: scan the code, and tell a member of staff.</p>
            <button className="soft" onClick={run}>Try printing again</button>
          </>
        )}
        <button className="big" onClick={onDone}>Done{print !== 'busy' && ` (${left})`}</button>
        {DEMO && <a className="url" href={url} target="_blank" rel="noreferrer">{url}</a>}
      </div>
    </div>
  );
}
