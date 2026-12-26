import { coverCrop } from '../shared/slots';

const LONGEST = 1280;

/**
 * Draws the live camera onto a canvas. The video element itself stays out of sight, because
 * phone browsers may put play buttons and other video controls on top of it.
 */
export function startViewfinder(video: HTMLVideoElement, screen: HTMLCanvasElement, ratio: number) {
  const ctx = screen.getContext('2d')!;
  let frame = 0;
  const draw = () => {
    if (!video.videoWidth) return;
    const c = coverCrop(video.videoWidth, video.videoHeight, ratio, 1);
    const k = Math.min(1, LONGEST / Math.max(c.w, c.h));
    const w = Math.round(c.w * k), h = Math.round(c.h * k);
    if (screen.width !== w || screen.height !== h) { screen.width = w; screen.height = h; }
    ctx.drawImage(video, c.x, c.y, c.w, c.h, 0, 0, w, h);
  };
  const loop = () => { draw(); frame = requestAnimationFrame(loop); };
  loop();
  /** Stops on the current frame. */
  return () => cancelAnimationFrame(frame);
}
