import type { Backend } from './backend';
import { canvas, toBlob } from './imaging';
import { detectSlots, STRIP_HEIGHT as H, STRIP_WIDTH as W } from './slots';

const INK = '#141414';
type Ctx = CanvasRenderingContext2D;

const hole = (c: Ctx, x: number, y: number, w: number, h: number, r = 0) => {
  c.globalCompositeOperation = 'destination-out';
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.fill();
  c.globalCompositeOperation = 'source-over';
};
/** Centred text, as large as fits in `width`. */
const text = (c: Ctx, s: string, y: number, width: number, font = 'Bricolage Grotesque Variable', weight = 800) => {
  c.textAlign = 'center';
  c.font = `${weight} 100px "${font}", sans-serif`;
  c.font = `${weight} ${Math.floor((width / c.measureText(s).width) * 100)}px "${font}", sans-serif`;
  c.fillText(s, W / 2, y);
};

const DESIGNS: { name: string; draw: (c: Ctx) => void }[] = [
  {
    name: 'Big smile',
    draw(c) {
      c.fillStyle = '#ffbf1f';
      c.fillRect(0, 0, W, H);
      c.fillStyle = INK;
      for (let y = 0; y < H; y += 48) for (let x = (y / 48) % 2 ? 24 : 0; x < W; x += 48) {
        c.beginPath();
        c.arc(x, y, 7, 0, Math.PI * 2);
        c.fill();
      }
      c.fillRect(48, 48, W - 96, H - 96);
      hole(c, 72, 800, W - 144, 1180);
      c.fillStyle = '#fff';
      text(c, 'BIG', 640, 740);
      text(c, 'SMILE', 2400, 780);
    },
  },
  {
    name: 'Double take',
    draw(c) {
      c.fillStyle = '#fff';
      c.fillRect(0, 0, W, H);
      c.fillStyle = INK;
      text(c, 'Double', 330, 800);
      hole(c, 50, 430, W - 100, 920, 60);
      hole(c, 50, 1410, W - 100, 920, 60);
      c.fillStyle = INK;
      text(c, 'take', 2640, 620);
      c.fillRect(50, 2750, W - 100, 12);
    },
  },
  {
    name: 'The receipt',
    draw(c) {
      c.fillStyle = '#fff';
      c.fillRect(0, 0, W, H);
      c.fillStyle = INK;
      text(c, 'GOOD TIMES', 190, 845);
      text(c, '3 poses, no refunds', 280, 700, 'DM Mono', 500);
      c.setLineDash([24, 16]);
      c.lineWidth = 6;
      c.strokeStyle = INK;
      for (const y of [330, 2590]) { c.beginPath(); c.moveTo(50, y); c.lineTo(W - 50, y); c.stroke(); }
      for (let i = 0; i < 3; i++) hole(c, 50, 370 + i * 740, W - 100, 700, 8);
      c.fillStyle = INK;
      text(c, 'TOTAL: PRICELESS', 2710, 800, 'DM Mono', 500);
    },
  },
];

/** Uploads the three starter templates, with 1, 2 and 3 photos. */
export async function addSamples(backend: Backend, firstSort: number) {
  await Promise.all(['800 20px "Bricolage Grotesque Variable"', '500 20px "DM Mono"'].map((f) => document.fonts.load(f)));
  for (const [i, d] of DESIGNS.entries()) {
    const { el, ctx } = canvas(W, H);
    d.draw(ctx);
    const slots = detectSlots(ctx.getImageData(0, 0, W, H).data, W, H);
    const artworkPath = await backend.putAsset('templates', await toBlob(el, 'image/png'));
    await backend.saveTemplate({
      id: crypto.randomUUID(), name: d.name, width: W, height: H, slots, artworkPath,
      enabled: true, sort: firstSort + i, updatedAt: '',
    });
  }
}
