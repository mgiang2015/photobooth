import { describe, expect, it } from 'vitest';
import { fileName, lastEvent, zipName } from '../src/shared/album';
import { bitmapToRgba, dither, encodePrint, isOnePiece, methodOf, place, placement, PRINT_METHODS, readStatus, SLICE_BYTES, type PrinterProfile } from '../src/shared/escpos';
import { coverCrop, detectSlots, fitPicture, keptPart, orderSlots } from '../src/shared/slots';

const art = (w: number, h: number, holes: [number, number, number, number][]) => {
  const px = new Uint8ClampedArray(w * h * 4).fill(255);
  for (const [x, y, hw, hh] of holes)
    for (let j = y; j < y + hh; j++) for (let i = x; i < x + hw; i++) px[(j * w + i) * 4 + 3] = 0;
  return px;
};

describe('detectSlots', () => {
  it.each([1, 2, 3])('finds %i windows in order', (n) => {
    const holes = Array.from({ length: n }, (_, i) => [10, 10 + i * 60, 80, 50] as [number, number, number, number]);
    const slots = detectSlots(art(100, 200, holes), 100, 200);
    expect(slots).toHaveLength(n);
    expect(slots.map((s) => s.y)).toEqual(holes.map((h) => h[1] - 1));
  });
  it('ignores specks and a transparent outer margin', () => {
    const px = art(100, 200, [[0, 0, 100, 3], [0, 197, 100, 3], [0, 0, 3, 200], [97, 0, 3, 200], [50, 100, 2, 2], [20, 20, 60, 60]]);
    expect(detectSlots(px, 100, 200)).toEqual([{ x: 19, y: 19, w: 62, h: 62 }]);
  });
  it('accepts a window that bleeds off the edge', () => {
    expect(detectSlots(art(100, 200, [[0, 0, 100, 90]]), 100, 200)).toHaveLength(1);
  });
  it('scales back to artwork pixels', () => {
    expect(detectSlots(art(100, 100, [[20, 20, 40, 40]]), 100, 100, 4)[0]).toEqual({ x: 76, y: 76, w: 168, h: 168 });
  });
  it('orders side-by-side windows left to right', () => {
    const s = orderSlots([{ x: 60, y: 12, w: 40, h: 40 }, { x: 0, y: 80, w: 40, h: 40 }, { x: 0, y: 14, w: 40, h: 40 }]);
    expect(s.map((v) => [v.x, v.y])).toEqual([[0, 14], [60, 12], [0, 80]]);
  });
});

it('coverCrop keeps the box shape and stays inside the source', () => {
  const c = coverCrop(1920, 1080, 500, 500);
  expect(c).toEqual({ x: 420, y: 0, w: 1080, h: 1080 });
});

describe('dither', () => {
  const flat = (v: number, n = 64) => {
    const px = new Uint8ClampedArray(n * n * 4).fill(v);
    for (let i = 3; i < px.length; i += 4) px[i] = 255;
    return px;
  };
  const ink = (v: number, darkness = 0) => {
    const b = dither(flat(v), 64, 64, { darkness, contrast: 0 });
    return b.data.reduce((n, x) => n + x.toString(2).replaceAll('0', '').length, 0) / 4096;
  };
  it('keeps solids solid and mid-tones in between', () => {
    expect(ink(0)).toBe(1);
    expect(ink(255)).toBe(0);
    expect(ink(128)).toBeGreaterThan(0.2);
    expect(ink(128)).toBeLessThan(0.6);
  });
  it('prints more ink when darkness goes up', () => {
    expect(ink(128, 40)).toBeGreaterThan(ink(128) + 0.1);
    expect(ink(128, -40)).toBeLessThan(ink(128) - 0.1);
  });
  it('treats transparent as paper white', () => {
    expect(dither(new Uint8ClampedArray(64 * 4), 8, 8, { darkness: 0, contrast: 0 }).data.every((b) => b === 0)).toBe(true);
  });
  it('round-trips through RGBA', () => {
    const b = { width: 10, height: 1, data: Uint8Array.of(0b10000001, 0b01000000) };
    const px = bitmapToRgba(b);
    expect(Array.from({ length: 10 }, (_, i) => px[i * 4])).toEqual([0, 255, 255, 255, 255, 255, 255, 0, 255, 0]);
  });
});

/** What a low-cost printer keeps of one picture command. It drops the rest without a word. */
const PRINTER_KEEPS = 8192;

