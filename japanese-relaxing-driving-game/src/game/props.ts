import { atlasRect } from './atlas';
import { Geo, type GeoData, type V3 } from './geo';
import { STATIONS } from './stations';
import { hex, pick, range, rngFrom, TAU, type RGB, type RNG } from './util';

export interface Glow {
  x: number;
  y: number;
  z: number;
  size: number;
  c: RGB;
  flat?: boolean;
}

export interface Prop {
  solid: GeoData;
  /** Leaves, grass and cloth, drawn from both sides. */
  thin: GeoData | null;
  signs: GeoData | null;
  glows: Glow[];
}

const AMBER = hex('#ffb458');
const RED_GLOW = hex('#ff6a3c');

class Kit {
  g = new Geo(256);
  t = new Geo(64);
  s = new Geo(16, true);
  glows: Glow[] = [];

  glow(x: number, y: number, z: number, size: number, c: RGB = AMBER, flat = false) {
    this.glows.push({ x, y, z, size, c, flat });
    return this;
  }
  /** Printed panel facing +Z (turned by ry). */
  sign(key: string, x: number, y: number, z: number, w: number, h: number, ry = 0, lit = 0, sway = 0) {
    this.s.push().move(x, y, z).rotY(ry).color('#ffffff', 0.5).fxv(sway, lit, 0).card(0, 0, 0, w, h, atlasRect(key));
    this.s.pop();
    return this;
  }
  done(): Prop {
    return {
      solid: this.g.data(),
      thin: this.t.nv ? this.t.data() : null,
      signs: this.s.nv ? this.s.data() : null,
      glows: this.glows,
    };
  }
}

/** Box running from one point to another. */
function bar(g: Geo, a: V3, b: V3, w: number, h: number) {
  const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l = Math.hypot(...d);
  const flat = Math.hypot(d[0], d[2]);
  const yaw = flat < 1e-5 ? 0 : Math.atan2(d[0], d[2]);
  const pitch = Math.atan2(d[1], flat);
  g.push().move(a[0], a[1], a[2]).rotY(yaw).rotX(-pitch).box(0, 0, l / 2, w, h, l);
  g.pop();
}

/** Hipped roof with the gentle concave slope of tiled eaves. */
function hipRoof(g: Geo, y: number, w: number, d: number, h: number, ridge: number, tile: string, edge: string, thick = 0.14, sag = 0.4) {
  g.color(edge).box(0, y + thick / 2, 0, w, thick, d);
  g.color(tile);
  const y0 = y + thick;
  const ring = (rw: number, rd: number, ry: number): V3[] => [
    [-rw / 2, ry, rd / 2], [rw / 2, ry, rd / 2], [rw / 2, ry, -rd / 2], [-rw / 2, ry, -rd / 2],
  ];
  const a = ring(w, d, y0);
  const b = ring((w + ridge) / 2, d * 0.5, y0 + h * sag);
  const c = ring(ridge, 0.001, y0 + h);
  for (const [p, q] of [[a, b], [b, c]]) {
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      g.poly([p[i], p[j], q[j], q[i]], true);
    }
  }
}

/** Gabled roof with its ridge along X. */
function gableRoof(g: Geo, y: number, w: number, d: number, h: number, tile: string, edge: string, wall: string, thick = 0.13, sag = 0.42) {
  const x = w / 2;
  const z = d / 2;
  const prof: [number, number][] = [[z, 0], [z * 0.5, h * sag], [0, h]];
  for (const side of [1, -1]) {
    for (let i = 0; i < 2; i++) {
      const [z0, h0] = prof[i];
      const [z1, h1] = prof[i + 1];
      g.color(tile);
      g.poly([[-x, y + h0 + thick, z0 * side], [x, y + h0 + thick, z0 * side], [x, y + h1 + thick, z1 * side], [-x, y + h1 + thick, z1 * side]], true);
      g.color(edge);
      for (const e of [-x, x]) {
        const q: V3[] = [[e, y + h0, z0 * side], [e, y + h1, z1 * side], [e, y + h1 + thick, z1 * side], [e, y + h0 + thick, z0 * side]];
        g.poly((e > 0) === (side > 0) ? q : q.reverse());
      }
    }
    g.color(edge);
    const lip: V3[] = [[-x, y, z * side], [x, y, z * side], [x, y + thick, z * side], [-x, y + thick, z * side]];
    g.poly(side > 0 ? lip : lip.reverse());
    const under: V3[] = [[-x, y, z * side], [-x, y + h * sag, z * 0.5 * side], [x, y + h * sag, z * 0.5 * side], [x, y, z * side]];
    g.poly(side > 0 ? under : under.reverse());
  }
  // gable ends sit slightly inside the bargeboards
  g.color(wall);
  const gx = x * 0.9;
  g.poly([[gx, y, z * 0.86], [gx, y, -z * 0.86], [gx, y + h * sag, -z * 0.46], [gx, y + h * 0.94, 0], [gx, y + h * sag, z * 0.46]]);
  g.poly([[-gx, y, -z * 0.86], [-gx, y, z * 0.86], [-gx, y + h * sag, z * 0.46], [-gx, y + h * 0.94, 0], [-gx, y + h * sag, -z * 0.46]]);
  g.color(edge).box(0, y + h + thick * 0.9, 0, w * 1.01, 0.2, 0.3);
}

const blade = (t: Geo, x: number, z: number, w: number, h: number, lean: number, a: number, low: string, tip: string, sway = 0.35) => {
  const c = Math.cos(a) * w;
  const s = Math.sin(a) * w;
  t.color(low, 0.12).fxv(0, 0, 0);
  const i = t.vtx(x - c, 0, z - s, 0, 1, 0);
  t.vtx(x + c, 0, z + s, 0, 1, 0);
  t.color(tip, 0.12).fxv(sway, 0, 0);
  t.vtx(x + Math.sin(a) * lean, h, z - Math.cos(a) * lean, 0, 1, 0);
  t.face(i, i + 1, i + 2);
};

// --- trees ---------------------------------------------------------------------

function sakura(r: RNG, top: string, low: string): Prop {
  const k = new Kit();
  const { g } = k;
  const h = range(r, 1.9, 2.5);
  const lx = range(r, -0.5, 0.5);
  g.color('#59423d').tube([[0, -0.4, 0], [lx * 0.3, h * 0.5, 0.1], [lx, h, 0]], [0.27, 0.2, 0.16], 7);
  const n = 5;
  const tips: V3[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + r() * 0.7;
    const l = range(r, 1.6, 2.5);
    const e: V3 = [lx + Math.cos(a) * l, h + range(r, 0.8, 1.7), Math.sin(a) * l];
    g.tube([[lx, h * 0.8, 0], [lx + Math.cos(a) * l * 0.45, h + 0.45, Math.sin(a) * l * 0.45], e], [0.13, 0.09, 0.04], 5);
    tips.push(e);
  }
  g.fxv(0.22);
  for (const p of tips) g.blob(p[0], p[1] + 0.25, p[2], range(r, 1.2, 1.6), range(r, 0.72, 0.95), range(r, 1.2, 1.6), r, 0.16, top, low);
  g.blob(lx, h + 2.1, 0, 1.7, 1.0, 1.6, r, 0.16, top, low);
  g.blob(lx + range(r, -1, 1), h + 1.4, range(r, -1, 1), 1.6, 0.9, 1.5, r, 0.16, top, low);
  return k.done();
}

function maple(r: RNG, top: string, low: string): Prop {
  const k = new Kit();
  const { g } = k;
  const h = range(r, 1.7, 2.4);
  g.color('#4f3d38').tube([[0, -0.6, 0], [0.12, h * 0.55, 0.05], [0, h, 0]], [0.2, 0.15, 0.11], 6);
  const n = 4;
  g.fxv(0);
  const tips: V3[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + r() * 0.8;
    const l = range(r, 1.2, 2.1);
    const e: V3 = [Math.cos(a) * l, h + range(r, 0.4, 1.5), Math.sin(a) * l];
    g.tube([[0, h * 0.75, 0], e], [0.09, 0.03], 4);
    tips.push(e);
  }
  g.fxv(0.2);
  for (const p of tips) g.blob(p[0], p[1] + 0.15, p[2], range(r, 1.2, 1.7), range(r, 0.42, 0.6), range(r, 1.2, 1.7), r, 0.2, top, low);
  g.blob(0, h + 1.9, 0, 1.6, 0.7, 1.5, r, 0.2, top, low);
  g.blob(range(r, -0.5, 0.5), h + 2.7, 0, 0.95, 0.5, 0.95, r, 0.2, top, low);
  return k.done();
}

