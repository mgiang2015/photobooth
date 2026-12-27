import QRCode from 'qrcode';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { DEMO, downloadUrl } from '../shared/config';
import { bitmapCanvas, canvas, compose, renderPrint, samplePhoto } from '../shared/imaging';
import { Motion } from '../shared/Motion';
import type { Template } from '../shared/types';
import './booth.css';
import { Capture } from './Capture';
import { engine, type PrintResult } from './engine';
import { useBlobUrl, useEngine, useIdle, usePage, usePreloadedPages } from './hooks';
import { isNative, NativeKiosk } from './native';
import { Background, Stage, StillThere, ZoneButton } from './Stage';
import { StaffPanel } from './StaffPanel';
import type { LocalSession } from './store';

type Screen =
  | { at: 'home' }
  | { at: 'templates' }
  | { at: 'capture'; template: Template; shots: number[]; photos: HTMLCanvasElement[] }
  | { at: 'review'; template: Template; photos: HTMLCanvasElement[] }
  | { at: 'printing'; session: LocalSession; copies: number }
  | { at: 'finish'; session: LocalSession; copies: number; job: Promise<PrintResult> };

const HOLD_MS = 3000;

export function BoothApp() {
  const { ready, settings } = useEngine();
  usePreloadedPages();
  const [screen, setScreen] = useState<Screen>({ at: 'home' });
  const [panel, setPanel] = useState(false);
  /** What this guest chose, kept while they retake photos. */
  const [chosen, setChosen] = useState<number | null>(null);
  const most = settings.chooseCopies ? settings.maxCopies : settings.copies;
  const copies = Math.min(most, chosen ?? settings.copies);
  const home = useCallback(() => { setChosen(null); setScreen({ at: 'home' }); }, []);

  useEffect(() => { if (isNative) void NativeKiosk.enter().catch(() => {}); }, []);
  useEffect(() => { engine.busy = screen.at !== 'home' || panel; }, [screen, panel]);

  if (!ready) return <div className="booth"><div className="bg loading" /></div>;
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
          copies={copies} most={settings.chooseCopies ? most : 1} onCopies={setChosen}
          onRetake={(shots) => setScreen({ at: 'capture', template: screen.template, photos: screen.photos, shots })}
          onSaved={(session) => setScreen({ at: 'printing', session, copies })} />
      )}
      {screen.at === 'printing' && <Printing session={screen.session} copies={screen.copies} onNext={(job) => setScreen({ ...screen, at: 'finish', job })} />}
      {screen.at === 'finish' && <Finish session={screen.session} copies={screen.copies} job={screen.job} onDone={home} />}
      {panel && <StaffPanel onClose={() => setPanel(false)} />}
      {DEMO && !panel && <div className="demo">Demo: photos stay in this browser</div>}
    </div>
  );
}

