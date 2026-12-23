import { BRUSH, MINCHO } from '../game/atlas';
import { STATIONS } from '../game/stations';

const PAPER = '#f4ebda';
const INK = '#23243a';
const SHU = '#c23a28';

function column(c: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, font: string, gap = 1.12) {
  c.font = `700 ${size}px ${font}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  [...text].forEach((ch, i) => c.fillText(ch, x, y + size * gap * (i + 0.5)));
}

/** Lays a captured frame out as a woodblock print: paper margin, title slips and seal. */
export function composePrint(shot: HTMLCanvasElement, k: number): HTMLCanvasElement {
  const s = STATIONS[k];
  const w = shot.width;
  const h = shot.height;
  const u = Math.min(w, h) / 100;
  const m = Math.round(u * 6.5);
  const foot = Math.round(u * 10);
  const o = document.createElement('canvas');
  o.width = w + m * 2;
  o.height = h + m + foot;
  const c = o.getContext('2d')!;
  c.fillStyle = PAPER;
  c.fillRect(0, 0, o.width, o.height);

  // fibres in the paper
  c.lineWidth = Math.max(1, u * 0.12);
  for (let i = 0; i < 420; i++) {
    const x = Math.random() * o.width;
    const y = Math.random() * o.height;
    const a = Math.random() * Math.PI * 2;
    const l = u * (1 + Math.random() * 4);
    c.strokeStyle = i % 2 ? 'rgba(255,252,240,.5)' : 'rgba(150,120,80,.12)';
    c.beginPath();
    c.moveTo(x, y);
    c.quadraticCurveTo(x + Math.cos(a) * l, y + Math.sin(a) * l, x + Math.cos(a + 0.7) * l * 1.8, y + Math.sin(a + 0.7) * l * 1.8);
    c.stroke();
  }

  const r = u * 1.2;
  c.save();
  c.beginPath();
  c.roundRect(m, m, w, h, r);
  c.clip();
  c.drawImage(shot, m, m);
  c.restore();
  c.strokeStyle = INK;
  c.lineWidth = Math.max(1.5, u * 0.26);
  c.beginPath();
  c.roundRect(m, m, w, h, r);
  c.stroke();

  // title slips, top right, read from right to left
  const big = u * 6.2;
  const chars = [...s.kanji].length;
  const sw = u * 8.6;
  const sh = big * 1.12 * chars + u * 3.4;
  const sx = m + w - sw - u * 4;
  const sy = m + u * 4;
  const slip = (x: number, y: number, ww: number, hh: number, fill: string) => {
    c.fillStyle = fill;
    c.fillRect(x, y, ww, hh);
    c.lineWidth = Math.max(1, u * 0.2);
    c.strokeStyle = INK;
    c.strokeRect(x, y, ww, hh);
  };
  slip(sx, sy, sw, sh, SHU);
  c.fillStyle = PAPER;
  column(c, s.kanji, sx + sw / 2, sy + u * 1.7, big, BRUSH);
  const small = u * 2.7;
  const nw = u * 4.4;
  const nh = small * 1.14 * [...s.print].length + u * 2.2;
  slip(sx - nw, sy, nw, nh, PAPER);
  c.fillStyle = INK;
  column(c, s.print, sx - nw / 2, sy + u * 1.1, small, MINCHO, 1.14);

  // signature seal
  const q = u * 6.4;
  const qx = m + u * 4;
  const qy = m + h - q - u * 4;
  c.fillStyle = SHU;
  c.beginPath();
  c.roundRect(qx, qy, q, q, u * 0.7);
  c.fill();
  c.fillStyle = PAPER;
  column(c, '道草', qx + q / 2, qy + u * 0.35, u * 2.85, BRUSH, 1.0);

  c.fillStyle = INK;
  c.textBaseline = 'middle';
  c.textAlign = 'left';
  c.font = `500 ${u * 2.6}px ${MINCHO}`;
  const by = m + h + foot * 0.5;
  c.fillText(`${s.name}: ${s.printEn.charAt(0).toLowerCase()}${s.printEn.slice(1)}`, m, by);
  c.textAlign = 'right';
  c.fillText('Michikusa', m + w, by);
  return o;
}
