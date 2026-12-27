import QRCode from 'qrcode';
import { bitmapToRgba, dither, type Bitmap, type Tone } from './escpos';
import { coverCrop, detectSlots, STRIP_HEIGHT, STRIP_WIDTH } from './slots';
import type { Slot, Template } from './types';

export type Picture = HTMLCanvasElement | ImageBitmap;

export function canvas(w: number, h: number) {
  const el = document.createElement('canvas');
  el.width = Math.round(w);
  el.height = Math.round(h);
  const ctx = el.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  return { el, ctx };
}

export const toBlob = (el: HTMLCanvasElement, type = 'image/jpeg', quality = 0.92) =>
  new Promise<Blob>((ok, fail) =>
    el.toBlob((b) => (b ? ok(b) : fail(new Error('Could not encode the image'))), type, quality));

/** The colour strip: photos first, artwork on top, so the artwork's edges frame each photo. */
export function compose(t: Pick<Template, 'width' | 'height' | 'slots'>, artwork: Picture, photos: Picture[]) {
  const { el, ctx } = canvas(t.width, t.height);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, t.width, t.height);
  t.slots.forEach((s, i) => {
    const photo = photos[i];
    if (!photo) return;
    const c = coverCrop(photo.width, photo.height, s.w, s.h);
    ctx.drawImage(photo, c.x, c.y, c.w, c.h, s.x, s.y, s.w, s.h);
  });
  ctx.drawImage(artwork, 0, 0, t.width, t.height);
  return el;
}

/**
 * Opens a rectangle in the artwork for every slot that is not transparent yet, such as one
 * the admin added by hand. Without this the photo would be hidden behind the artwork.
 */
export function openSlots(artwork: Picture, slots: Slot[]) {
  const { el, ctx } = canvas(artwork.width, artwork.height);
  ctx.drawImage(artwork, 0, 0);
  let changed = false;
  for (const s of slots) {
    const px = ctx.getImageData(s.x, s.y, s.w, s.h).data;
    let clear = 0;
    for (let i = 3; i < px.length; i += 4) if (px[i] < 128) clear++;
    if (clear / (px.length / 4) < 0.1) { ctx.clearRect(s.x, s.y, s.w, s.h); changed = true; }
  }
  return { el, changed };
}

/** What goes on paper: the strip at print width in black dots, with the QR code underneath. */
export function renderPrint(strip: Picture, widthDots: number, tone: Tone, qrUrl?: string): Bitmap {
  const h = Math.round((strip.height * widthDots) / strip.width);
  const qr = qrUrl ? QRCode.create(qrUrl, { errorCorrectionLevel: 'M' }).modules : null;
  // Whole-dot modules and a 4-module quiet zone keep the code easy to scan.
  const module = qr ? Math.max(3, Math.floor((widthDots * 0.42) / qr.size)) : 0;
  const qrSize = qr ? qr.size * module : 0;
  const captionSize = Math.round(widthDots / 20);
  const extra = qr ? module * 4 + qrSize + captionSize * 2 : 0;
  const { el, ctx } = canvas(widthDots, h + extra);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, el.width, el.height);
  ctx.drawImage(strip, 0, 0, widthDots, h);
  if (qr) {
    const left = Math.floor((widthDots - qrSize) / 2), top = h + module * 4;
    ctx.fillStyle = '#000';
    for (let y = 0; y < qr.size; y++)
      for (let x = 0; x < qr.size; x++)
        if (qr.get(y, x)) ctx.fillRect(left + x * module, top + y * module, module, module);
    ctx.font = `700 ${captionSize}px "Bricolage Grotesque Variable", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('Scan for colour photos', widthDots / 2, top + qrSize + captionSize * 1.5);
  }
  const px = ctx.getImageData(0, 0, el.width, el.height);
  return dither(px.data, el.width, el.height, tone);
}

export function bitmapCanvas(b: Bitmap) {
  const { el, ctx } = canvas(b.width, b.height);
  ctx.putImageData(new ImageData(bitmapToRgba(b), b.width, b.height), 0, 0);
  return el;
}

/** Reads uploaded artwork, checks its size and finds its photo windows. */
export async function readArtwork(file: Blob) {
  const src = await createImageBitmap(file);
  // Another resolution of the same shape can be scaled. Another shape would be stretched or cut.
  if (Math.abs(src.height / src.width / (STRIP_HEIGHT / STRIP_WIDTH) - 1) > 0.005)
    throw new Error(`This artwork is ${src.width} × ${src.height} pixels. Templates must be ${STRIP_WIDTH} × ${STRIP_HEIGHT} pixels.`);
  const { el, ctx } = canvas(STRIP_WIDTH, STRIP_HEIGHT);
  ctx.drawImage(src, 0, 0, STRIP_WIDTH, STRIP_HEIGHT);
  const SHRINK = 3; // divides both sides exactly
  const small = canvas(STRIP_WIDTH / SHRINK, STRIP_HEIGHT / SHRINK);
  small.ctx.drawImage(el, 0, 0, small.el.width, small.el.height);
  const px = small.ctx.getImageData(0, 0, small.el.width, small.el.height);
  const slots = detectSlots(px.data, small.el.width, small.el.height, SHRINK);
  return { artwork: el, slots, sourceWidth: src.width, sourceHeight: src.height };
}

/** Stand-in portraits for previews and test prints: a full tonal range, no real person. */
export function samplePhoto(i: number, w = 960, h = 720) {
  const { el, ctx } = canvas(w, h);
  const hue = [205, 340, 95, 30, 265, 170][i % 6];
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, `hsl(${hue} 60% 88%)`);
  g.addColorStop(1, `hsl(${hue} 55% 42%)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  const cx = w / 2 + (i % 2 ? 1 : -1) * w * 0.03, r = h * 0.24, cy = h * 0.45;
  ctx.fillStyle = `hsl(${hue + 150} 35% 32%)`;
  ctx.beginPath();
  ctx.ellipse(cx, h * 1.05, r * 1.9, h * 0.36, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'hsl(20 30% 16%)';
  ctx.beginPath();
  ctx.arc(cx, cy - r * 0.18, r * 1.12, Math.PI, 0);
  ctx.fill();
  const face = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r * 1.1);
  face.addColorStop(0, 'hsl(28 62% 80%)');
  face.addColorStop(1, 'hsl(24 45% 56%)');
  ctx.fillStyle = face;
  ctx.beginPath();
  ctx.ellipse(cx, cy, r * 0.88, r, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#1d1512';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(cx + s * r * 0.34, cy - r * 0.1, r * 0.08, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = '#1d1512';
  ctx.lineWidth = r * 0.07;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy + r * 0.15, r * 0.4, 0.15 * Math.PI, 0.85 * Math.PI);
  ctx.stroke();
  return el;
}

