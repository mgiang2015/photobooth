import type { CameraSide } from '../shared/types';

/** Points at the camera in the frame of the tablet, at the middle of one side of the screen. Once `leaving`, the arrow fades out and only the rings stay. */
export function CameraArrow({ side, leaving }: { side: CameraSide; leaving: boolean }) {
  if (side === 'none') return null;
  return (
    <div className={`camera-arrow ${leaving ? 'leaving' : ''}`} data-side={side} aria-hidden>
      <div className="rings"><i /><i /><i /></div>
      <svg viewBox="0 0 48 48"><path d="M5 24h37M26 8l16 16-16 16" /></svg>
    </div>
  );
}
