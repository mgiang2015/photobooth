import { coverCrop } from './slots';

const LONGEST = 1280;

/**
 * Draws a playing video onto a canvas. The video element itself stays out of sight, because
 * phone browsers may put play buttons and other video controls on top of it.
 */
export function paintVideo(video: HTMLVideoElement, screen: HTMLCanvasElement, ratio?: number) {
  const ctx = screen.getContext('2d')!;
  let frame = 0;
  const draw = () => {
    if (!video.videoWidth || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
    const c = coverCrop(video.videoWidth, video.videoHeight, ratio ?? video.videoWidth / video.videoHeight, 1);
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

export interface Clip { still: Blob; ratio: number; seconds: number }

/** Opens a video far enough to know its shape, length and first frame. Rejects when this device cannot play it. */
export async function readClip(blob: Blob): Promise<Clip> {
  const url = URL.createObjectURL(blob);
  const v = document.createElement('video');
  v.muted = true;
  v.playsInline = true;
  v.preload = 'auto';
  v.autoplay = true;
  // iPhones look at the attributes, and only load a video that is part of the page.
  v.setAttribute('muted', '');
  v.setAttribute('playsinline', '');
  v.className = 'unseen';
  document.body.append(v);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await new Promise<void>((ok, no) => {
      timer = setTimeout(() => no(new Error('The video took too long to open.')), 6000);
      const seen = () => { if (v.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) ok(); };
      v.onloadeddata = v.oncanplay = v.onplaying = v.ontimeupdate = seen;
      v.onerror = () => no(new Error('This device cannot play the video.'));
      v.src = url;
      void v.play().catch(() => {}); // iPhones load nothing until a video is asked to play
    });
    if (!v.videoWidth) throw new Error('This device cannot show the pictures in the video.');
    v.pause();
    const el = document.createElement('canvas');
    el.width = v.videoWidth;
    el.height = v.videoHeight;
    el.getContext('2d')!.drawImage(v, 0, 0);
    const still = await new Promise<Blob>((ok, no) => el.toBlob((b) => (b ? ok(b) : no(new Error('The video could not be read.'))), 'image/jpeg', 0.9));
    return { still, ratio: v.videoWidth / v.videoHeight, seconds: Number.isFinite(v.duration) ? v.duration : 0 };
  } finally {
    clearTimeout(timer);
    v.onerror = v.onloadeddata = v.oncanplay = v.onplaying = v.ontimeupdate = null;
    v.pause();
    v.removeAttribute('src');
    v.load();
    v.remove();
    URL.revokeObjectURL(url);
  }
}