/** Strip printed by "Test print": edges, greys, a face, fine text. */
/** One sample for the comparison sheet. The slanted line shows missing rows, the greys show faint lines. */
export function methodSample(widthDots: number, letter: string, label: string) {
  const w = widthDots, h = Math.round(w * 0.45);
  const { el, ctx } = canvas(w, h);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = ctx.strokeStyle = '#000';
  ctx.font = `800 ${w * 0.2}px "Bricolage Grotesque Variable", sans-serif`;
  ctx.fillText(letter, w * 0.03, w * 0.2);
  ctx.font = `500 ${w / 34}px "DM Mono", monospace`;
  label.split(', ').forEach((l, i) => ctx.fillText(l, w * 0.03, w * (0.27 + i * 0.045)));
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(w * 0.3, 0);
  ctx.lineTo(w * 0.42, h);
  ctx.stroke();
  ctx.drawImage(samplePhoto(0), w * 0.45, 0, w * 0.35, h);
  ctx.fillStyle = '#777';
  ctx.fillRect(w * 0.82, 0, w * 0.08, h);
  ctx.fillStyle = '#000';
  ctx.fillRect(w * 0.9, 0, w * 0.1, h);
  ctx.fillRect(0, h - 4, w, 4);
  return el;
}

export function testStrip(widthDots: number, lines: string[]) {
  const { el, ctx } = canvas(widthDots, widthDots * 1.25);
  const w = widthDots;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, el.height);
  ctx.strokeStyle = ctx.fillStyle = '#000';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, w - 2, el.height - 2);
  ctx.font = `800 ${w / 12}px "Bricolage Grotesque Variable", sans-serif`;
  ctx.fillText('TEST PRINT', w * 0.04, w * 0.11);
  ctx.font = `500 ${w / 26}px "DM Mono", monospace`;
  lines.forEach((l, i) => ctx.fillText(l, w * 0.04, w * (0.17 + i * 0.05)));
  for (let i = 0; i < 9; i++) {
    const v = Math.round((i * 255) / 8);
    ctx.fillStyle = `rgb(${v} ${v} ${v})`;
    ctx.fillRect(w * (0.04 + i * 0.102), w * 0.4, w * 0.102, w * 0.1);
  }
  ctx.drawImage(samplePhoto(0), w * 0.04, w * 0.53, w * 0.92, w * 0.69);
  return el;
}