function pine(r: RNG, lean = 0.5): Prop {
  const k = new Kit();
  const { g } = k;
  const s = range(r, 0.92, 1.12);
  const path: V3[] = [
    [0, -0.6, 0], [0.35 * lean, 1.2 * s, 0.1], [-0.1 + lean * 0.9, 2.6 * s, -0.15], [0.55 + lean * 1.3, 4 * s, 0.1], [0.3 + lean * 2, 5.2 * s, 0],
  ];
  g.color('#6d4c41').tube(path, [0.3, 0.24, 0.19, 0.13, 0.07], 7);
  const pads: [number, number, number, number][] = [
    [2, 1.5, 0.4, 1.7], [2, -1.5, 0.9, 1.4], [3, 1.4, 0.5, 1.5], [3, -1.2, 0.4, 1.3], [4, 0.1, 0.35, 1.45],
  ];
  for (const [i, off, up, rad] of pads) {
    const p = path[i];
    const a = r() * 0.9 - 0.45;
    const e: V3 = [p[0] + Math.cos(a) * off, p[1] + up, p[2] + Math.sin(a) * off * 1.4];
    g.color('#6d4c41').fxv(0).tube([p, e], [0.1, 0.05], 5);
    g.fxv(0.1, 0, 1).blob(e[0], e[1] + 0.12, e[2], rad * range(r, 0.9, 1.15), 0.36, rad * range(r, 0.75, 1), r, 0.14, '#5b9070', '#2b5247');
  }
  return k.done();
}

function cedar(r: RNG, bare: number, top = '#4c7a63', low = '#28493f'): Prop {
  const k = new Kit();
  const { g } = k;
  const h = range(r, 10, 14);
  g.color('#77503f').cyl(0, -0.8, 0, bare + 2.4, 0.42, 0.26, 7, false);
  const tiers = 5;
  const c0 = hex(low);
  const c1 = hex(top);
  g.fxv(0.12, 0, 1);
  g.color(c0, 0.55);
  for (let i = 0; i < tiers; i++) {
    const f = i / tiers;
    const y = bare + (h - bare) * f;
    const rad = (1 - f * 0.78) * range(r, 1.65, 2.05);
    const hh = ((h - bare) / tiers) * 1.75;
    // ragged skirt: alternating radius per spoke
    const seg = 9;
    const tip: V3 = [0, y + hh, 0];
    const pts: V3[] = [];
    for (let j = 0; j < seg; j++) {
      const a = (j / seg) * TAU + i;
      const q = rad * (j % 2 ? 0.8 : 1.05) * range(r, 0.92, 1.08);
      pts.push([Math.cos(a) * q, y - (j % 2 ? 0 : 0.35), Math.sin(a) * q]);
    }
    const first = g.nv;
    g.color(c0, 0.55);
    for (const p of pts) g.vtx(p[0], p[1], p[2], p[0], rad * 0.55, p[2]);
    g.color(c1, 0.55);
    const ti = g.vtx(tip[0], tip[1], tip[2], 0, 1, 0);
    g.color(c0, 0.55);
    const bi = g.vtx(0, y + 0.3, 0, 0, -1, 0);
    for (let j = 0; j < seg; j++) {
      const n = (j + 1) % seg;
      g.face(first + n, first + j, ti);
      g.face(first + j, first + n, bi);
    }
  }
  return k.done();
}

function broad(r: RNG, top: string, low: string, fruit?: string): Prop {
  const k = new Kit();
  const { g } = k;
  const h = range(r, 1.5, 2.1);
  g.color('#5d493e').tube([[0, -0.6, 0], [0.1, h, 0]], [0.2, 0.12], 6);
  g.fxv(0.18, 0, 1);
  const n = 4;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + r();
    g.blob(Math.cos(a) * 1.0, h + range(r, 0.3, 1.0), Math.sin(a) * 1.0, range(r, 1.0, 1.4), range(r, 0.8, 1.05), range(r, 1.0, 1.4), r, 0.14, top, low);
  }
  g.blob(0, h + 1.6, 0, 1.2, 0.95, 1.2, r, 0.14, top, low);
  if (fruit) {
    g.color(fruit).fxv(0.18);
    for (let i = 0; i < 16; i++) {
      const a = r() * TAU;
      const y = range(r, -0.2, 1.9);
      const q = 1.95 * Math.sqrt(Math.max(0.1, 1 - ((y - 0.6) / 1.8) ** 2));
      g.blob(Math.cos(a) * q, h + y, Math.sin(a) * q, 0.13, 0.13, 0.13, null, 0, undefined, undefined, 0);
    }
  }
  return k.done();
}

function bamboo(r: RNG): Prop {
  const k = new Kit();
  const { g, t } = k;
  const h = range(r, 8.5, 12.5);
  const a = r() * TAU;
  const bend = range(r, 0.9, 2.6);
  const pts: V3[] = [];
  const n = 6;
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    const b = bend * f * f * f;
    pts.push([Math.cos(a) * b, h * (f - 0.1 * f * f * (bend / 3)) - 0.4, Math.sin(a) * b]);
  }
  const col = pick(r, ['#86a95c', '#6f9a56', '#9bb064', '#5f8d58']);
  g.color(col, 0.65).fxv(0);
  g.tube(pts, [0.075, 0.07, 0.065, 0.055, 0.045, 0.032, 0.014], 5);
  for (let i = 0; i < 15; i++) {
    const f = range(r, 0.42, 1);
    const j = Math.min(n - 1, Math.floor(f * n));
    const q = f * n - j;
    const p: V3 = [
      pts[j][0] + (pts[j + 1][0] - pts[j][0]) * q,
      pts[j][1] + (pts[j + 1][1] - pts[j][1]) * q,
      pts[j][2] + (pts[j + 1][2] - pts[j][2]) * q,
    ];
    const b = r() * TAU;
    const l = range(r, 0.8, 1.5);
    for (let m = 0; m < 3; m++) {
      const c = b + (m - 1) * 0.55;
      const w = 0.13;
      const dy = range(r, -0.55, 0.05);
      const ex = p[0] + Math.cos(c) * l;
      const ez = p[2] + Math.sin(c) * l;
      const mx = p[0] + Math.cos(c) * l * 0.45;
      const mz = p[2] + Math.sin(c) * l * 0.45;
      t.color(pick(r, ['#7fae5e', '#5f9654', '#a1bf6a']), 0.3).fxv(0.55 * f, 0, 0);
      const i0 = t.vtx(p[0], p[1], p[2], 0.2, 0.9, 0.2);
      t.vtx(mx - Math.sin(c) * w, p[1] + 0.12, mz + Math.cos(c) * w, 0.2, 0.9, 0.2);
      t.vtx(ex, p[1] + dy, ez, 0.2, 0.9, 0.2);
      t.vtx(mx + Math.sin(c) * w, p[1] + 0.12, mz - Math.cos(c) * w, 0.2, 0.9, 0.2);
      t.face(i0, i0 + 1, i0 + 2);
      t.face(i0, i0 + 2, i0 + 3);
    }
  }
  return k.done();
}

function willow(r: RNG): Prop {
  const k = new Kit();
  const { g, t } = k;
  const h = 2.5;
  g.color('#5c4b44').tube([[0, -0.4, 0], [0.28, 1.2, 0.05], [0.1, h, 0.05]], [0.28, 0.21, 0.16], 7);
  const greens = ['#a3bf6c', '#86a95e', '#bccf82', '#93b566'];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + r() * 0.6;
    const l = range(r, 1.5, 2.3);
    const top = h + range(r, 1.2, 2.0);
    const c = Math.cos(a);
    const s = Math.sin(a);
    // each limb rises, then arches over
    const arch = (f: number): V3 => [0.1 + c * l * f, h + (top - h) * Math.sin(Math.min(1, f * 1.35) * 1.75), 0.05 + s * l * f];
    g.color('#5c4b44').tube([arch(0), arch(0.35), arch(0.7), arch(1)], [0.12, 0.08, 0.05, 0.02], 5);
    for (let j = 0; j < 15; j++) {
      const f = range(r, 0.22, 1.05);
      const p = arch(f);
      const len = range(r, 1.5, 2.9) * (0.7 + 0.4 * f);
      const w = range(r, 0.07, 0.13);
      const b = r() * TAU;
      const px = p[0] + Math.cos(b) * 0.32;
      const pz = p[2] + Math.sin(b) * 0.32;
      const col = pick(r, greens);
      let prev = -1;
      for (let m = 0; m <= 4; m++) {
        const q = m / 4;
        const ww = w * (m === 0 ? 0.5 : 1 - q * 0.65);
        t.color(col, 0.18).fxv(0.08 + q * 0.8, 0, 0);
        const x = px + c * q * 0.3;
        const z = pz + s * q * 0.3;
        const y = p[1] + 0.12 - len * q ** 1.15;
        const v = t.vtx(x - Math.sin(b) * ww, y, z + Math.cos(b) * ww, c * 0.4, 0.85, s * 0.4);
        t.vtx(x + Math.sin(b) * ww, y, z - Math.cos(b) * ww, c * 0.4, 0.85, s * 0.4);
        if (prev >= 0) {
          t.face(prev, prev + 1, v);
          t.face(prev + 1, v + 1, v);
        }
        prev = v;
      }
    }
  }
  return k.done();
}

