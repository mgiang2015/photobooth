import type { Backend } from './backend';
import { canvas, toBlob } from './imaging';
import { ARTWORK_WIDTH as W, detectSlots } from './slots';

const INK = '#141414';
type Ctx = CanvasRenderingContext2D;

const hole = (c: Ctx, x: number, y: number, w: number, h: number, r = 0) => {
  c.globalCompositeOperation = 'destination-out';
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.fill();
  c.globalCompositeOperation = 'source-over';
};
const text = (c: Ctx, s: string, y: number, size: number, font = 'Bricolage Grotesque Variable', weight = 800) => {
  c.font = `${weight} ${size}px "${font}", sans-serif`;
  c.textAlign = 'center';
  c.fillText(s, W / 2, y);
};

const DESIGNS: { name: string; height: number; draw: (c: Ctx, h: number) => void }[] = [
  {
    name: 'Big smile',
    height: 1560,
    draw(c, h) {
      c.fillStyle = '#ffbf1f';
      c.fillRect(0, 0, W, h);
      c.fillStyle = INK;
      for (let y = 0; y < h; y += 48) for (let x = (y / 48) % 2 ? 24 : 0; x < W; x += 48) {
        c.beginPath();
        c.arc(x, y, 7, 0, Math.PI * 2);
        c.fill();
      }
      c.fillRect(48, 48, W - 96, h - 96);
      hole(c, 72, 72, W - 144, 1180, 0);
      c.fillStyle = '#fff';
      text(c, 'BIG SMILE', 1430, 170);
    },
  },
  {
    name: 'Double take',
    height: 2040,
    draw(c, h) {
      c.fillStyle = '#fff';
      c.fillRect(0, 0, W, h);
      c.fillStyle = INK;
      text(c, 'Double', 190, 190);
      hole(c, 60, 250, W - 120, 700, 60);
      hole(c, 60, 1010, W - 120, 700, 60);
      c.fillStyle = INK;
      text(c, 'take', 1890, 190);
      c.fillRect(60, 1960, W - 120, 12);
    },
  },
  {
    name: 'The receipt',
    height: 2760,
    draw(c, h) {
      c.fillStyle = '#fff';
      c.fillRect(0, 0, W, h);
      c.fillStyle = INK;
      text(c, 'GOOD TIMES', 170, 150);
      text(c, '3 poses, no refunds', 250, 52, 'DM Mono', 500);
      c.setLineDash([24, 16]);
      c.lineWidth = 6;
      c.strokeStyle = INK;
      for (const y of [300, 2510]) { c.beginPath(); c.moveTo(48, y); c.lineTo(W - 48, y); c.stroke(); }
      for (let i = 0; i < 3; i++) hole(c, 48, 340 + i * 720, W - 96, 680, 8);
      c.fillStyle = INK;
      text(c, 'TOTAL: PRICELESS', 2620, 72, 'DM Mono', 500);
    },
  },
];

/** Uploads the three starter templates, with 1, 2 and 3 photos. */
export async function addSamples(backend: Backend, firstSort: number) {
  await Promise.all(['800 20px "Bricolage Grotesque Variable"', '500 20px "DM Mono"'].map((f) => document.fonts.load(f)));
  for (const [i, d] of DESIGNS.entries()) {
    const { el, ctx } = canvas(W, d.height);
    d.draw(ctx, d.height);
    const slots = detectSlots(ctx.getImageData(0, 0, W, d.height).data, W, d.height);
    const artworkPath = await backend.putAsset('templates', await toBlob(el, 'image/png'));
    await backend.saveTemplate({
      id: crypto.randomUUID(), name: d.name, width: W, height: d.height, slots, artworkPath,
      enabled: true, sort: firstSort + i, updatedAt: '',
    });
  }
}