/** Minimal printer: reads the byte stream back into rows, or throws on anything unexpected. */
function parse(bytes: Uint8Array, keeps = PRINTER_KEEPS) {
  const rows: Uint8Array[] = [];
  let cuts = 0, i = 0, stored: Uint8Array[] = [];
  const take = (n: number) => bytes.subarray(i, (i += n));
  while (i < bytes.length) {
    const [a, b] = take(2);
    if (a === 0x1b && b === 0x40) continue;
    if (a === 0x1b && (b === 0x61 || b === 0x64)) { take(1); continue; }
    if (a === 0x1b && b === 0x33) { expect(take(1)[0]).toBe(24); continue; }
    if (a === 0x1b && b === 0x32) continue;
    if (a === 0x1b && b === 0x2a) {
      const [, nl, nh] = take(3);
      const w = nl + nh * 256, cols = take(w * 3);
      expect(take(1)[0]).toBe(0x0a);
      for (let r = 0; r < 24; r++) {
        const row = new Uint8Array(Math.ceil(w / 8));
        for (let x = 0; x < w; x++) if (cols[x * 3 + (r >> 3)] & (0x80 >> (r & 7))) row[x >> 3] |= 0x80 >> (x & 7);
        rows.push(row);
      }
      continue;
    }
    if (a === 0x1d && b === 0x56) { take(2); cuts++; continue; }
    if (a === 0x1d && b === 0x76) {
      const [, , xl, xh, yl, yh] = take(6);
      const w = xl + xh * 256;
      for (let r = 0; r < yl + yh * 256; r++) {
        const row = take(w);
        if ((r + 1) * w <= keeps) rows.push(row);
      }
      continue;
    }
    if (a === 0x1d && b === 0x28) {
      const [, pl, ph] = take(3);
      const body = take(pl + ph * 256);
      if (body[1] === 50) { rows.push(...stored); stored = []; continue; }
      const w = (body[6] + body[7] * 256) / 8, h = body[8] + body[9] * 256;
      expect(body.length).toBe(10 + w * h);
      for (let r = 0; r < h && (r + 1) * w <= PRINTER_KEEPS; r++) stored.push(body.subarray(10 + r * w, 10 + (r + 1) * w));
      continue;
    }
    throw new Error(`unknown command at ${i - 2}: ${a} ${b}`);
  }
  return { rows, cuts };
}

describe('fitPicture', () => {
  const button = { x: 0.1, y: 0.85, w: 0.3, h: 0.05 };
  it('fills a screen of a slightly different shape', () => {
    const f = fitPicture(800 / 1280, 1500 / 2100, [button]);
    expect(f.fills).toBe(true);
    expect(f.x).toBeCloseTo(0);
    expect(f.top + f.bottom).toBeCloseTo(0.125);
    expect(f.bottom).toBeCloseTo(f.top * 2);
    expect(fitPicture(0.625, 0.625, [{ x: 0, y: 0, w: 1, h: 1 }]).fills).toBe(true);
  });
  it('shows the whole picture rather than lose a button or too much', () => {
    expect(fitPicture(800 / 1280, 1500 / 2100, [{ ...button, y: 0.93 }]).fills).toBe(false);
    expect(fitPicture(800 / 1280, 1280 / 800, [])).toEqual({ fills: false, x: 0, top: 0, bottom: 0 });
  });
});

describe('keptPart', () => {
  it('marks what a wide photo window keeps of a square view', () => {
    const k = keptPart(9 / 16, 1, 2)!;
    expect([k.x, k.y, k.w, k.h]).toEqual([0, 0.25, 1, 0.5]);
  });
  it('needs no marks when the strip keeps the whole view', () => {
    expect(keptPart(9 / 16, 1, 0.8)).toBeNull();
    expect(keptPart(16 / 9, 1, 1)).toBeNull();
  });
});

describe('encodePrint', () => {
  it.each([
    ['raster', 945], ['graphics', 945], ['raster', 640], ['graphics', 640], ['raster', 384], ['graphics', 384],
  ] as const)('%s at %i dots: a printer with a small buffer loses no rows', (imageCommand, width) => {
    const rowBytes = Math.ceil(width / 8);
    const bmp = { width, height: 1003, data: Uint8Array.from({ length: rowBytes * 1003 }, (_, i) => (i * 31 + (i >> 8)) & 255) };
    for (const sliceBytes of [undefined, SLICE_BYTES.small, SLICE_BYTES.normal, SLICE_BYTES.large]) {
      const p: PrinterProfile = { widthDots: width, imageCommand, sliceBytes, cut: true, feedLines: 4 };
      const { rows, cuts } = parse(encodePrint(bmp, p, 2));
      expect(cuts).toBe(2);
      expect(rows).toHaveLength(2006);
      expect(Buffer.concat(rows.slice(1003)).equals(Buffer.from(bmp.data))).toBe(true);
    }
  });
});