function ume(r: RNG, top: string, low: string): Prop {
  const k = new Kit();
  const { g } = k;
  g.color('#4a3a3a').tube([[0, -0.4, 0], [0.3, 0.8, 0], [0.05, 1.7, 0.15]], [0.2, 0.15, 0.1], 6);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + r();
    const l = range(r, 0.8, 1.6);
    const e: V3 = [Math.cos(a) * l, 1.7 + range(r, 0.3, 1.5), Math.sin(a) * l];
    g.color('#4a3a3a').fxv(0).tube([[0.05, 1.5, 0.1], [e[0] * 0.6, e[1] - 0.35, e[2] * 0.6], e], [0.08, 0.05, 0.02], 4);
    g.fxv(0.12);
    for (let j = 0; j < 3; j++) {
      const f = 0.45 + j * 0.28;
      g.blob(e[0] * f + range(r, -0.2, 0.2), 1.6 + (e[1] - 1.6) * f + 0.1, e[2] * f + range(r, -0.2, 0.2), range(r, 0.3, 0.5), range(r, 0.22, 0.34), range(r, 0.3, 0.5), r, 0.15, top, low, 0);
    }
  }
  return k.done();
}

function bush(r: RNG, top: string, low: string): Prop {
  const k = new Kit();
  k.g.fxv(0.12, 0, 1);
  const n = 4;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + r();
    const q = i === 0 ? 0 : range(r, 0.35, 0.75);
    k.g.blob(Math.cos(a) * q, range(r, 0.12, 0.32), Math.sin(a) * q, range(r, 0.38, 0.62), range(r, 0.3, 0.5), range(r, 0.38, 0.62), r, 0.2, top, low, 1);
  }
  // loose leaves break up the outline
  for (let i = 0; i < 12; i++) {
    const a = r() * TAU;
    const q = range(r, 0.4, 1.05);
    blade(k.t, Math.cos(a) * q, Math.sin(a) * q, 0.06, range(r, 0.35, 0.75), range(r, 0.1, 0.35), r() * TAU, low, top, 0.4);
  }
  return k.done();
}

function hydrangea(r: RNG, cols: string[]): Prop {
  const k = new Kit();
  const { g } = k;
  g.fxv(0.08);
  for (const [x, z] of [[-0.42, 0.1], [0.4, -0.12], [0.02, 0.3]]) g.blob(x, 0.34, z, 0.62, 0.5, 0.56, r, 0.16, '#6da25a', '#2f5c40', 1);
  for (let i = 0; i < 17; i++) {
    const a = r() * TAU;
    const e = range(r, 0.2, 1.2);
    const q = Math.cos(e) * range(r, 0.92, 1.08);
    const c = pick(r, cols);
    const z = range(r, 0.13, 0.2);
    g.blob(Math.cos(a) * q * 0.95, 0.36 + Math.sin(e) * 0.56, Math.sin(a) * q * 0.82, z, z * 0.82, z, r, 0.1, c, '#5b68ac', 1);
  }
  for (let i = 0; i < 10; i++) {
    const a = r() * TAU;
    blade(k.t, Math.cos(a) * 0.85, Math.sin(a) * 0.75, 0.09, range(r, 0.3, 0.6), range(r, 0.15, 0.4), r() * TAU, '#2f5c40', '#7fb062', 0.3);
  }
  return k.done();
}

// --- ground plants --------------------------------------------------------------

function grass(r: RNG, low: string, tip: string, tall = 0.5): Prop {
  const k = new Kit();
  for (let i = 0; i < 8; i++) {
    const a = r() * TAU;
    const q = r() * 0.28;
    blade(k.t, Math.cos(a) * q, Math.sin(a) * q, 0.045, tall * range(r, 0.6, 1.15), range(r, 0.05, 0.26), r() * TAU, low, tip, 0.35);
  }
  return k.done();
}

function susuki(r: RNG): Prop {
  const k = new Kit();
  const { t } = k;
  for (let i = 0; i < 12; i++) blade(t, range(r, -0.25, 0.25), range(r, -0.25, 0.25), 0.035, range(r, 0.7, 1.25), range(r, 0.3, 0.8), r() * TAU, '#8c8a48', '#cdb970', 0.6);
  for (let i = 0; i < 6; i++) {
    const a = r() * TAU;
    const l = range(r, 0.2, 0.6);
    const h = range(r, 1.35, 1.9);
    const x = Math.cos(a) * l;
    const z = Math.sin(a) * l;
    blade(t, x * 0.2, z * 0.2, 0.014, h, l, a + Math.PI / 2, '#a99a58', '#d8c588', 0.9);
    t.color('#f6ead0', 0.35).fxv(1.0, 0, 0);
    const ex = x * 1.15;
    const ez = z * 1.15;
    const i0 = t.vtx(ex, h - 0.05, ez, 0, 1, 0);
    t.fxv(1.15, 0, 0);
    t.vtx(ex + Math.cos(a) * 0.12 - Math.sin(a) * 0.075, h + 0.18, ez + Math.sin(a) * 0.12 + Math.cos(a) * 0.075, 0, 1, 0);
    t.vtx(ex + Math.cos(a) * 0.38, h + 0.3, ez + Math.sin(a) * 0.38, 0, 1, 0);
    t.vtx(ex + Math.cos(a) * 0.12 + Math.sin(a) * 0.075, h + 0.13, ez + Math.sin(a) * 0.12 - Math.cos(a) * 0.075, 0, 1, 0);
    t.face(i0, i0 + 1, i0 + 2);
    t.face(i0, i0 + 2, i0 + 3);
  }
  return k.done();
}

/** Clump of stems topped with small blossoms. */
function blossoms(r: RNG, petal: string[], leaf: string, h: number, n: number, size: number): Prop {
  const k = new Kit();
  const { t } = k;
  for (let i = 0; i < n; i++) {
    const a = r() * TAU;
    const q = Math.sqrt(r()) * 0.6;
    const x = Math.cos(a) * q;
    const z = Math.sin(a) * q;
    const hh = h * range(r, 0.7, 1.12);
    blade(t, x, z, 0.03, hh, 0.03, r() * TAU, leaf, leaf, 0.3);
    const c = pick(r, petal);
    for (let j = 0; j < 2; j++) {
      const b = r() * TAU;
      const u = Math.cos(b) * size;
      const w = Math.sin(b) * size;
      const y = hh + (j - 0.5) * size * 0.8;
      t.color(c, 0.2).fxv(0.32, 0, 0);
      const i0 = t.vtx(x - u, y - size * 0.15, z - w, 0, 1, 0);
      t.vtx(x - w * 0.6, y + size * 0.55, z + u * 0.6, 0, 1, 0);
      t.vtx(x + u, y - size * 0.1, z + w, 0, 1, 0);
      t.vtx(x + w * 0.6, y - size * 0.5, z - u * 0.6, 0, 1, 0);
      t.face(i0, i0 + 1, i0 + 2);
      t.face(i0, i0 + 2, i0 + 3);
    }
  }
  return k.done();
}

function rice(r: RNG): Prop {
  const k = new Kit();
  for (let i = 0; i < 4; i++) blade(k.t, i * 0.3 - 0.45, range(r, -0.05, 0.05), 0.035, range(r, 0.34, 0.5), range(r, 0.05, 0.16), r() * TAU, '#5f9a4a', '#a4d06a', 0.25);
  return k.done();
}

// --- roadside furniture ------------------------------------------------------------

const VERMILION = '#cf452c';
const STONE = '#a3a29a';

function torii(span: number, h: number, red = VERMILION): Prop {
  const k = new Kit();
  const { g } = k;
  const s = h / 5;
  g.color(red);
  for (const x of [-span / 2, span / 2]) {
    const lean = -Math.sign(x) * 0.18 * s;
    g.color(red).tube([[x, 0, 0], [x + lean, h * 0.93, 0]], [0.24 * s, 0.2 * s], 9);
    g.color('#2c2b35').cyl(x, -1.2, 0, 1.2 + 0.55 * s, 0.29 * s, 0.28 * s, 9);
  }
  const n = 8;
  const w = span / 2 + 1.05 * s;
  const at = (i: number, y: number): V3 => {
    const f = (i / n) * 2 - 1;
    return [f * w, y + Math.abs(f) ** 2.6 * 0.42 * s, 0];
  };
  for (let i = 0; i < n; i++) {
    g.color(red);
    bar(g, at(i, h * 0.95), at(i + 1, h * 0.95), 0.34 * s, 0.26 * s);
    g.color('#33323e').fxv(0, 0, 1);
    bar(g, at(i, h * 0.95 + 0.23 * s), at(i + 1, h * 0.95 + 0.23 * s), 0.5 * s, 0.2 * s);
    g.fxv();
  }
  g.color(red).box(0, h * 0.76, 0, span + 0.9 * s, 0.24 * s, 0.2 * s);
  g.color('#33323e').box(0, h * 0.86, 0, 0.42 * s, 0.62 * s, 0.14 * s);
  g.color('#e6c56a').box(0, h * 0.86, 0.075 * s, 0.26 * s, 0.44 * s, 0.03);
  return k.done();
}

