import type { CSSProperties, ReactNode } from 'react';
import { fitPicture } from '../shared/slots';
import { useScreenRatio, type PageLook } from './hooks';

/**
 * The page's backdrop. Behind a picture with its own text and buttons this is a blurred copy, which
 * only shows on a screen of a very different shape: see fitPicture.
 */
export function Background({ look }: { look: PageLook }) {
  const { page, picture, loading, ownText } = look;
  if (loading) return <div className="bg loading" data-page={page} />;
  return <div className={`bg ${picture ? 'custom' : page} ${ownText ? 'blur' : ''}`} data-page={page}
    style={picture ? { backgroundImage: `url(${picture.url})` } : undefined} />;
}

/** The admin's picture filling the screen, with the app's live parts placed on it. */
export function Stage({ look, children }: { look: PageLook; children?: ReactNode }) {
  const { url, ratio } = look.picture!;
  const { fills, x, top, bottom } = fitPicture(ratio, useScreenRatio(), look.boxes);
  const shape = {
    aspectRatio: ratio, width: `${fills ? 'max' : 'min'}(100cqw, calc(100cqh * ${ratio}))`,
    ...(fills && { top: 0, translate: `-50% ${-top * 100}%` }),
    '--cut-x': `${x * 100}%`, '--cut-bottom': `${bottom * 100}%`,
  } as CSSProperties;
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
