import * as THREE from 'three';
import { STATIONS } from './stations';

export type Rect = [number, number, number, number];
type Draw = (c: CanvasRenderingContext2D, w: number, h: number) => void;

const SIZE = 1024;
export const MINCHO = '"Shippori Mincho B1", "Hiragino Mincho ProN", "Yu Mincho", serif';
export const BRUSH = '"Yuji Boku", "Shippori Mincho B1", "Hiragino Mincho ProN", serif';

const INK = '#23243a';
const RED = '#c23a28';

function vertical(c: CanvasRenderingContext2D, text: string, x: number, top: number, bottom: number, size: number, font: string) {
  const chars = [...text];
  const step = Math.min(size * 1.12, (bottom - top) / chars.length);
  const s = Math.min(size, step * 0.98);
  c.font = `700 ${s}px ${font}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const start = (top + bottom) / 2 - (step * (chars.length - 1)) / 2;
  chars.forEach((ch, i) => c.fillText(ch, x, start + i * step));
}

function wood(c: CanvasRenderingContext2D, w: number, h: number, base = '#e2cfa6') {
  c.fillStyle = base;
  c.fillRect(0, 0, w, h);
  c.strokeStyle = 'rgba(120,84,50,.22)';
  c.lineWidth = 1.5;
  for (let i = 0; i < w; i += 7) {
    c.beginPath();
    c.moveTo(i + Math.sin(i) * 2, 0);
    c.bezierCurveTo(i + 5, h * 0.3, i - 5, h * 0.6, i + Math.cos(i) * 3, h);
    c.stroke();
  }
}

const banner = (text: string, bg: string, fg: string): Draw => (c, w, h) => {
  c.fillStyle = bg;
  c.fillRect(0, 0, w, h);
  c.fillStyle = fg;
  c.fillRect(0, 0, w, h * 0.05);
  c.fillRect(0, h * 0.95, w, h * 0.05);
  vertical(c, text, w / 2, h * 0.09, h * 0.91, w * 0.74, BRUSH);
};

const stall = (text: string, bg: string, fg: string): Draw => (c, w, h) => {
  c.fillStyle = bg;
  c.fillRect(0, 0, w, h);
  c.fillStyle = fg;
  c.font = `700 ${h * 0.72}px ${BRUSH}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(text, w / 2, h * 0.53, w * 0.94);
};