function stoneLantern(): Prop {
  const k = new Kit();
  const { g } = k;
  g.color(STONE).fxv(0, 0, 1);
  g.cyl(0, -0.3, 0, 0.5, 0.4, 0.34, 6).cyl(0, 0.2, 0, 0.75, 0.16, 0.13, 6).cyl(0, 0.95, 0, 0.16, 0.18, 0.34, 6);
  g.color('#ffcf83').fxv(0, 1, 0).cyl(0, 1.11, 0, 0.34, 0.2, 0.2, 6, false);
  g.color(STONE).fxv(0, 0, 1);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    g.box(Math.cos(a) * 0.21, 1.28, Math.sin(a) * 0.21, 0.07, 0.34, 0.07);
  }
  g.cyl(0, 1.45, 0, 0.26, 0.48, 0.1, 6).blob(0, 1.78, 0, 0.09, 0.13, 0.09, null, 0, STONE, STONE, 0);
  k.glow(0, 1.28, 0, 1.5).glow(0, 0.06, 0, 1.9, hex('#c98a3e'), true);
  return k.done();
}

function jizo(hat: boolean): Prop {
  const k = new Kit();
  const { g } = k;
  g.color('#8d8c86').fxv(0, 0, 1).box(0, 0.12, 0, 0.62, 0.34, 0.52);
  g.color('#b1afa5').cyl(0, 0.28, 0, 0.62, 0.23, 0.15, 9);
  g.blob(0, 1.03, 0, 0.17, 0.18, 0.17, null, 0, '#b9b7ad', '#97958d');
  g.color('#c93b2c').fxv();
  g.poly([[-0.16, 0.92, 0.12], [-0.2, 0.62, 0.235], [0.2, 0.62, 0.235], [0.16, 0.92, 0.12]]);
  g.color('#3a3942').box(-0.06, 1.03, 0.165, 0.055, 0.014, 0.01).box(0.06, 1.03, 0.165, 0.055, 0.014, 0.01);
  if (hat) g.color('#c9a866').fxv(0, 0, 1).cyl(0, 1.12, 0, 0.22, 0.42, 0.03, 10, true, true);
  g.color('#e7a7b6').fxv(0.05).blob(0.36, 0.36, 0.2, 0.09, 0.08, 0.09, null, 0, '#f0b9c4', '#c77d92', 0);
  return k.done();
}

function utilityPole(lamp: boolean): Prop {
  const k = new Kit();
  const { g } = k;
  g.color('#8a8580').cyl(0, -0.8, 0, 9.4, 0.17, 0.11, 7);
  g.color('#67626a').box(0, 7.75, 0.12, 2.1, 0.1, 0.1).box(0, 7.1, 0.12, 1.7, 0.1, 0.1);
  g.color('#efe8d8');
  for (const x of [-0.95, -0.45, 0.45, 0.95]) g.cyl(x, 7.8, 0.12, 0.16, 0.05, 0.04, 5);
  g.color('#9aa3a8').cyl(0.38, 5.7, 0, 0.95, 0.24, 0.24, 9, true, true);
  g.color('#e8c23c').cyl(0, 0.9, 0, 0.9, 0.172, 0.166, 7, false);
  if (lamp) {
    g.color('#67626a');
    bar(g, [0, 5.1, 0], [-1.5, 5.4, 0], 0.07, 0.07);
    g.color('#fff0c4').fxv(0, 1, 0).box(-1.6, 5.35, 0, 0.5, 0.12, 0.22);
    k.glow(-1.6, 5.25, 0, 2.6, hex('#ffd890')).glow(-2.4, 0.06, 0, 4.2, hex('#c99a58'), true);
  }
  return k.done();
}

function streetLamp(): Prop {
  const k = new Kit();
  const { g } = k;
  g.color('#3a3d4a').cyl(0, -0.3, 0, 3.5, 0.07, 0.05, 6);
  bar(g, [0, 3.1, 0], [0, 3.35, 0.7], 0.05, 0.05);
  g.color('#4d5160').fxv(0, 0, 1).cyl(0, 3.2, 0.7, 0.16, 0.3, 0.05, 9);
  g.color('#ffe3a4').fxv(0, 1, 0).blob(0, 3.16, 0.7, 0.12, 0.12, 0.12, null, 0, '#ffe9b8', '#ffd07c');
  k.glow(0, 3.12, 0.7, 2.4, hex('#ffc873')).glow(0, 0.06, 0.8, 3.6, hex('#c98f4c'), true);
  return k.done();
}

function vending(body: string): Prop {
  const k = new Kit();
  const { g } = k;
  g.color(body).fxv(0, 0, 1).box(0, 0.93, 0, 1.06, 1.86, 0.74);
  g.color('#d9d5ca').fxv().box(0, 0.05, 0.02, 1.0, 0.12, 0.74);
  k.sign('vending', 0, 1.02, 0.385, 0.9, 1.5, 0, 1);
  k.glow(0, 1.2, 0.55, 2.3, hex('#dfe6cf')).glow(0, 0.05, 1.3, 2.4, hex('#9fb0a4'), true);
  return k.done();
}

function postBox(): Prop {
  const k = new Kit();
  const { g } = k;
  g.color('#c2331f').fxv(0, 0, 1);
  g.cyl(0, 0, 0, 0.14, 0.27, 0.27, 12).cyl(0, 0.14, 0, 1.05, 0.21, 0.21, 12).cyl(0, 1.19, 0, 0.08, 0.27, 0.27, 12).blob(0, 1.25, 0, 0.24, 0.16, 0.24, null, 0, '#c2331f', '#a32a1a');
  g.color('#2b2630').fxv().box(0, 1.0, 0.2, 0.2, 0.045, 0.04);
  g.color('#f1e8d2').box(0, 0.72, 0.205, 0.16, 0.2, 0.02);
  return k.done();
}

function curveMirror(): Prop {
  const k = new Kit();
  const { g } = k;
  g.color('#e8842c').cyl(0, -0.4, 0, 3.2, 0.045, 0.045, 6);
  g.push().move(0, 2.75, 0.06).rotX(Math.PI / 2 + 0.12);
  g.color('#e8842c').cyl(0, -0.03, 0, 0.06, 0.42, 0.42, 16, true, true);
  g.color('#d7e6ea').cyl(0, 0.03, 0, 0.025, 0.37, 0.37, 16);
  g.pop();
  return k.done();
}

function busStop(): Prop {
  const k = new Kit();
  const { g } = k;
  g.color('#6b5346');
  for (const x of [-1.5, 1.5]) for (const z of [-0.8, 0.7]) g.box(x, 1.15, z, 0.12, 2.3, 0.12);
  g.color('#8d6f5a').box(0, 1.2, -0.82, 3.1, 1.9, 0.05).box(-1.52, 1.2, -0.1, 0.05, 1.9, 1.4);
  g.color('#a4826a').box(0, 0.5, -0.4, 2.6, 0.08, 0.5).box(-1.1, 0.24, -0.4, 0.1, 0.48, 0.4).box(1.1, 0.24, -0.4, 0.1, 0.48, 0.4);
  g.color('#5f7d84').fxv(0, 0, 1);
  g.poly([[-1.95, 2.28, 1.2], [1.95, 2.28, 1.2], [1.95, 2.72, -1.1], [-1.95, 2.72, -1.1]]);
  g.fxv().color('#46616a').poly([[-1.95, 2.2, 1.2], [-1.95, 2.64, -1.1], [1.95, 2.64, -1.1], [1.95, 2.2, 1.2]]);
  g.poly([[-1.95, 2.2, 1.2], [1.95, 2.2, 1.2], [1.95, 2.28, 1.2], [-1.95, 2.28, 1.2]]);
  g.color('#c7c2b4').cyl(2.35, 0, 1, 2.2, 0.045, 0.045, 6);
  g.color('#9a958a').cyl(2.35, 0, 1, 0.14, 0.26, 0.22, 10);
  k.sign('bus', 2.35, 2.25, 1.05, 0.62, 0.62);
  k.glow(0, 2.05, 0, 2.2, hex('#ffce82')).glow(0, 0.06, 0.6, 2.6, hex('#b9854a'), true);
  g.color('#ffe3a4').fxv(0, 1, 0).box(0, 2.1, 0, 0.5, 0.07, 0.12);
  return k.done();
}

function parasolBench(): Prop {
  const k = new Kit();
  const { g } = k;
  g.color('#6e4f40').cyl(-0.9, 0, 0, 2.5, 0.04, 0.035, 6);
  g.color('#c93b2c').fxv(0.03).cyl(-0.9, 2.15, 0, 0.42, 1.35, 0.05, 16, true, true);
  g.color('#f4e8d0').fxv(0.03).cyl(-0.9, 2.32, 0, 0.09, 0.86, 0.58, 16, false);
  g.fxv().color('#8a6a55').box(0.4, 0.2, 0, 1.7, 0.36, 0.1);
  g.color('#c93b2c').box(0.4, 0.42, 0, 2.0, 0.08, 0.72).poly([[-0.6, 0.42, 0.365], [-0.6, 0.18, 0.37], [1.4, 0.18, 0.37], [1.4, 0.42, 0.365]]);
  g.color('#f1e8d2').cyl(0.9, 0.46, 0.05, 0.09, 0.06, 0.07, 8).color('#4f7f45').cyl(0.6, 0.46, -0.05, 0.09, 0.05, 0.06, 8);
  return k.done();
}

