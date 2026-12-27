/** Turns pictures into bytes that a receipt printer understands (ESC/POS). */

export interface PrinterProfile {
  /** Printable dots across the paper: 945 for 80 mm at 300 dpi, 576 for most 203 dpi printers. */
  widthDots: number;
  /**
   * 'raster' is GS v 0, understood by nearly every printer. 'graphics' is GS ( L, for newer Epson models.
   * 'columns' is ESC *, the oldest one, which sends lines of 24 dots high.
   */
  imageCommand: 'raster' | 'graphics' | 'columns';
  /** Most picture bytes in one command, see SLICE_BYTES. Not used for columns. Missing in settings saved before 0.5.3. */
  sliceBytes?: number;
  /** Sends the whole strip as one picture, whatever the command and slices above say. */
  onePiece?: boolean;
  /** Moves the print to centre it on the paper: below 0 to the left, above 0 to the right. */
  shiftMm?: number;
  cut: boolean;
  feedLines: number;
}

export interface Bitmap {
  width: number;
  height: number;
  /** One bit per dot, 1 = black, rows padded to whole bytes. */
  data: Uint8Array;
}

/**
 * Where the picture goes on the print head's dots. Paper often does not lie in the middle of the head.
 * The picture gets narrower by what it moves on both sides, so its margins are equal and nothing is cut off.
 */
export function placement({ widthDots, shiftMm = 0 }: PrinterProfile) {
  const shift = Math.round(shiftMm * (widthDots >= 900 ? 300 / 25.4 : 8)); // 203 dpi is 8 dots per mm
  return { width: widthDots - 2 * Math.abs(shift), left: Math.max(0, 2 * shift) };
}

/** Widens a picture to the whole print head, with blank paper beside it. */
export function place(b: Bitmap, profile: PrinterProfile): Bitmap {
  const { left } = placement(profile);
  if (b.width === profile.widthDots) return b;
  const from = Math.ceil(b.width / 8), to = Math.ceil(profile.widthDots / 8);
  const data = new Uint8Array(to * b.height);
  for (let y = 0; y < b.height; y++)
    for (let x = 0; x < b.width; x++)
      if (b.data[y * from + (x >> 3)] & (0x80 >> (x & 7))) data[y * to + ((x + left) >> 3)] |= 0x80 >> ((x + left) & 7);
  return { width: profile.widthDots, height: b.height, data };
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
 * Smaller slices are safer, but a printer that stops between slices leaves a faint line there.
 * 'whole' sends the picture in one piece. Only printers that print a picture while it arrives can do that.
 */
export const SLICE_BYTES = { small: 2048, normal: 4096, large: 7680, whole: 1e9 };
/** GS v 0 takes no more rows than this. */
const MAX_ROWS = 2303;

export type PrintMethod = Pick<PrinterProfile, 'imageCommand' | 'sliceBytes'> & { letter: string; label: string };

/** Ways of sending a picture. The first six are on the comparison sheet. A has its own switch, see isOnePiece. */
export const PRINT_METHODS: PrintMethod[] = [
  { letter: 'A', label: 'Standard, in one piece', imageCommand: 'raster', sliceBytes: SLICE_BYTES.whole },
  { letter: 'B', label: 'Standard, large slices', imageCommand: 'raster', sliceBytes: SLICE_BYTES.large },
  { letter: 'C', label: 'Standard, normal slices', imageCommand: 'raster', sliceBytes: SLICE_BYTES.normal },
  { letter: 'D', label: 'Newer Epson, large slices', imageCommand: 'graphics', sliceBytes: SLICE_BYTES.large },
  { letter: 'E', label: 'Newer Epson, normal slices', imageCommand: 'graphics', sliceBytes: SLICE_BYTES.normal },
  { letter: 'F', label: 'Line by line', imageCommand: 'columns', sliceBytes: SLICE_BYTES.normal },
  { letter: 'G', label: 'Standard, small slices', imageCommand: 'raster', sliceBytes: SLICE_BYTES.small },
  { letter: 'H', label: 'Newer Epson, small slices', imageCommand: 'graphics', sliceBytes: SLICE_BYTES.small },
];

/** Version 0.6.1 stored this choice as a slice size. */
export const isOnePiece = (p: PrinterProfile) => p.onePiece ?? p.sliceBytes === SLICE_BYTES.whole;

export const methodOf = (p: PrinterProfile) =>
  PRINT_METHODS.slice(1).find((m) => m.imageCommand === p.imageCommand && (m.imageCommand === 'columns' || m.sliceBytes === (p.sliceBytes ?? SLICE_BYTES.normal)))
  ?? PRINT_METHODS[2];

/** 24 rows as ESC * wants them: column by column, three bytes each, top dot first. */
function columns(b: Bitmap, y: number) {
  const rowBytes = Math.ceil(b.width / 8);
  const out = new Uint8Array(b.width * 3);
  for (let r = 0; r < Math.min(24, b.height - y); r++)
    for (let x = 0; x < b.width; x++)
      if (b.data[(y + r) * rowBytes + (x >> 3)] & (0x80 >> (x & 7))) out[x * 3 + (r >> 3)] |= 0x80 >> (r & 7);
  return out;
}

export function joinBytes(parts: Uint8Array[]) {
  const total = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { total.set(p, at); at += p.length; }
  return total;
}

export function encodePrint(b: Bitmap, settings: PrinterProfile, copies = 1): Uint8Array {
  const profile: PrinterProfile = isOnePiece(settings) ? { ...settings, imageCommand: 'raster', sliceBytes: SLICE_BYTES.whole } : settings;
  const rowBytes = Math.ceil(b.width / 8);
  const byColumns = profile.imageCommand === 'columns';
  const bandRows = byColumns ? 24
    : Math.min(MAX_ROWS, Math.max(8, Math.floor((profile.sliceBytes ?? SLICE_BYTES.normal) / rowBytes / 8) * 8));
  const chunks: Uint8Array[] = [];
  const cmd = (...bytes: number[]) => { chunks.push(Uint8Array.from(bytes)); };

  for (let c = 0; c < copies; c++) {
    cmd(0x1b, 0x40); // reset
    cmd(0x1b, 0x61, 1); // centre
    if (byColumns) cmd(0x1b, 0x33, 24); // lines follow each other without a gap
    for (let y = 0; y < b.height; y += bandRows) {
      if (byColumns) {
        cmd(0x1b, 0x2a, 33, b.width & 255, b.width >> 8);
        chunks.push(columns(b, y));
        cmd(0x0a);
        continue;
      }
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
    if (byColumns) cmd(0x1b, 0x32); // normal line spacing
    cmd(0x1b, 0x64, profile.feedLines);
    if (profile.cut) cmd(0x1d, 0x56, 66, 0);
  }

  return joinBytes(chunks);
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