function Home({ onStart, onStaff }: { onStart: () => void; onStaff: () => void }) {
  const { settings } = useEngine();
  const hold = useRef<ReturnType<typeof setTimeout>>(undefined);
  const release = () => clearTimeout(hold.current);
  useEffect(() => release, []);
  const look = usePage('home');
  return (
    <>
      <Background look={look} />
      {look.ownText && <Stage look={look} />}
      <button className="tapzone" {...(look.ownText ? { 'aria-label': 'Tap to start' } : { tabIndex: -1, 'aria-hidden': true })} onClick={onStart} />
      {!look.ownText && !look.loading && <div className="screen welcome">
        <div className="receipt">
          {settings.eventName && <p className="event">{settings.eventName}</p>}
          <h1>Take a photo.<br />Keep the receipt.</h1>
          <button className="big" onClick={onStart}>Tap to start</button>
        </div>
      </div>}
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

/** The bare artwork, so the admin's picture shows through its photo windows. */
function useArtwork(t: Template) {
  const [blob, setBlob] = useState<Blob | null>(null);
  useEffect(() => {
    let live = true;
    void engine.asset(t.artworkPath).then((b) => { if (live) setBlob(b); }).catch(() => {});
    return () => { live = false; };
  }, [t.artworkPath]);
  return useBlobUrl(blob);
}

interface CardProps { t: Template; on: boolean; onPick: () => void }

function CardButton({ t, on, onPick, src, bare }: CardProps & { src?: string; bare?: boolean }) {
  const n = t.slots.length;
  const count = `${n} photo${n > 1 ? 's' : ''}`;
  return (
    <button className={`strip ${on ? 'on' : ''}`} aria-pressed={on} aria-label={`${t.name}, ${count}`} onClick={onPick} style={{ '--ratio': t.width / t.height } as CSSProperties}>
      {src ? <img className="art" src={src} alt="" draggable={false} /> : <span className="art" style={{ background: bare ? undefined : 'var(--paper)' }} />}
      {!bare && <span className="tag">{t.name}<small>{count}</small></span>}
    </button>
  );
}
const TemplateCard = (p: CardProps) => <CardButton {...p} src={useTemplatePreview(p.t)} />;
const BareCard = (p: CardProps) => <CardButton {...p} src={useArtwork(p.t)} bare />;

function Templates({ onPick, onBack }: { onPick: (t: Template) => void; onBack: () => void }) {
  const { templates, settings } = useEngine();
  const look = usePage('templates');
  const left = useIdle(settings.idleSeconds, onBack);
  const [chosen, setChosen] = useState<string | null>(null);
  const pick = templates.find((t) => t.id === chosen) ?? (templates.length === 1 ? templates[0] : undefined);
  const confirm = () => { if (pick) onPick(pick); };
  const Card = look.ownText ? BareCard : TemplateCard;
  const strips = <div className="strips">{templates.map((t) => <Card key={t.id} t={t} on={t === pick} onPick={() => setChosen(t.id)} />)}</div>;
  const none = <div className="plate">Please ask a member of staff to switch on a template.</div>;
  return (
    <>
      <Background look={look} />
      {look.ownText ? (
        <Stage look={look}>
          <div className="zone bare" style={look.zone('strips')}>{templates.length ? strips : none}</div>
          <ZoneButton look={look} zone="back" label="Back" onClick={onBack} />
          <ZoneButton look={look} zone="confirm" label="Confirm" disabled={!pick} onClick={confirm} />
        </Stage>
      ) : !look.loading && (
        <div className="screen picker">
          <div className="plate"><h2>{templates.length ? 'Pick your strip' : 'No templates yet'}</h2></div>
          {templates.length ? strips : none}
          <div className="pair">
            <button className="soft" onClick={onBack}>Back</button>
            {templates.length > 0 && <button className="soft go" disabled={!pick} onClick={confirm}>Confirm</button>}
          </div>
        </div>
      )}
      <StillThere left={left} />
    </>
  );
}

/** Minus and plus around the number of copies. Drawn by the app, also on pictures with their own buttons, because the number changes. */
function Copies({ value, most, disabled, onChange }: { value: number; most: number; disabled: boolean; onChange: (n: number) => void }) {
  return (
    <div className="copies" role="group" aria-label="Copies to print">
      <button aria-label="One copy more" disabled={disabled || value >= most} onClick={() => onChange(value + 1)}>+</button>
      <output><b>{value}</b><small>{value === 1 ? 'copy' : 'copies'}</small></output>
      <button aria-label="One copy fewer" disabled={disabled || value <= 1} onClick={() => onChange(value - 1)}>−</button>
    </div>
  );
}

function Review({ template, photos, copies, most, onCopies, onRetake, onSaved, onIdle }: {
  template: Template; photos: HTMLCanvasElement[];
  /** `most` is 1 when guests have no choice. */
  copies: number; most: number; onCopies: (n: number) => void;
  onRetake: (shots: number[]) => void; onSaved: (s: LocalSession) => void; onIdle: () => void;
}) {
  const { settings, config } = useEngine();
  const [strip, setStrip] = useState<HTMLCanvasElement | null>(null);
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);
  const left = useIdle(saving ? null : settings.idleSeconds, onIdle);
  const look = usePage('review');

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

  const alt = 'Your strip, as it will print';
  const quantity = most > 1 && <Copies value={copies} most={most} disabled={saving} onChange={onCopies} />;
  if (look.ownText) return (
    <>
      <Background look={look} />
      <Stage look={look}>
        <div className="zone fit" style={look.zone('strip')}>{proof && <img className="proof" src={proof} alt={alt} />}</div>
        {quantity && <div className="zone amount" style={look.zone('copies')}>{quantity}</div>}
        <ZoneButton look={look} zone="print" label="Print" disabled={!strip || saving} onClick={accept} />
        {problem && <div className="notice" role="alert"><p>{problem}</p><button className="soft" onClick={onIdle}>Start over</button></div>}
      </Stage>
      <StillThere left={left} />
    </>
  );
  return (
    <>
    <Background look={look} />
    <div className={`screen split ${look.picture ? 'over' : ''}`}>
      {proof && <img className="proof" src={proof} alt={alt} />}
      <div className="side">
        <h2>Happy with it?</h2>
        <p>Prints in black and white. Your download is in colour.</p>
        {problem && <p className="printing bad" role="alert">{problem}</p>}
        {quantity}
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
    </>
  );
}

const pause = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));
/** How long the drawn animation, or a picture without a known length, stays on. */
const PRINT_PAGE_MS = 5000;
const LONGEST_CLIP_MS = 20_000;
/** A printer that does not answer must not keep guests from their QR code. */
const PRINT_WAIT_MS = 45_000;