const nobori = (key: string, lit = 0): Prop => {
  const k = new Kit();
  k.g.color('#d9cdb4').cyl(0, -0.2, 0, 3.3, 0.03, 0.025, 5).box(0.27, 3.02, 0, 0.56, 0.03, 0.03);
  k.sign(`nobori:${key}`, 0.29, 1.95, 0, 0.5, 2.0, 0, lit, 0.14);
  return k.done();
};

function stationPost(id: string): Prop {
  const k = new Kit();
  const { g } = k;
  g.color('#d8c094').fxv(0, 0, 1).box(0, 1.35, 0, 0.4, 3.1, 0.4);
  g.color('#8b6a4c').cyl(0, 2.9, 0, 0.22, 0.4, 0.02, 4);
  g.color('#a3a29a').box(0, 0.1, 0, 0.8, 0.4, 0.8);
  k.sign(`post:${id}`, 0, 1.75, 0.205, 0.36, 1.9).sign(`post:${id}`, 0.205, 1.75, 0, 0.36, 1.9, Math.PI / 2).sign(`post:${id}`, -0.205, 1.75, 0, 0.36, 1.9, -Math.PI / 2);
  return k.done();
}

function guideSign(id: string): Prop {
  const k = new Kit();
  const { g } = k;
  g.color('#a9a59b').cyl(0, -0.5, 0, 3.6, 0.055, 0.055, 6);
  g.color('#8d9096').box(0, 2.75, 0.05, 2.24, 1.28, 0.05);
  k.sign(`guide:${id}`, 0, 2.75, 0.08, 2.2, 1.25);
  return k.done();
}

function routeSign(): Prop {
  const k = new Kit();
  k.g.color('#a9a59b').cyl(0, -0.4, 0, 2.6, 0.04, 0.04, 6);
  k.sign('route', 0, 2.1, 0.05, 0.72, 0.72);
  return k.done();
}

function paperLantern(col: string, text: string | null, r = 0.24): Prop {
  const k = new Kit();
  k.g.fxv(0.12, 1, 0).blob(0, 0, 0, r, r * 1.25, r, null, 0, col, col, 1);
  k.g.color('#2c2b35').fxv(0.12).cyl(0, r * 1.05, 0, 0.06, r * 0.5, r * 0.5, 8).cyl(0, -r * 1.05, 0, 0.06, r * 0.5, r * 0.5, 8, true, true);
  if (text) k.sign(text, 0, 0, r * 1.02, r * 1.1, r * 1.5, 0, 0, 0.12);
  k.glow(0, 0, 0, r * 7.5, RED_GLOW);
  return k.done();
}

function person(r: RNG): Prop {
  const k = new Kit();
  const { g } = k;
  const robe = pick(r, ['#35507f', '#f0e6d2', '#c85a4a', '#5d7d6c', '#e7b7bd', '#6b5a8a', '#2c3352', '#d9a24e']);
  const sash = pick(r, ['#c93b2c', '#e8c25a', '#2c3352', '#f4ead6', '#7a9a5c']);
  const h = range(r, 0.88, 1.12);
  g.color(robe).cyl(0, 0, 0, 1.12 * h, 0.24, 0.16, 9);
  g.color(sash).cyl(0, 0.6 * h, 0, 0.2, 0.216, 0.205, 9, false);
  if (r() < 0.5) g.box(0, 0.72 * h, -0.2, 0.26, 0.18, 0.1);
  g.color('#f1d3b4').blob(0, 1.27 * h, 0, 0.145, 0.16, 0.145, null, 0, '#f3d8bb', '#e0b594');
  g.blob(0, 1.31 * h, -0.035, 0.162, 0.15, 0.155, null, 0, '#2d2a36', '#2d2a36');
  if (r() < 0.55) g.blob(0, 1.47 * h, -0.07, 0.075, 0.07, 0.075, null, 0, '#2d2a36', '#2d2a36', 0);
  if (r() < 0.4) {
    // round fan
    g.push().move(0.24, 0.85 * h, 0.16).rotX(Math.PI / 2).color('#f7efdd').cyl(0, 0, 0, 0.02, 0.13, 0.13, 10, true, true);
    g.pop();
  }
  return k.done();
}

function egret(r: RNG): Prop {
  const k = new Kit();
  const { g } = k;
  g.color('#3c3a40', 0.4).cyl(-0.04, -0.1, 0, 0.55, 0.012, 0.012, 4, false).cyl(0.05, -0.1, 0.06, 0.55, 0.012, 0.012, 4, false);
  g.blob(0, 0.56, 0, 0.13, 0.13, 0.27, null, 0, '#fdfaf0', '#cdd6dc');
  const s = r() < 0.5 ? 1 : 0.6;
  g.color('#fdfaf0').tube([[0, 0.6, 0.2], [0, 0.78, 0.33], [0, 0.92 * s + 0.08, 0.24], [0, 1.08 * s + 0.1, 0.34]], [0.055, 0.04, 0.032, 0.036], 5, true);
  g.color('#e2a63a').tube([[0, 1.08 * s + 0.1, 0.36], [0, 1.03 * s + 0.1, 0.56]], [0.022, 0.004], 4);
  return k.done();
}

function scarecrow(): Prop {
  const k = new Kit();
  const { g } = k;
  g.color('#8c6d4d').cyl(0, -0.4, 0, 1.9, 0.035, 0.03, 5);
  bar(g, [-0.75, 1.2, 0], [0.75, 1.24, 0], 0.05, 0.05);
  g.color('#3f5f8f').fxv(0.05).box(0, 1.02, 0, 0.44, 0.56, 0.16).box(-0.42, 1.2, 0, 0.46, 0.2, 0.13).box(0.42, 1.2, 0, 0.46, 0.2, 0.13);
  g.blob(0, 1.5, 0, 0.15, 0.16, 0.15, null, 0, '#efe0bd', '#d2bd92');
  g.color('#d1ab62').fxv(0).cyl(0, 1.58, 0, 0.2, 0.36, 0.02, 10, true, true);
  return k.done();
}

function koinobori(): Prop {
  const k = new Kit();
  const { g } = k;
  g.color('#cfc7b8').cyl(0, -0.4, 0, 8.6, 0.07, 0.045, 6);
  g.color('#e3b83e').blob(0, 8.35, 0, 0.17, 0.17, 0.17, null, 0, '#e3b83e', '#c39327');
  const carps: [string, string, number, number][] = [['#3a3d4e', '#6e7387', 7.5, 2.7], ['#d2493a', '#f0957f', 6.4, 2.3], ['#3f7cb4', '#8fc0de', 5.4, 1.9], ['#5b9a5f', '#a9d08e', 4.5, 1.5]];
  for (const [c, d, y, l] of carps) {
    const first = g.nv;
    const rings = 7;
    const seg = 8;
    const a = hex(c);
    const b = hex(d);
    for (let i = 0; i < rings; i++) {
      const f = i / (rings - 1);
      const rad = l * 0.125 * (f < 0.15 ? 0.85 + f : 1 - (f - 0.15) * 0.62);
      for (let j = 0; j < seg; j++) {
        const an = (j / seg) * TAU;
        const ny = Math.sin(an);
        const nz = Math.cos(an);
        const scale = i % 2 === 0 ? 0 : 0.35;
        const belly = ny < -0.3 ? 1 : 0;
        const mixv = Math.max(scale, belly);
        g.color(i === 0 ? '#f7efdd' : [a[0] + (b[0] - a[0]) * mixv, a[1] + (b[1] - a[1]) * mixv, a[2] + (b[2] - a[2]) * mixv]);
        g.fxv(0.15 + f * 1.1, 0, 0);
        g.vtx(0.12 + f * l, y - f * l * 0.22 + ny * rad, nz * rad * 0.8, 0, ny, nz);
      }
    }
    for (let i = 0; i < rings - 1; i++) {
      for (let j = 0; j < seg; j++) {
        const p = first + i * seg + j;
        const q = first + i * seg + ((j + 1) % seg);
        g.face(p, q, p + seg);
        g.face(q, q + seg, p + seg);
      }
    }
    const tx = 0.12 + l;
    const ty = y - l * 0.22;
    for (const s of [1, -1]) {
      g.color(c).fxv(1, 0, 0);
      const i0 = g.vtx(tx - 0.06, ty, 0.02 * s, 0, 0.3, s);
      g.fxv(1, 0, 0);
      g.vtx(tx + l * 0.2, ty + l * 0.14, 0.02 * s, 0, 0.3, s);
      g.vtx(tx + l * 0.08, ty - 0.02, 0.02 * s, 0, 0.3, s);
      g.vtx(tx + l * 0.18, ty - l * 0.17, 0.02 * s, 0, 0.3, s);
      if (s > 0) {
        g.face(i0, i0 + 2, i0 + 1);
        g.face(i0, i0 + 3, i0 + 2);
      } else {
        g.face(i0, i0 + 1, i0 + 2);
        g.face(i0, i0 + 2, i0 + 3);
      }
      const ex = 0.12 + l * 0.13;
      g.color('#f7efdd').fxv(0.28, 0, 0).push().move(ex, y - 0.02, s * l * 0.1).rotX((s * Math.PI) / 2);
      g.cyl(0, 0, 0, 0.02, l * 0.045, l * 0.045, 9).color('#23243a').cyl(0, 0.02, 0, 0.01, l * 0.022, l * 0.022, 7);
      g.pop();
    }
  }
  return k.done();
}

