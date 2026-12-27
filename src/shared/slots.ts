import type { Slot } from './types';

export const MAX_SLOTS = 6;
/** Every template, print and finished strip has this size: 80 x 240 mm at 300 dpi. */
export const STRIP_WIDTH = 945;
export const STRIP_HEIGHT = 2835;

export const hasStripSize = (t: { width: number; height: number }) => t.width === STRIP_WIDTH && t.height === STRIP_HEIGHT;

const MIN_AREA = 0.01; // of the whole artwork: smaller holes are decoration
const MIN_FILL = 0.4; // of the hole's own box: lower means a frame or margin, not a window

/**
 * Finds the transparent windows in artwork and returns them in photo order:
 * top to bottom, then left to right. `rgba` may be a scaled-down copy; `scale`
 * converts its pixels back to artwork pixels.
 */
export function detectSlots(rgba: Uint8ClampedArray, w: number, h: number, scale = 1): Slot[] {
  const seen = new Uint8Array(w * h);
  const open = (i: number) => rgba[i * 4 + 3] < 128;
  const found: Slot[] = [];
  const stack: number[] = [];

  for (let start = 0; start < w * h; start++) {
    if (seen[start] || !open(start)) continue;
    let x0 = w, y0 = h, x1 = 0, y1 = 0, area = 0;
    seen[start] = 1;
    stack.push(start);
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w, y = (i - x) / w;
      area++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x > 0 && !seen[i - 1] && open(i - 1)) { seen[i - 1] = 1; stack.push(i - 1); }
      if (x < w - 1 && !seen[i + 1] && open(i + 1)) { seen[i + 1] = 1; stack.push(i + 1); }
      if (y > 0 && !seen[i - w] && open(i - w)) { seen[i - w] = 1; stack.push(i - w); }
      if (y < h - 1 && !seen[i + w] && open(i + w)) { seen[i + w] = 1; stack.push(i + w); }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (area < w * h * MIN_AREA || area < bw * bh * MIN_FILL) continue;
    // Photos sit under the artwork, so one extra pixel each side hides rounding gaps.
    const left = Math.max(0, x0 - 1), top = Math.max(0, y0 - 1);
    const right = Math.min(w, x1 + 2), bottom = Math.min(h, y1 + 2);
    found.push({
      x: Math.round(left * scale), y: Math.round(top * scale),
      w: Math.round((right - left) * scale), h: Math.round((bottom - top) * scale),
    });
  }
  return orderSlots(found);
}

/** Reading order: slots whose vertical middles are within half a slot count as one row. */
export function orderSlots(slots: Slot[]): Slot[] {
  const rows: Slot[][] = [];
  for (const s of [...slots].sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2))) {
    const row = rows.at(-1);
    const mid = s.y + s.h / 2;
    if (row && Math.abs(mid - (row[0].y + row[0].h / 2)) < Math.min(s.h, row[0].h) / 2) row.push(s);
    else rows.push([s]);
  }
  return rows.flatMap((r) => r.sort((a, b) => a.x - b.x));
}

/**
 * How a page picture fits the screen. It fills the screen and loses its outer edges, unless that would
 * cut off a fifth of it or any part that guests need. Then the whole picture shows, with soft edges around it.
 * Titles sit close to the top in most designs, so the top loses half as much as the bottom.
 */
export function fitPicture(ratio: number, screen: number, parts: Slot[]) {
  const c = coverCrop(ratio, 1, screen, 1);
  const x = c.x / ratio, top = (c.y * 2) / 3, bottom = (c.y * 4) / 3; // the shares that are cut off
  const slack = 0.001;
  const fills = (1 - 2 * x) * (1 - top - bottom) >= 0.8
    && parts.every((p) => p.x >= x - slack && p.y >= top - slack && p.x + p.w <= 1 - x + slack && p.y + p.h <= 1 - bottom + slack);
  return fills ? { fills, x, top, bottom } : { fills, x: 0, top: 0, bottom: 0 };
}

/**
 * The part of the camera view that the strip keeps, as fractions of the view, or null when it keeps all of it.
 * Both the view and the strip's photo window cut their shape from the middle of the same camera picture.
 */
export function keptPart(camera: number, view: number, slot: number): Slot | null {
  const v = coverCrop(camera, 1, view, 1), k = coverCrop(camera, 1, slot, 1);
  const w = Math.min(1, k.w / v.w), h = Math.min(1, k.h / v.h);
  return w > 0.98 && h > 0.98 ? null : { x: (1 - w) / 2, y: (1 - h) / 2, w, h };
}

/** The part of a source image that fills a box without stretching. */
export function coverCrop(sw: number, sh: number, boxW: number, boxH: number) {
  const scale = Math.max(boxW / sw, boxH / sh);
  const w = boxW / scale, h = boxH / scale;
  return { x: (sw - w) / 2, y: (sh - h) / 2, w, h };
}
