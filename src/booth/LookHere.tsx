import type { CameraSide } from '../shared/types';

/**
 * Points at the camera in the frame of the tablet, at the middle of one side of the screen.
 * `quiet` drops the words, so they do not cover the guests during the countdown.
 */
export function LookHere({ side, quiet }: { side: CameraSide; quiet: boolean }) {
  if (side === 'none') return null;
  return (
    <div className={`lookhere ${quiet ? 'quiet' : ''}`} data-side={side}>
      <div className="rings" aria-hidden><i /><i /><i /></div>
      <span className="words">Look here</span>
      <svg viewBox="0 0 48 48" aria-hidden><path d="M5 24h34M25 9l15 15-15 15" /></svg>
    </div>
  );
}