function frostFan(): Prop {
  const k = new Kit();
  const { g } = k;
  g.color('#c9cbc6').cyl(0, -0.4, 0, 6.6, 0.075, 0.055, 6);
  g.color('#8c9399').push().move(0, 6.2, 0).rotX(0.28).box(0, 0, 0.12, 0.2, 0.22, 0.5);
  g.color('#e9ece6');
  for (let i = 0; i < 3; i++) {
    g.push().rotZ((i / 3) * TAU + 0.4).box(0, 0.44, 0.42, 0.13, 0.78, 0.03);
    g.pop();
  }
  g.pop();
  return k.done();
}

function boat(lanterns: boolean): Prop {
  const k = new Kit();
  const { g } = k;
  const rings: V3[][] = [];
  for (const [z, w, y0, y1] of [[-2.7, 0.04, 0.35, 0.8], [-1.9, 0.42, -0.1, 0.56], [-0.7, 0.62, -0.25, 0.46], [0.8, 0.62, -0.25, 0.46], [2.2, 0.46, -0.15, 0.52]] as const) {
    rings.push([[-w, y1, z], [-w * 0.72, y0, z], [w * 0.72, y0, z], [w, y1, z]]);
  }
  g.color('#8a6246').loft(rings);
  g.color('#b98d63').poly([[-0.5, 0.44, 2.05], [0.5, 0.44, 2.05], [0.56, 0.38, 0.4], [0.5, 0.42, -1.2], [-0.5, 0.42, -1.2], [-0.56, 0.38, 0.4]], true);
  if (lanterns) {
    g.color('#6d4c3a');
    for (const x of [-0.5, 0.5]) for (const z of [-0.9, 1.3]) g.cyl(x, 0.4, z, 1.35, 0.035, 0.035, 5);
    g.color('#a5503c').box(0, 1.8, 0.2, 1.4, 0.09, 2.7);
    for (const x of [-0.6, 0.6]) {
      for (let z = -0.8; z <= 1.3; z += 0.7) {
        g.fxv(0, 1, 0).blob(x, 1.56, z, 0.13, 0.16, 0.13, null, 0, '#ff9a5c', '#ff7a42', 0);
        g.fxv();
      }
    }
    k.glow(0, 1.5, 0.2, 3.4, hex('#ff9048'));
  }
  return k.done();
}

function sailBoat(): Prop {
  const k = new Kit();
  const { g, t } = k;
  g.push().scale(1.7);
  const rings: V3[][] = [];
  for (const [z, w, y0, y1] of [[-2.6, 0.05, 0.35, 0.95], [-1.6, 0.5, -0.1, 0.6], [0, 0.66, -0.25, 0.5], [1.6, 0.6, -0.2, 0.58], [2.4, 0.42, 0.1, 0.8]] as const) {
    rings.push([[-w, y1, z], [-w * 0.7, y0, z], [w * 0.7, y0, z], [w, y1, z]]);
  }
  g.color('#7a5540').loft(rings);
  g.color('#5f4436').cyl(0, 0, 0.1, 5.4, 0.07, 0.05, 6);
  g.pop();
  t.push().scale(1.7);
  // straight-cut sail sewn from narrow cloths
  const cloths = 6;
  for (let i = 0; i < cloths; i++) {
    const x0 = -1.35 + (i * 2.7) / cloths;
    const x1 = x0 + 2.7 / cloths;
    const b = (x: number) => 0.42 * (1 - (x / 1.35) ** 2);
    t.color(i % 2 ? '#fdf6e6' : '#f3e8d2', 0.8).fxv(0.05);
    const a = t.vtx(x0, 1.1, 0.0 - b(x0), 0, 1, 0);
    t.vtx(x1, 1.1, 0.0 - b(x1), 0, 1, 0);
    t.vtx(x1, 5.2, 0.05 - b(x1) * 0.3, 0, 1, 0);
    t.vtx(x0, 5.2, 0.05 - b(x0) * 0.3, 0, 1, 0);
    t.face(a, a + 1, a + 2);
    t.face(a, a + 2, a + 3);
  }
  t.pop();
  return k.done();
}

function rock(r: RNG): Prop {
  const k = new Kit();
  k.g.fxv(0, 0, 1);
  k.g.blob(0, 0.15, 0, range(r, 0.7, 1.2), range(r, 0.5, 0.8), range(r, 0.6, 1), r, 0.24, '#a89a8c', '#6d6a72');
  return k.done();
}

// --- buildings (fronts face +Z) --------------------------------------------------------

const TILE = '#566377';
const TILE_EDGE = '#3c475a';

function latticeFront(g: Geo, x: number, y: number, z: number, w: number, h: number, bars: number, lit = 1) {
  g.color('#ffd592', 0.6).fxv(0, lit, 0).poly([[x - w / 2, y, z], [x + w / 2, y, z], [x + w / 2, y + h, z], [x - w / 2, y + h, z]]);
  g.color('#4d3a34', 0.4).fxv();
  for (let i = 0; i <= bars; i++) g.box(x - w / 2 + (i * w) / bars, y + h / 2, z + 0.03, 0.05, h, 0.05);
  g.box(x, y, z + 0.03, w + 0.08, 0.09, 0.08).box(x, y + h, z + 0.03, w + 0.08, 0.09, 0.08);
}

function machiya(r: RNG, shop: string | null): Prop {
  const k = new Kit();
  const { g } = k;
  const w = range(r, 5.4, 6.6);
  const d = 8;
  const wood = pick(r, ['#6b4d40', '#5a443d', '#7a5a48']);
  const wall = pick(r, ['#e6d6b6', '#d9c6a4', '#efe4cc']);
  const h2 = range(r, 4.7, 5.4);
  g.color(wood).box(0, 1.4, 0, w, 3.2, d);
  g.color(wall).box(0, 3 + (h2 - 3) / 2, -0.35, w - 0.12, h2 - 2.9, d - 0.9);
  const z = d / 2;
  // ground floor: lattice on one side, doorway on the other
  const flip = r() < 0.5 ? 1 : -1;
  latticeFront(g, flip * w * 0.2, 0.75, z + 0.02, w * 0.42, 1.55, 11);
  g.color('#ffdc9c', 0.6).fxv(0, 1, 0).poly([[-flip * w * 0.27 - 0.75, 0, z + 0.02], [-flip * w * 0.27 + 0.75, 0, z + 0.02], [-flip * w * 0.27 + 0.75, 2.15, z + 0.02], [-flip * w * 0.27 - 0.75, 2.15, z + 0.02]]);
  g.color('#4d3a34').fxv().box(-flip * w * 0.27, 1.05, z + 0.05, 0.06, 2.1, 0.05);
  // lower eave
  g.color(TILE).fxv(0, 0, 1);
  g.poly([[-w / 2 - 0.25, 2.55, z + 1.15], [w / 2 + 0.25, 2.55, z + 1.15], [w / 2 + 0.25, 3.12, z - 0.4], [-w / 2 - 0.25, 3.12, z - 0.4]]);
  g.color(TILE_EDGE).fxv();
  g.poly([[-w / 2 - 0.25, 2.43, z + 1.15], [w / 2 + 0.25, 2.43, z + 1.15], [w / 2 + 0.25, 2.55, z + 1.15], [-w / 2 - 0.25, 2.55, z + 1.15]]);
  g.poly([[-w / 2 - 0.25, 2.43, z + 1.15], [-w / 2 - 0.25, 2.95, z - 0.4], [w / 2 + 0.25, 2.95, z - 0.4], [w / 2 + 0.25, 2.43, z + 1.15]]);
  // upper floor with its slatted window
  latticeFront(g, 0, 3.55, z - 0.78, w * 0.66, h2 - 4.0, 15, r() < 0.65 ? 1 : 0);
  g.fxv(0, 0, 1);
  gableRoof(g, h2, w + 0.9, d + 0.9, 1.75, TILE, TILE_EDGE, wall);
  g.fxv();
  if (shop) k.sign(`noren:${shop}`, -flip * w * 0.27, 1.92, z + 0.16, 1.6, 0.8, 0, 0.2, 0.05);
  const lx = -flip * w * 0.27 + flip * 1.25;
  g.fxv(0.05, 1, 0).blob(lx, 1.95, z + 0.55, 0.2, 0.27, 0.2, null, 0, '#ffb070', '#ff8a4a');
  k.glow(lx, 1.95, z + 0.55, 1.6, hex('#ff9a50')).glow(0, 0.05, z + 1.6, 3.1, hex('#b87a40'), true);
  return k.done();
}

