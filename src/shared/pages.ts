import printingClip from '../assets/printing.webp';
import type { PageKey, Settings, Slot } from './types';

/** A part of a page that must sit on top of the admin's picture: a button, or something drawn live. */
export interface Zone { key: string; label: string; box: Slot }

export interface PageInfo { key: PageKey; title: string; text: string; zones: Zone[]; motion?: boolean }

/** Boxes are fractions of the picture. The defaults suit an upright 800 × 1280 design. */
const at = (x: number, y: number, w: number, h: number): Slot => ({ x: x / 800, y: y / 1280, w: w / 800, h: h / 1280 });

export const PAGES: PageInfo[] = [
  { key: 'home', title: 'Home page', text: 'The first screen. Guests can tap anywhere to start.', zones: [] },
  {
    key: 'templates', title: 'Template selection page', text: 'Where guests choose a strip.',
    zones: [
      { key: 'strips', label: 'Templates', box: at(40, 385, 720, 627) },
      { key: 'back', label: 'Back', box: at(102, 1085, 208, 64) },
      { key: 'confirm', label: 'Confirm', box: at(488, 1085, 208, 64) },
    ],
  },
  {
    key: 'capture', title: 'Camera page', text: 'Countdown and photo. Guests confirm or retake each photo.',
    zones: [
      { key: 'camera', label: 'Camera', box: at(67, 303, 666, 677) },
      { key: 'retake', label: 'Retake', box: at(62, 1038, 246, 61) },
      { key: 'confirm', label: 'Confirm', box: at(490, 1038, 246, 61) },
    ],
  },
  {
    key: 'review', title: 'Print page', text: 'Shows the finished strip before it prints. Guests choose how many copies they want.',
    zones: [
      { key: 'strip', label: 'Finished strip', box: at(80, 300, 640, 700) },
      { key: 'print', label: 'Print', box: at(303, 1034, 194, 61) },
      { key: 'copies', label: 'Copies', box: at(575, 480, 130, 340) },
    ],
  },
  { key: 'printing', title: 'Printing page', text: 'Plays while the strip prints, just before the QR code. Takes a video, a GIF or a still picture.', zones: [], motion: true },
  {
    key: 'finish', title: 'Thank-you page', text: 'Shows the QR code. Guests can tap anywhere else to finish.',
    zones: [{ key: 'qr', label: 'QR code', box: at(270, 700, 229, 217) }],
  },
];

/**
 * Pages whose built-in design moves. These are animated pictures, not videos: an iPhone may refuse to
 * open or start a video, for example in Low Power Mode, but always shows a picture.
 */
export const BUILT_IN_CLIPS: Partial<Record<PageKey, { url: string; seconds: number }>> = { printing: { url: printingClip, seconds: 10 } };

export async function builtInClip(page: PageKey): Promise<Blob | null> {
  const clip = BUILT_IN_CLIPS[page];
  if (!clip) return null;
  const r = await fetch(clip.url);
  if (!r.ok) throw new Error(`The built-in clip did not load (${r.status}).`);
  return new Blob([await r.arrayBuffer()], { type: 'image/webp' }); // some web views leave the type out
}

export const pageInfo = (page: PageKey) => PAGES.find((p) => p.key === page)!;

/** True when the admin's picture brings its own text and buttons, so the app must not draw them again. */
export const hasOwnText = (s: Settings, page: PageKey) => Boolean(s.backgrounds[page]) && s.layouts[page]?.ownText !== false;

export const zoneBox = (s: Settings, page: PageKey, key: string): Slot =>
  s.layouts[page]?.zones[key] ?? pageInfo(page).zones.find((z) => z.key === key)!.box;

export const boxStyle = (b: Slot) => ({ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` });
