/** Turns pictures into bytes that a receipt printer understands (ESC/POS). */

export interface PrinterProfile {
  /** Printable dots across the paper: 945 for 80 mm at 300 dpi, 576 for most 203 dpi printers. */
  widthDots: number;
  /** 'raster' is GS v 0, understood by nearly every printer. 'graphics' is GS ( L, for newer Epson models. */
  imageCommand: 'raster' | 'graphics';
  /** Most picture bytes in one command. Missing in settings saved before 0.5.3. */
  sliceBytes?: number;
  cut: boolean;
  feedLines: number;
}

export interface Bitmap {
  width: number;
  height: number;
  /** One bit per dot, 1 = black, rows padded to whole bytes. */
  data: Uint8Array;
}

export interface Tone { darkness: number; contrast: number }

/** Colour pixels to black dots (Floyd-Steinberg). Solid black and white stay solid. */
export function dither(rgba: Uint8ClampedArray, width: number, height: number, tone: Tone): Bitmap {
  // Printed dots spread into their neighbours, so mid-tones are lifted before dithering.
  const gamma = 0.72 * 2 ** (tone.darkness / 50);
  const gain = 1 + tone.contrast / 50;
  const lut = new Float32Array(256);
  for (let v = 0; v < 256; v++) {
    const contrasted = Math.min(1, Math.max(0, (v / 255 - 0.5) * gain + 0.5));
    // Near-black and near-white snap to solid, or JPEG noise would print as specks.
    lut[v] = v <= 6 ? 0 : v >= 249 ? 255 : contrasted ** gamma * 255;
  }

  const rowBytes = Math.ceil(width / 8);
  const data = new Uint8Array(rowBytes * height);
  let cur = new Float32Array(width + 2);
  let next = new Float32Array(width + 2);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4;
      const a = rgba[p + 3] / 255;
      const grey = (0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]) * a + 255 * (1 - a);
      const level = lut[Math.round(grey)];
      const want = level + cur[x + 1];
      // Error never spills into solid areas, which keeps text and QR codes clean.
      const black = level === 0 || (level !== 255 && want < 128);
      if (black) data[y * rowBytes + (x >> 3)] |= 0x80 >> (x & 7);
      if (level === 0 || level === 255) continue;
      const err = want - (black ? 0 : 255);
      cur[x + 2] += (err * 7) / 16;
      next[x] += (err * 3) / 16;
      next[x + 1] += (err * 5) / 16;
      next[x + 2] += err / 16;
    }
    [cur, next] = [next, cur];
    next.fill(0);
  }
  return { width, height, data };
}

export function bitmapToRgba(b: Bitmap): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(b.width * b.height * 4);
  const rowBytes = Math.ceil(b.width / 8);
  for (let y = 0; y < b.height; y++)
    for (let x = 0; x < b.width; x++) {
      const v = b.data[y * rowBytes + (x >> 3)] & (0x80 >> (x & 7)) ? 0 : 255;
      const p = (y * b.width + x) * 4;
      out[p] = out[p + 1] = out[p + 2] = v;
      out[p + 3] = 255;
    }
  return out;
}

/**
 * The most picture bytes in one command. Cheap printers keep about 8 KB of each picture command and
 * silently drop the rest, which shows as slices missing at regular distances down the strip.
 * Smaller slices are safer, but some printers leave a faint line where one slice meets the next.
 */
export const SLICE_BYTES = { small: 2048, normal: 4096, large: 7680 };

export function encodePrint(b: Bitmap, profile: PrinterProfile, copies = 1): Uint8Array {
  const rowBytes = Math.ceil(b.width / 8);
  const bandRows = Math.max(8, Math.floor((profile.sliceBytes ?? SLICE_BYTES.normal) / rowBytes / 8) * 8);
  const chunks: Uint8Array[] = [];
  const cmd = (...bytes: number[]) => { chunks.push(Uint8Array.from(bytes)); };

  for (let c = 0; c < copies; c++) {
    cmd(0x1b, 0x40); // reset
    cmd(0x1b, 0x61, 1); // centre
    for (let y = 0; y < b.height; y += bandRows) {
      const rows = Math.min(bandRows, b.height - y);
      const band = b.data.subarray(y * rowBytes, (y + rows) * rowBytes);
      if (profile.imageCommand === 'raster') {
        cmd(0x1d, 0x76, 0x30, 0, rowBytes & 255, rowBytes >> 8, rows & 255, rows >> 8);
        chunks.push(band);
      } else {
        const size = band.length + 10, dots = rowBytes * 8;
        cmd(0x1d, 0x28, 0x4c, size & 255, size >> 8, 48, 112, 48, 1, 1, 49,
          dots & 255, dots >> 8, rows & 255, rows >> 8);
        chunks.push(band);
        cmd(0x1d, 0x28, 0x4c, 2, 0, 48, 50); // print what was stored
      }
    }
    cmd(0x1b, 0x64, profile.feedLines);
    if (profile.cut) cmd(0x1d, 0x56, 66, 0);
  }

  const total = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) { total.set(c, at); at += c.length; }
  return total;
}

/** DLE EOT 2 (offline cause) and DLE EOT 4 (paper): asks the printer how it is. */
export const STATUS_QUERY = Uint8Array.of(0x10, 0x04, 2, 0x10, 0x04, 4);

/** Problem reported by the printer, or null. Many cheap printers never answer; that is not a fault. */
export function readStatus(reply: Uint8Array): string | null {
  // Every genuine status byte has bits 1 and 4 set and bits 0 and 7 clear.
  const bytes = [...reply].filter((b) => (b & 0x93) === 0x12);
  if (bytes.length < 2) return null;
  const [offline, paper] = bytes;
  if (paper & 0x60) return 'The printer is out of paper.';
  // The cover bit (0x04) is ignored: a printer without a cover sets it even though the strip came out.
  if (offline & 0x40) return 'The printer reports an error. Check for a paper jam, then switch it off and on.';
  return null;
}