function minka(r: RNG): Prop {
  const k = new Kit();
  const { g } = k;
  const w = range(r, 7.6, 9.2);
  const d = 6.2;
  g.color('#8d8a86').fxv(0, 0, 0.6).box(0, 0.05, 0, w + 0.4, 0.5, d + 0.4);
  g.color('#e2d2b0').fxv().box(0, 1.5, 0, w, 2.6, d);
  g.color('#5b453b');
  for (let i = 0; i <= 4; i++) g.box(-w / 2 + (i * w) / 4, 1.5, d / 2 + 0.03, 0.18, 2.6, 0.14);
  g.box(0, 2.72, d / 2 + 0.03, w, 0.16, 0.14).box(0, 1.5, -d / 2, w, 0.2, 0.1);
  for (const x of [-w / 2, w / 2]) g.box(x, 1.5, 0, 0.12, 2.6, 0.2).box(x, 1.7, 0, 0.1, 0.16, d);
  // paper screens
  for (const i of [0, 1, 2, 3]) {
    const x = -w / 2 + (w / 4) * (i + 0.5);
    if (i === 3) {
      g.color('#7a5c4a').fxv().box(x, 1.35, d / 2 + 0.03, w / 4 - 0.2, 2.2, 0.05);
      continue;
    }
    g.color('#ffd894', 0.6).fxv(0, 1, 0).poly([[x - w / 8 + 0.1, 0.55, d / 2 + 0.05], [x + w / 8 - 0.1, 0.55, d / 2 + 0.05], [x + w / 8 - 0.1, 2.55, d / 2 + 0.05], [x - w / 8 + 0.1, 2.55, d / 2 + 0.05]]);
    g.color('#5b453b', 0.3).fxv().box(x, 1.55, d / 2 + 0.07, 0.05, 2, 0.03);
    for (const y of [0.95, 1.45, 1.95]) g.box(x, y, d / 2 + 0.07, w / 4 - 0.2, 0.035, 0.03);
  }
  g.color('#9b7a5e').box(0, 0.42, d / 2 + 0.6, w * 0.76, 0.1, 1.1);
  // thatch
  g.fxv(0, 0, 1);
  hipRoof(g, 2.75, w + 2, d + 2, 3.6, w * 0.52, '#a38a62', '#7e6849', 0.42, 0.44);
  g.color('#6f5a42').box(0, 6.86, 0, w * 0.56, 0.34, 0.62);
  g.fxv();
  for (let i = 0; i < 4; i++) {
    const x = -w * 0.22 + (i * w * 0.44) / 3;
    bar(g, [x, 6.7, 0.42], [x, 7.35, -0.3], 0.12, 0.12);
    bar(g, [x, 6.7, -0.42], [x, 7.35, 0.3], 0.12, 0.12);
  }
  k.glow(-w * 0.12, 1.5, d / 2 + 0.7, 4.2, hex('#ffae5a')).glow(-w * 0.12, 0.06, d / 2 + 2.6, 4.6, hex('#b57a3e'), true);
  return k.done();
}

function teaHouse(): Prop {
  const k = new Kit();
  const { g } = k;
  const w = 9;
  const d = 5.4;
  g.color('#a99a86').box(0, 0.06, 0.4, w + 0.6, 0.2, d + 1.4);
  g.color('#e6d6b2').box(0, 1.5, -d / 2 + 0.1, w, 2.8, 0.2).box(-w / 2 + 0.1, 1.5, -0.4, 0.2, 2.8, d - 0.8).box(w / 2 - 0.1, 1.5, -0.4, 0.2, 2.8, d - 0.8);
  g.color('#b8926c').box(0, 0.45, -0.9, w - 0.4, 0.5, d - 2.2);
  g.color('#c9b37a').box(0, 0.71, -0.9, w - 0.6, 0.04, d - 2.4);
  g.color('#6b4d3c');
  for (const x of [-w / 2 + 0.1, -w / 6, w / 6, w / 2 - 0.1]) g.box(x, 1.5, d / 2 - 0.1, 0.17, 2.8, 0.17);
  g.box(0, 2.72, d / 2 - 0.1, w, 0.2, 0.18);
  g.color('#ffd894', 0.6).fxv(0, 1, 0).poly([[-w * 0.4, 0.8, -d / 2 + 0.23], [w * 0.4, 0.8, -d / 2 + 0.23], [w * 0.4, 2.4, -d / 2 + 0.23], [-w * 0.4, 2.4, -d / 2 + 0.23]]);
  g.color('#6b4d3c', 0.4).fxv();
  for (let i = 0; i <= 8; i++) g.box(-w * 0.4 + (i * w * 0.8) / 8, 1.6, -d / 2 + 0.26, 0.05, 1.6, 0.04);
  g.box(0, 1.6, -d / 2 + 0.26, w * 0.8, 0.05, 0.04);
  // kettle on the counter
  g.color('#3c3a42').blob(2.4, 0.95, -0.2, 0.24, 0.2, 0.24, null, 0, '#4b4954', '#2e2c36').box(2.4, 1.2, -0.2, 0.03, 0.18, 0.3);
  g.fxv(0, 0, 1);
  hipRoof(g, 2.8, w + 1.9, d + 2.2, 3.0, w * 0.55, '#b0935f', '#87694a', 0.4, 0.44);
  g.color('#7a5f43').box(0, 6.24, 0, w * 0.6, 0.3, 0.55);
  g.fxv();
  k.sign('noren:soba', -w / 3, 2.32, d / 2 + 0.02, 2.2, 0.7, 0, 0.2, 0.05);
  k.glow(0, 1.7, 0.6, 3.6, hex('#ffb45e'));
  return k.done();
}

function stallProp(key: string, cloth: string, cloth2: string): Prop {
  const k = new Kit();
  const { g } = k;
  const w = 3.2;
  g.color('#8c6a52').box(0, 0.45, 0.35, w, 0.9, 0.7);
  g.color('#f1e4c6').box(0, 0.93, 0.35, w + 0.1, 0.07, 0.85);
  for (const x of [-w / 2 + 0.05, w / 2 - 0.05]) for (const z of [-0.8, 0.75]) g.color('#7a5a45').box(x, 1.2, z, 0.08, 2.4, 0.08);
  g.color('#ffe0a0').fxv(0, 1, 0).poly([[-w / 2 + 0.1, 0.95, -0.78], [w / 2 - 0.1, 0.95, -0.78], [w / 2 - 0.1, 2.2, -0.78], [-w / 2 + 0.1, 2.2, -0.78]]);
  g.fxv();
  // striped awning
  const n = 8;
  for (let i = 0; i < n; i++) {
    const x0 = -w / 2 - 0.2 + (i * (w + 0.4)) / n;
    const x1 = x0 + (w + 0.4) / n;
    g.color(i % 2 ? cloth : cloth2).fxv(0.03, 0.25, 0);
    g.poly([[x0, 2.3, 1.15], [x1, 2.3, 1.15], [x1, 2.85, -0.95], [x0, 2.85, -0.95]]);
    g.poly([[x0, 2.02, 1.17], [x1, 2.02, 1.17], [x1, 2.3, 1.15], [x0, 2.3, 1.15]]);
  }
  g.color('#54423a').fxv().poly([[-w / 2 - 0.2, 2.28, 1.13], [-w / 2 - 0.2, 2.83, -0.95], [w / 2 + 0.2, 2.83, -0.95], [w / 2 + 0.2, 2.28, 1.13]]);
  k.sign(`stall:${key}`, 0, 1.78, 1.18, 2.5, 0.52, 0, 0.8);
  // wares
  const r = rngFrom(key.length * 91);
  for (let i = 0; i < 9; i++) {
    const c = pick(r, ['#d2402c', '#f0b03c', '#f4ead0', '#e98a9a', '#7fb06a']);
    g.fxv(0, 0.4, 0).blob(-1.3 + i * 0.32, 1.05, 0.4 + r() * 0.2, 0.1, 0.1, 0.1, null, 0, c, c, 0);
  }
  k.glow(0, 1.8, 0.5, 3.6, hex('#ffb25a')).glow(0, 0.05, 1.7, 4.4, hex('#e0924a'), true);
  return k.done();
}

function shrine(): Prop {
  const k = new Kit();
  const { g } = k;
  g.color('#a3a29a').fxv(0, 0, 1).box(0, 0.3, 0, 7, 0.8, 6);
  for (let i = 0; i < 3; i++) g.box(0, 0.12 + i * 0.2, 3.9 - i * 0.35, 2.4, 0.24, 0.5);
  g.fxv().color(VERMILION);
  for (const x of [-2.5, -0.9, 0.9, 2.5]) g.cyl(x, 0.7, 2.2, 2.5, 0.13, 0.13, 7, false);
  g.color('#f1e6cd').box(0, 1.9, -0.2, 5.2, 2.5, 3.8);
  g.color(VERMILION).box(0, 3.1, 1.74, 5.4, 0.2, 0.14).box(0, 0.8, 1.74, 5.4, 0.16, 0.14);
  latticeFront(g, 0, 0.95, 1.75, 2.2, 2.0, 9);
  g.fxv(0, 0, 1);
  hipRoof(g, 3.2, 7.6, 7, 2.6, 3.6, '#5c6f66', '#42524c', 0.18, 0.36);
  g.color('#42524c').box(0, 6.0, 0, 3.9, 0.3, 0.42);
  g.fxv().color('#d9b85a').box(0, 2.95, 2.36, 1.8, 0.14, 0.14);
  k.glow(0, 1.9, 2.4, 3.6);
  return k.done();
}

