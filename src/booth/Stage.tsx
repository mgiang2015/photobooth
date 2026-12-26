import type { ReactNode } from 'react';
import type { PageLook } from './hooks';

/**
 * The page's backdrop. A picture with its own text and buttons is always shown whole, so that nothing
 * the guest needs is cut off; a blurred copy fills the rest of the screen.
 */
export function Background({ look }: { look: PageLook }) {
  const { page, picture, loading, ownText } = look;
  if (loading) return <div className="bg loading" data-page={page} />;
  return <div className={`bg ${picture ? 'custom' : page} ${ownText ? 'blur' : ''}`} data-page={page}
    style={picture ? { backgroundImage: `url(${picture.url})` } : undefined} />;
}

/** The admin's picture at its own shape, with the app's live parts placed on it. */
export function Stage({ look, children }: { look: PageLook; children?: ReactNode }) {
  const { url, ratio } = look.picture!;
  // A picture that is almost the screen's shape fills it, instead of leaving two thin strips.
  const fills = Math.abs((ratio * innerHeight) / innerWidth - 1) < 0.03;
  const shape = fills ? { width: '100%', height: '100%' } : { aspectRatio: ratio, width: `min(100cqw, calc(100cqh * ${ratio}))` };
  return (
    <div className="stage" data-page={look.page} style={{ ...shape, backgroundImage: `url(${url})` }}>
      {children}
    </div>
  );
}

/** An invisible button over one that is drawn in the picture. */
export function ZoneButton({ look, zone, label, disabled, onClick }: {
  look: PageLook; zone: string; label: string; disabled?: boolean; onClick: () => void;
}) {
  return <button className="zone press" style={look.zone(zone)} aria-label={label} disabled={disabled} onClick={onClick} />;
}

export function StillThere({ left }: { left: number }) {
  if (left > 10 || left <= 0) return null;
  return <button className="still"><div className="receipt"><h1>Still there?</h1><p>Starting over in {left}. Touch to keep going.</p></div></button>;
}