describe('ways without slices', () => {
  const bmp = (height: number) => ({ width: 640, height, data: Uint8Array.from({ length: 80 * height }, (_, i) => (i * 31 + (i >> 8)) & 255) });
  it('one piece is a single command for a whole strip', () => {
    const strip = bmp(1920);
    const bytes = encodePrint(strip, { widthDots: 640, imageCommand: 'raster', sliceBytes: SLICE_BYTES.whole, cut: true, feedLines: 4 });
    expect(bytes.length).toBe(2 + 3 + 8 + 80 * 1920 + 3 + 4);
    expect(Buffer.concat(parse(bytes, Infinity).rows).equals(Buffer.from(strip.data))).toBe(true);
  });
  it('line by line prints the same picture', () => {
    const strip = bmp(1000);
    const { rows } = parse(encodePrint(strip, { widthDots: 640, imageCommand: 'columns', cut: true, feedLines: 4 }));
    expect(Buffer.concat(rows.slice(0, 1000)).equals(Buffer.from(strip.data))).toBe(true);
    expect(rows.slice(1000).every((r) => r.every((v) => v === 0))).toBe(true);
  });
  it('finds the method of saved settings, also older ones', () => {
    const p = { widthDots: 640, cut: true, feedLines: 4 };
    for (const m of PRINT_METHODS.slice(1)) expect(methodOf({ ...p, ...m }).letter).toBe(m.letter);
    expect(methodOf({ ...p, imageCommand: 'graphics' }).letter).toBe('E');
    expect(isOnePiece({ ...p, ...PRINT_METHODS[0] })).toBe(true); // chosen in 0.6.1
  });
  it('one piece is off unless switched on, and leaves the method alone', () => {
    const p: PrinterProfile = { widthDots: 640, imageCommand: 'graphics', cut: true, feedLines: 4 };
    const whole = encodePrint(bmp(1920), { ...p, onePiece: true });
    expect([...whole.subarray(5, 9)]).toEqual([0x1d, 0x76, 0x30, 0]);
    expect(whole[11] + whole[12] * 256).toBe(1920);
    expect(encodePrint(bmp(1920), { ...p, onePiece: false })).toEqual(encodePrint(bmp(1920), p));
    expect(parse(encodePrint(bmp(1920), p)).rows).toHaveLength(1920);
  });
});

describe('centring', () => {
  const p: PrinterProfile = { widthDots: 640, imageCommand: 'raster', cut: true, feedLines: 4 };
  it.each([[-1.5, 0, 616], [1.5, 24, 640], [0, 0, 640]])('moves the print %f mm and keeps all of it', (shiftMm, from, to) => {
    const profile = { ...p, shiftMm };
    const { width } = placement(profile);
    const rowBytes = Math.ceil(width / 8);
    const full = { width, height: 2, data: new Uint8Array(rowBytes * 2) };
    for (let y = 0; y < 2; y++) for (let x = 0; x < width; x++) full.data[y * rowBytes + (x >> 3)] |= 0x80 >> (x & 7);
    const b = place(full, profile);
    const black = Array.from({ length: 640 }, (_, x) => x).filter((x) => b.data[80 + (x >> 3)] & (0x80 >> (x & 7)));
    expect([b.width, black[0], black.at(-1)! + 1, black.length]).toEqual([640, from, to, to - from]);
    expect((from + to) / 2 - 320).toBe(shiftMm * 8); // its middle moved by exactly that much
  });
});

describe('readStatus', () => {
  it('understands replies, and silence', () => {
    expect(readStatus(new Uint8Array())).toBeNull();
    expect(readStatus(Uint8Array.of(0x12, 0x12))).toBeNull();
    expect(readStatus(Uint8Array.of(0x12, 0x72))).toMatch(/paper/);
    expect(readStatus(Uint8Array.of(0x52, 0x12))).toMatch(/error/);
    // Some printers have no cover, but report it as open after a good print.
    expect(readStatus(Uint8Array.of(0x16, 0x12))).toBeNull();
    expect(readStatus(Uint8Array.of(0x16, 0x72))).toMatch(/paper/);
  });
});

describe('sharing an event', () => {
  const at = (h: number, m = 0) => new Date(2026, 11, 27, h, m).toISOString();
  const later = new Date(2026, 11, 30).getTime();
  it('finds the latest event, not an earlier one', () => {
    expect(lastEvent([at(8, 5), at(19, 42), at(21, 10), at(16, 20)], later))
      .toEqual({ from: new Date(2026, 11, 27, 16), to: new Date(2026, 11, 27, 22) });
  });
  it('includes a last photo taken exactly on the hour', () => {
    expect(lastEvent([at(20)], later)).toEqual({ from: new Date(2026, 11, 27, 20), to: new Date(2026, 11, 27, 21) });
  });
  it('keeps an event across midnight together', () => {
    expect(lastEvent([at(22), at(25), at(28)], later)?.from).toEqual(new Date(2026, 11, 27, 22));
  });
  it('leaves room while the event may still run', () => {
    expect(lastEvent([at(18, 30)], new Date(at(19)).getTime())?.to).toEqual(new Date(2026, 11, 28, 1));
  });
  it('has nothing to suggest without photos', () => expect(lastEvent([])).toBeNull());
  it('makes names every computer accepts', () => {
    expect(fileName(4, at(9, 7), 'strip')).toBe('0005_2026-12-27_09-07_strip.jpg');
    expect(zipName('Zoë & Ben: 27/12')).toBe('Zoë  Ben 2712.zip');
    expect(zipName('***', 2)).toBe('photobooth part 2.zip');
  });
});