function pagoda(): Prop {
  const k = new Kit();
  const { g } = k;
  g.color('#a3a29a').box(0, 0.4, 0, 9, 1, 9);
  let y = 0.9;
  for (let i = 0; i < 5; i++) {
    const w = 5.6 - i * 0.55;
    const h = i === 0 ? 3 : 2.3;
    g.color('#8a4a3c').box(0, y + h / 2, 0, w, h, w);
    g.color('#f0e2c6').box(0, y + h * 0.55, 0, w * 0.86, h * 0.5, w + 0.04).box(0, y + h * 0.55, 0, w + 0.04, h * 0.5, w * 0.86);
    g.color('#6b382f').box(0, y + h * 0.55, 0, w * 0.26, h * 0.62, w + 0.1).box(0, y + h * 0.55, 0, w + 0.1, h * 0.62, w * 0.26);
    g.color('#9a5443').box(0, y + 0.12, 0, w + 0.9, 0.14, w + 0.9);
    y += h;
    g.fxv(0, 0, 1);
    hipRoof(g, y - 0.1, w + 3.2, w + 3.2, 1.5, 0.4, '#4a5570', '#343d56', 0.16, 0.3);
    g.fxv();
    y += 0.95;
  }
  g.color('#8f7a4a').cyl(0, y + 0.4, 0, 4.6, 0.1, 0.05, 6);
  for (let i = 0; i < 6; i++) g.cyl(0, y + 1.3 + i * 0.42, 0, 0.09, 0.42 - i * 0.03, 0.42 - i * 0.03, 10, true, true);
  g.blob(0, y + 5.1, 0, 0.16, 0.22, 0.16, null, 0, '#c9a94f', '#8f7a4a', 0);
  k.glow(0, 2.6, 3.4, 5, hex('#ff9a58'));
  return k.done();
}

function kura(): Prop {
  const k = new Kit();
  const { g } = k;
  g.color('#4b5162').box(0, 0.7, 0, 5, 1.5, 6.4);
  g.color('#f3ecdc').box(0, 3, 0, 4.9, 3.2, 6.3);
  g.color('#4b5162').box(0, 3.3, 3.17, 1, 1.1, 0.08);
  g.fxv(0, 0, 1);
  gableRoof(g, 4.6, 5.8, 7.2, 1.5, TILE, TILE_EDGE, '#f3ecdc');
  return k.done();
}

/** A distant roof for filling out a town. */
function farHouse(r: RNG): Prop {
  const k = new Kit();
  const { g } = k;
  const w = range(r, 6, 9);
  g.color(pick(r, ['#d9c8a6', '#c7b190', '#a98d73', '#ece0c8'])).box(0, 1.5, 0, w, 3.4, 6);
  g.color('#ffd592', 0.5).fxv(0, 1, 0).box(-w * 0.2, 1.6, 3.01, w * 0.24, 1.1, 0.04).box(w * 0.22, 1.6, 3.01, w * 0.2, 1.1, 0.04);
  g.fxv(0, 0, 1);
  gableRoof(g, 3.1, w + 1, 7, 1.7, pick(r, [TILE, '#6f7688', '#7d6a66']), TILE_EDGE, '#c7b190');
  return k.done();
}

// --- library --------------------------------------------------------------------------

export type PropName = keyof ReturnType<typeof make>;
export type Library = Record<PropName, Prop[]>;

function make() {
  const r = rngFrom(20260);
  const many = (n: number, fn: (i: number) => Prop) => Array.from({ length: n }, (_, i) => fn(i));
  const reds: [string, string][] = [['#d2452f', '#8f2c2c'], ['#e4803a', '#a84a2c'], ['#e0a83f', '#a8702f'], ['#b93636', '#782633'], ['#ea9a44', '#b5562f']];
  const pinks: [string, string][] = [['#fad4da', '#e8a9ba'], ['#fdeae6', '#efbfca'], ['#f6bfca', '#dc96aa']];
  return {
    sakura: many(5, (i) => sakura(r, ...pinks[i % 3])),
    maple: many(8, (i) => maple(r, ...reds[i % 5])),
    pine: many(3, () => pine(r, 0.4)),
    pineSea: many(3, () => pine(r, 1.0)),
    cedar: many(3, () => cedar(r, 1.6)),
    cedarTall: many(4, () => cedar(r, 5.2)),
    broad: many(4, (i) => broad(r, ...([['#86b35c', '#4a7a48'], ['#9cc06a', '#5b8a4c'], ['#6fa05a', '#3d6b47'], ['#a9c472', '#6b9150']] as [string, string][])[i])),
    mikan: many(3, () => broad(r, '#6d9a4e', '#3c6640', '#f09a32')),
    bamboo: many(8, () => bamboo(r)),
    willow: many(3, () => willow(r)),
    ume: many(4, (i) => ume(r, ...([['#fdf3ee', '#e0b7bd'], ['#f29fb3', '#c2607f']] as [string, string][])[i % 2])),
    bush: many(3, () => bush(r, '#8bb562', '#4d7c4a')),
    bushRed: many(3, (i) => bush(r, ...reds[i % 5])),
    bushDark: many(4, () => bush(r, '#6f9c6c', '#365c49')),
    hydrangea: many(4, (i) => hydrangea(r, [['#7e97e2', '#9fb4ee'], ['#a585d6', '#c3a5e6'], ['#dd9bc6', '#eebbd8'], ['#8fb7ea', '#b79be0']][i])),
    grass: many(4, () => grass(r, '#6a9450', '#b4cf74')),
    grassGold: many(3, () => grass(r, '#8f8a48', '#d8c274', 0.6)),
    grassDark: many(3, () => grass(r, '#4f7a4c', '#8fb06a', 0.55)),
    grassSnow: many(2, () => grass(r, '#8b8f94', '#cfd6e2', 0.4)),
    susuki: many(4, () => susuki(r)),
    nanohana: many(4, () => blossoms(r, ['#f4d03f', '#f7de6a', '#eabf2f'], '#7ea04c', 0.62, 15, 0.1)),
    wildflower: many(3, () => blossoms(r, ['#fbf4e6', '#e99ab0', '#b79be0'], '#7ea04c', 0.34, 9, 0.06)),
    higanbana: many(3, () => blossoms(r, ['#d2342a', '#e2503a'], '#6f8a4a', 0.5, 9, 0.12)),
    rice: many(4, () => rice(r)),
    torii: many(1, () => torii(4.4, 5)),
    toriiRoad: many(1, () => torii(9.2, 6.7)),
    toriiLake: many(1, () => torii(8.5, 10)),
    stoneLantern: many(1, () => stoneLantern()),
    jizo: many(1, () => jizo(false)),
    jizoHat: many(1, () => jizo(true)),
    pole: many(1, () => utilityPole(false)),
    poleLamp: many(1, () => utilityPole(true)),
    streetLamp: many(1, () => streetLamp()),
    vendingRed: many(1, () => vending('#c23a28')),
    vendingWhite: many(1, () => vending('#ece7da')),
    postBox: many(1, () => postBox()),
    mirror: many(1, () => curveMirror()),
    busStop: many(1, () => busStop()),
    parasol: many(1, () => parasolBench()),
    noboriCha: many(1, () => nobori('cha')),
    noboriTororo: many(1, () => nobori('tororo')),
    noboriMatsuri: many(1, () => nobori('matsuri', 0.5)),
    noboriEbi: many(1, () => nobori('ebi')),
    noboriMikan: many(1, () => nobori('mikan')),
    post: STATIONS.map((s) => stationPost(s.id)),
    guide: STATIONS.map((s) => guideSign(s.id)),
    route: many(1, () => routeSign()),
    lanternRed: many(1, () => paperLantern('#ff7a4c', 'lantern:matsuri')),
    lanternPale: many(1, () => paperLantern('#ffd89a', 'lantern:shinto')),
    lanternSmall: many(1, () => paperLantern('#ff8a52', null, 0.19)),
    person: many(12, () => person(r)),
    egret: many(3, () => egret(r)),
    scarecrow: many(1, () => scarecrow()),
    koinobori: many(1, () => koinobori()),
    frostFan: many(1, () => frostFan()),
    boat: many(1, () => boat(false)),
    lanternBoat: many(1, () => boat(true)),
    sailBoat: many(1, () => sailBoat()),
    rock: many(4, () => rock(r)),
    machiya: many(6, () => machiya(r, null)),
    machiyaShop: (['soba', 'sake', 'yado', 'kashi', 'yu'] as const).map((s) => machiya(r, s)),
    minka: many(3, () => minka(r)),
    teaHouse: many(1, () => teaHouse()),
    stall: [stallProp('takoyaki', '#c93b2c', '#f6ecd6'), stallProp('ringo', '#f6ecd6', '#e79a3a'), stallProp('kingyo', '#2f6f9f', '#f6ecd6'), stallProp('kori', '#7fb2c4', '#f6ecd6'), stallProp('yakisoba', '#d98a2e', '#f6ecd6')],
    shrine: many(1, () => shrine()),
    pagoda: many(1, () => pagoda()),
    kura: many(1, () => kura()),
    farHouse: many(5, () => farHouse(r)),
  };
}

let lib: Library | null = null;
export const library = (): Library => (lib ??= make());