/** Shown until the strip is printed and the animation has played once. A failed print moves on at once. */
function Printing({ session, copies, onNext }: { session: LocalSession; copies: number; onNext: (job: Promise<PrintResult>) => void }) {
  const look = usePage('printing');
  const strip = useBlobUrl(session.final);
  const job = useRef<Promise<PrintResult>>(undefined);
  const next = useRef(onNext);
  next.current = onNext;
  // Just short of the clip's length, so it does not visibly start again.
  const shown = look.picture?.seconds ? Math.min(LONGEST_CLIP_MS, look.picture.seconds * 1000 - 100) : PRINT_PAGE_MS;

  useEffect(() => {
    if (look.loading) return;
    let live = true;
    const print = (job.current ??= engine.printSession(session, copies));
    const played = pause(shown);
    void Promise.race([print.then(({ problem }) => (problem ? undefined : played)), pause(PRINT_WAIT_MS)])
      .then(() => { if (live) next.current(print); });
    return () => { live = false; };
  }, [look.loading]); // eslint-disable-line react-hooks/exhaustive-deps

  const motion = look.picture?.motion && <Motion blob={look.picture.motion} />;
  if (look.ownText) return (
    <>
      <Background look={look} />
      <Stage look={look}>{motion}<span className="sr" role="status">Your receipt is printing</span></Stage>
    </>
  );
  if (look.loading) return <Background look={look} />;
  return (
    <>
      <Background look={look} />
      {motion}
      <div className="screen printer" role="status">
        {look.picture ? <div className="plate"><h2>Your receipt is printing</h2></div> : (
          <>
            <h1>Your receipt is printing</h1>
            <div className="slotline" />
            <div className="outlet">{strip && <img src={strip} alt="" />}</div>
          </>
        )}
      </div>
    </>
  );
}

function Finish({ session, copies, job, onDone }: { session: LocalSession; copies: number; job: Promise<PrintResult>; onDone: () => void }) {
  const { settings } = useEngine();
  const look = usePage('finish');
  const url = downloadUrl(session.session.token);
  const [svg, setSvg] = useState('');
  const [print, setPrint] = useState<'busy' | 'ok' | 'bad'>('busy');
  /** Copies that still have to come out. */
  const [missing, setMissing] = useState(copies);
  const left = useIdle(print === 'busy' ? null : settings.finishSeconds, onDone);

  const follow = async (p: Promise<PrintResult>) => {
    setPrint('busy');
    const { problem, printed } = await p;
    setMissing((n) => n - printed);
    setPrint(problem ? 'bad' : 'ok');
  };
  const run = () => follow(engine.printSession(session, missing));
  const failed = `${missing < copies ? `Only ${copies - missing} of ${copies} copies printed.` : copies > 1 ? 'The strips did not print.' : 'The strip did not print.'} Your photos are safe: scan the code, and tell a member of staff.`;
  const retry = missing < copies ? `Print the other ${missing > 1 ? missing : 'one'}` : 'Try printing again';
  useEffect(() => {
    void QRCode.toString(url, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }).then(setSvg);
    void follow(job);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Without a visible Done button any touch finishes, but not one left over from tapping Print.
  const opened = useRef(Date.now());
  if (look.ownText) return (
    <>
      <Background look={look} />
      <Stage look={look}>
        <button className="tapzone" aria-label="Done" onClick={() => { if (Date.now() - opened.current > 3000) onDone(); }} />
        <div className="zone qr" style={look.zone('qr')} data-url={url} data-print={print} dangerouslySetInnerHTML={{ __html: svg }} />
        {print === 'bad' && (
          <div className="notice" role="alert">
            <p>{failed}</p>
            <button className="soft" onClick={run}>{retry}</button>
          </div>
        )}
      </Stage>
    </>
  );
  return (
    <>
    <Background look={look} />
    <div className={`screen split ${look.picture ? 'over' : ''}`}>
      <div className="qr" data-url={url} dangerouslySetInnerHTML={{ __html: svg }} />
      <div className="side">
        <h2>Scan for your photos</h2>
        <p>Point your phone's camera at the code to download them in colour. The link works for {settings.retentionDays} days.</p>
        {print === 'busy' && <p className="printing" role="status">{copies > 1 ? `Printing your ${copies} strips…` : 'Printing your strip…'}</p>}
        {print === 'ok' && <p className="printing" role="status">{copies > 1 ? `Your ${copies} strips are on their way out of the printer.` : 'Your strip is on its way out of the printer.'}</p>}
        {print === 'bad' && (
          <>
            <p className="printing bad" role="alert">{failed}</p>
            <button className="soft" onClick={run}>{retry}</button>
          </>
        )}
        <button className="big" onClick={onDone}>Done{print !== 'busy' && ` (${left})`}</button>
        {DEMO && <a className="url" href={url} target="_blank" rel="noreferrer">{url}</a>}
      </div>
    </div>
    </>
  );
}