const noren = (text: string, bg: string): Draw => (c, w, h) => {
  const n = [...text].length > 1 ? [...text].length : 3;
  c.fillStyle = bg;
  c.fillRect(0, 0, w, h);
  c.clearRect(0, 0, 0, 0);
  for (let i = 1; i < n; i++) c.clearRect((w / n) * i - 2, h * 0.28, 4, h);
  c.fillStyle = '#f3ead6';
  c.font = `700 ${Math.min(h * 0.6, (w / n) * 0.8)}px ${BRUSH}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const chars = [...text];
  if (chars.length === 1) c.fillText(text, w / 2, h * 0.6);
  else chars.forEach((ch, i) => c.fillText(ch, (w / n) * (i + 0.5), h * 0.6));
};

const paperLantern = (text: string, fg: string): Draw => (c, w, h) => {
  c.fillStyle = fg;
  vertical(c, text, w / 2, h * 0.04, h * 0.96, w * 0.8, BRUSH);
};

const entries: [string, number, number, Draw][] = [];

for (const s of STATIONS) {
  entries.push([
    `post:${s.id}`, 64, 256,
    (c, w, h) => {
      wood(c, w, h);
      c.fillStyle = INK;
      vertical(c, `${s.kanji}${s.id === 'nihonbashi' || s.id === 'kyoto' ? '' : '宿'}`, w / 2, h * 0.06, h * 0.94, w * 0.8, BRUSH);
    },
  ]);
}
for (const s of STATIONS) {
  entries.push([
    `guide:${s.id}`, 224, 128,
    (c, w, h) => {
      c.fillStyle = '#2f5fa0';
      c.fillRect(0, 0, w, h);
      c.strokeStyle = '#f6f1e2';
      c.lineWidth = 5;
      c.strokeRect(6, 6, w - 12, h - 12);
      c.fillStyle = '#f6f1e2';
      // arrow
      c.beginPath();
      c.moveTo(38, 22);
      c.lineTo(58, 50);
      c.lineTo(45, 50);
      c.lineTo(45, 106);
      c.lineTo(31, 106);
      c.lineTo(31, 50);
      c.lineTo(18, 50);
      c.fill();
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.font = `700 52px ${MINCHO}`;
      c.fillText(s.kanji, 142, 50, 136);
      c.font = `700 25px ${MINCHO}`;
      c.fillText(s.name, 142, 97, 136);
    },
  ]);
}
entries.push(
  ['nobori:cha', 64, 256, banner('お茶', '#4f7f45', '#f6f0dc')],
  ['nobori:tororo', 64, 256, banner('とろろ汁', '#f3e9d2', '#7b3b2a')],
  ['nobori:matsuri', 64, 256, banner('夏祭', RED, '#fbf1dc')],
  ['nobori:ebi', 64, 256, banner('桜えび', '#e78f8c', '#fff6ea')],
  ['nobori:mikan', 64, 256, banner('みかん', '#f0a03c', '#fff6ea')],
  ['stone:genpyo', 48, 256, (c, w, h) => {
    c.fillStyle = '#c9c4b8';
    c.fillRect(0, 0, w, h);
    c.fillStyle = INK;
    vertical(c, '道路元標', w / 2, h * 0.06, h * 0.94, w * 0.8, MINCHO);
  }],
  ['stall:takoyaki', 256, 64, stall('たこ焼き', RED, '#fff3d8')],
  ['stall:ringo', 256, 64, stall('りんご飴', '#f4e7c9', RED)],
  ['stall:kingyo', 256, 64, stall('金魚すくい', '#2f6f9f', '#fff3d8')],
  ['stall:kori', 256, 64, stall('かき氷', '#eaf4f2', '#2f6f9f')],
  ['stall:yakisoba', 256, 64, stall('焼きそば', '#e8a33a', '#5a2418')],
  ['noren:soba', 192, 96, noren('そば', '#2f4470')],
  ['noren:sake', 192, 96, noren('酒', '#7a3428')],
  ['noren:yado', 192, 96, noren('宿', '#3e5b4d')],
  ['noren:kashi', 192, 96, noren('菓子', '#6b4a72')],
  ['noren:yu', 192, 96, noren('ゆ', '#2f4470')],
  ['lantern:matsuri', 64, 96, paperLantern('祭', '#2a1a20')],
  ['lantern:shinto', 64, 96, paperLantern('御神燈', '#2a1a20')],
  ['lantern:sake', 64, 96, paperLantern('酒', '#2a1a20')],
  ['route', 96, 96, (c, w, h) => {
    // the rounded-triangle shield of National Route 1, which follows the old road
    c.beginPath();
    c.moveTo(14, 12);
    c.quadraticCurveTo(w / 2, 4, w - 14, 12);
    c.quadraticCurveTo(w - 2, 18, w - 9, 34);
    c.quadraticCurveTo(w * 0.72, h * 0.78, w * 0.56, h - 6);
    c.quadraticCurveTo(w / 2, h, w * 0.44, h - 6);
    c.quadraticCurveTo(w * 0.28, h * 0.78, 9, 34);
    c.quadraticCurveTo(2, 18, 14, 12);
    c.fillStyle = '#f6f1e2';
    c.fill();
    c.save();
    c.translate(w / 2, h / 2);
    c.scale(0.86, 0.86);
    c.translate(-w / 2, -h / 2);
    c.fillStyle = '#2f5fa0';
    c.fill();
    c.restore();
    c.fillStyle = '#2f5fa0';
    c.beginPath();
    c.moveTo(19, 17);
    c.quadraticCurveTo(w / 2, 10, w - 19, 17);
    c.quadraticCurveTo(w - 9, 21, w - 15, 34);
    c.quadraticCurveTo(w * 0.68, h * 0.74, w * 0.53, h - 12);
    c.quadraticCurveTo(w / 2, h - 8, w * 0.47, h - 12);
    c.quadraticCurveTo(w * 0.32, h * 0.74, 15, 34);
    c.quadraticCurveTo(9, 21, 19, 17);
    c.fill();
    c.fillStyle = '#f6f1e2';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `700 15px ${MINCHO}`;
    c.fillText('国道', w / 2, 25);
    c.font = `700 40px ${MINCHO}`;
    c.fillText('1', w / 2, 51);
  }],
  ['bus', 96, 96, (c, w, h) => {
    c.beginPath();
    c.arc(w / 2, h / 2, w / 2 - 2, 0, Math.PI * 2);
    c.fillStyle = '#f6f1e2';
    c.fill();
    c.lineWidth = 7;
    c.strokeStyle = RED;
    c.stroke();
    c.fillStyle = INK;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `700 24px ${MINCHO}`;
    c.fillText('バス', w / 2, 36);
    c.font = `700 19px ${MINCHO}`;
    c.fillText('停留所', w / 2, 62);
  }],
  ['vending', 128, 192, (c, w, h) => {
    c.fillStyle = '#f7f3e6';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#dfe9ea';
    c.fillRect(8, 10, w - 16, h * 0.62);
    const cans = ['#c23a28', '#2f6f9f', '#4f7f45', '#e8a33a', '#f3ead6', '#7a3428', '#6b4a72', '#23243a'];
    for (let r = 0; r < 3; r++) {
      for (let i = 0; i < 6; i++) {
        c.fillStyle = cans[(i * 3 + r * 5) % cans.length];
        c.fillRect(14 + i * 17, 17 + r * 38, 11, 24);
        c.fillStyle = '#c23a28';
        c.fillRect(15 + i * 17, 45 + r * 38, 9, 4);
      }
    }
    c.fillStyle = INK;
    c.fillRect(12, h * 0.82, w * 0.62, h * 0.13);
    c.fillStyle = '#8b9296';
    c.fillRect(w * 0.76, h * 0.7, w * 0.17, h * 0.1);
  }],
  ['plate', 128, 64, (c, w, h) => {
    // yellow plate: the mark of a kei car
    c.fillStyle = '#f2c230';
    c.fillRect(0, 0, w, h);
    c.fillStyle = INK;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `700 17px ${MINCHO}`;
    c.fillText('品川 580', w / 2, 15);
    c.font = `700 36px ${MINCHO}`;
    c.fillText('み 53-10', w / 2, 43, w - 14);
  }],
  ['shutter', 128, 96, (c, w, h) => {
    c.fillStyle = '#f0e2c0';
    c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(90,60,46,.9)';
    for (let i = 0; i <= 8; i++) c.fillRect((i * (w - 3)) / 8, 0, 3, h);
    for (let i = 0; i <= 4; i++) c.fillRect(0, (i * (h - 3)) / 4, w, 3);
  }],
);

const rects = new Map<string, Rect>();
const places = new Map<string, [number, number]>();
{
  let x = 2;
  let y = 2;
  let row = 0;
  for (const [key, w, h] of [...entries].sort((a, b) => b[2] - a[2])) {
    if (x + w + 2 > SIZE) {
      x = 2;
      y += row + 4;
      row = 0;
    }
    places.set(key, [x, y]);
    rects.set(key, [x / SIZE, 1 - (y + h) / SIZE, (x + w) / SIZE, 1 - y / SIZE]);
    x += w + 4;
    row = Math.max(row, h);
  }
}

export function atlasRect(key: string): Rect {
  const r = rects.get(key);
  if (!r) throw new Error(`No sign called ${key}`);
  return r;
}

/** Paints every sign, banner and number plate. Call after fonts are ready. */
export function buildAtlas() {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const ctx = c.getContext('2d')!;
  for (const [key, w, h, draw] of entries) {
    const [x, y] = places.get(key)!;
    const t = document.createElement('canvas');
    t.width = w;
    t.height = h;
    draw(t.getContext('2d')!, w, h);
    ctx.drawImage(t, x, y);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
