import { canvas } from '../shared/imaging';

/** Turns the browser's error names into something staff can act on. */
export function cameraProblem(e: unknown): string {
  const name = e instanceof DOMException ? e.name : '';
  if (name === 'NotAllowedError') return 'The app is not allowed to use the camera. Allow it in Android Settings > Apps > Photobooth > Permissions.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera was found on this device.';
  if (name === 'NotReadableError' || name === 'AbortError') return 'Another app is using the camera. Close it, or restart the tablet.';
  return e instanceof Error ? e.message : 'The camera did not start.';
}

export async function openCamera(): Promise<MediaStream> {
  if (!navigator.mediaDevices) throw new Error('The camera only works on a secure (https) address.');
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: 'user', width: { ideal: 1920 }, height: { ideal: 1080 } },
  });
}

export const closeCamera = (s: MediaStream | null | undefined) => s?.getTracks().forEach((t) => t.stop());

export function grab(video: HTMLVideoElement, mirror: boolean) {
  if (!video.videoWidth) throw new Error('The camera is not sending a picture yet.');
  const { el, ctx } = canvas(video.videoWidth, video.videoHeight);
  if (mirror) { ctx.translate(el.width, 0); ctx.scale(-1, 1); }
  ctx.drawImage(video, 0, 0);
  return el;
}

/** Opens the camera, takes one frame and reports its size. */
export async function testCamera(): Promise<string> {
  const stream = await openCamera();
  try {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    await video.play();
    const f = grab(video, false);
    const px = f.getContext('2d')!.getImageData(0, 0, f.width, f.height).data;
    let sum = 0;
    for (let i = 0; i < px.length; i += 400) sum += px[i] + px[i + 1] + px[i + 2];
    const brightness = Math.round((sum / (px.length / 400) / 3 / 255) * 100);
    return `Camera works: ${f.width} x ${f.height}, brightness ${brightness}%${brightness < 15 ? ' (very dark: is the lens covered?)' : ''}`;
  } finally {
    closeCamera(stream);
  }
}
