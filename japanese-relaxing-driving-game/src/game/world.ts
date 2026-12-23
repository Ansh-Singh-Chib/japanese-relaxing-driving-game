import * as THREE from 'three';
import { Geo, toGeometry, type V3 } from './geo';
import { library, type Glow, type Library, type PropName } from './props';
import {
  asphaltColor, BRIDGES, CROSSING_AT, CROSSING_LEG, EDGE, groundColor, groundY, leftEdge, LEG, legIndex, padAt,
  roadPoint, roadY, snowAt, stationOf, stopAt, weightOf, type Pose,
} from './road';
import { glowMaterial, printMaterial } from './shaders';
import { COUNT } from './stations';
import { clamp, hex, lerp, mod, noise1, noise2, range, rngFrom, smooth, type RGB, type RNG } from './util';

export const CHUNK = 60;
const AHEAD = 10;
const BEHIND = 3;

/** Lateral sampling of the ground, tight near the asphalt and loose further out. */
const OFFS = [0, 0.5, 1.4, 2.6, 4.2, 6.2, 8.6, 11.4, 14.6, 18.6, 24, 31, 40, 52, 67, 86, 112, 147];
const ROWS = 20;

interface Place {
  /** road: front to the road. back: front to the oncoming driver. */
  face?: 'road' | 'back' | 'along';
  rot?: number;
  scale?: number;
  sy?: number;
  dy?: number;
  y?: number;
  v?: number;
  mist?: number;
  tint?: RGB;
  tintAmt?: number;
}

const solid = new Geo(60000);
const thin = new Geo(30000);
const signs = new Geo(400, true);

class Builder {
  readonly s0: number;
  readonly s1: number;
  readonly mid: number;
  readonly leg: number;
  readonly r: RNG;
  readonly ox: number;
  readonly oz: number;
  readonly snow: number;
  glows: Glow[] = [];
  private p: Pose = { x: 0, y: 0, z: 0, h: 0 };

  constructor(readonly index: number, private lib: Library) {
    this.s0 = index * CHUNK;
    this.s1 = this.s0 + CHUNK;
    this.mid = this.s0 + CHUNK / 2;
    this.leg = legIndex(this.mid);
    this.r = rngFrom(index * 7919 + 101);
    const o = roadPoint(this.s0, 0);
    this.ox = o.x;
    this.oz = o.z;
    this.snow = snowAt(this.mid);
    solid.reset();
    thin.reset();
    signs.reset();
  }

  /** Metres into the current leg. */
  local(s: number) {
    return s - this.leg * LEG;
  }

  at(s: number, u: number, y: number): V3 {
    roadPoint(s, u, this.p);
    return [this.p.x - this.ox, y, this.p.z - this.oz];
  }

  /** True where loose scenery may stand. */
  open(s: number, u: number) {
    const e = u < 0 ? leftEdge(s) : EDGE;
    if (Math.abs(u) < e + 0.5) return false;
    if (padAt(s, u) > 0.02) return false;
    const l = s - legIndex(s) * LEG;
    if (stationOf(s) === CROSSING_LEG && Math.abs(l - CROSSING_AT) < 6) return false;
    return groundY(s, u) > 0.12;
  }

  put(name: PropName, s: number, u: number, o: Place = {}) {
    const list = this.lib[name];
    const prop = list[o.v !== undefined ? o.v % list.length : Math.floor(this.r() * list.length)];
    const p = roadPoint(s, u, this.p);
    const y = (o.y ?? groundY(s, u)) + (o.dy ?? 0);
    let ry = o.rot ?? 0;
    if (o.face === 'road') ry += p.h + (u < 0 ? Math.PI / 2 : -Math.PI / 2);
    else if (o.face === 'back') ry += p.h;
    else if (o.face === 'along') ry += p.h + Math.PI / 2;
    else if (o.rot === undefined) ry = this.r() * Math.PI * 2;
    const x = p.x - this.ox;
    const z = p.z - this.oz;
    const k = o.scale ?? 1;
    const mist = o.mist ?? smooth(100, 146, Math.abs(u));
    const opts = { snow: snowAt(s), mist, sy: o.sy, tint: o.tint, tintAmt: o.tintAmt };
    solid.stamp(prop.solid, x, y, z, ry, k, opts);
    if (prop.thin) thin.stamp(prop.thin, x, y, z, ry, k, opts);
    if (prop.signs) signs.stamp(prop.signs, x, y, z, ry, k, opts);
    if (mist < 0.8) {
      const c = Math.cos(ry) * k;
      const d = Math.sin(ry) * k;
      for (const g of prop.glows) {
        this.glows.push({ x: x + g.x * c + g.z * d, y: y + g.y * k * (o.sy ?? 1), z: z - g.x * d + g.z * c, size: g.size * k, c: g.c, flat: g.flat });
      }
    }
  }

  /** Scatters n props, skipping ground that is not clear. */
  scatter(name: PropName, n: number, u0: number, u1: number, o: Place & { near?: number; s0?: number; s1?: number; smin?: number; smax?: number } = {}) {
    const count = Math.floor(n + this.r());
    for (let i = 0; i < count; i++) {
      const s = range(this.r, o.s0 ?? this.s0, o.s1 ?? this.s1);
      const f = o.near ? this.r() ** o.near : this.r();
      const u = lerp(u0, u1, f);
      if (!this.open(s, u)) continue;
      const { near: _n, s0: _a, s1: _b, smin, smax, ...place } = o;
      this.put(name, s, u, { ...place, scale: (place.scale ?? 1) * range(this.r, smin ?? 0.85, smax ?? 1.2) });
    }
  }

  both(name: PropName, n: number, u0: number, u1: number, o: Parameters<Builder['scatter']>[4] = {}) {
    this.scatter(name, n / 2, -u0, -u1, o);
    this.scatter(name, n / 2, u0, u1, o);
  }

  /**
   * Extrudes a profile along the road. Points are [lateral offset, height] going
   * clockwise when seen looking down the road.
   */
  strip(
    sa: number, sb: number, step: number, base: (s: number) => [number, number], prof: [number, number][],
    colors: (string | RGB)[], o: { ink?: number; fx?: [number, number, number, number]; caps?: boolean; target?: Geo } = {},
  ) {
    const g = o.target ?? solid;
    const n = Math.max(1, Math.round((sb - sa) / step));
    const fx = o.fx ?? [0, 0, 0, 0];
    let prev: V3[] | null = null;
    for (let i = 0; i <= n; i++) {
      const s = sa + ((sb - sa) * i) / n;
      const [u, y] = base(s);
      const row = prof.map(([du, dy]) => this.at(s, u + du, y + dy));
      if (prev) {
        for (let j = 0; j < prof.length - 1; j++) {
          g.color(colors[j % colors.length], o.ink ?? 1).fxv(...fx);
          g.poly([prev[j], prev[j + 1], row[j + 1], row[j]]);
        }
      }
      if (o.caps && (i === 0 || i === n)) {
        g.color(colors[0], o.ink ?? 1).fxv(...fx);
        g.poly(i === 0 ? row.slice().reverse() : row.slice());
      }
      prev = row;
    }
  }

  slab(sa: number, sb: number, ua: number, ub: number, top: number, bottom: number, color: string | RGB, side: string | RGB, step = 6) {
    this.strip(sa, sb, step, () => [0, 0], [[ua, bottom], [ua, top], [ub, top], [ub, bottom]], [side, color, side], { caps: true, fx: [0, 0, 1 * this.snow, 0] });
  }

  bar(a: V3, b: V3, w: number, h: number, color: string | RGB, ink = 1, sway = 0) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l = Math.hypot(d[0], d[1], d[2]);
    const flat = Math.hypot(d[0], d[2]);
    solid.color(color, ink).fxv(sway, 0, 0);
    solid.push().move(a[0], a[1], a[2]).rotY(flat < 1e-5 ? 0 : Math.atan2(d[0], d[2])).rotX(-Math.atan2(d[1], flat)).box(0, 0, l / 2, w, h, l);
    solid.pop();
  }

  wire(a: V3, b: V3, sag: number, n = 6, color = '#3b3a47', w = 0.032) {
    let prev = a;
    for (let i = 1; i <= n; i++) {
      const f = i / n;
      const q: V3 = [lerp(a[0], b[0], f), lerp(a[1], b[1], f) - sag * 4 * f * (1 - f), lerp(a[2], b[2], f)];
      this.bar(prev, q, w, w, color, 0.25);
      prev = q;
    }
  }

  /** Lanterns strung along a sagging cord. */
  lanterns(a: V3, b: V3, n: number, sag: number, names: PropName[], ry: number, scale = 1) {
    this.wire(a, b, sag, 7, '#3b3a47', 0.03);
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n;
      const prop = this.lib[names[i % names.length]][0];
      const x = lerp(a[0], b[0], f);
      const y = lerp(a[1], b[1], f) - sag * 4 * f * (1 - f) - 0.34 * scale;
      const z = lerp(a[2], b[2], f);
      solid.stamp(prop.solid, x, y, z, ry, scale);
      if (prop.signs) signs.stamp(prop.signs, x, y, z, ry, scale);
      for (const g of prop.glows) this.glows.push({ ...g, x, y, z, size: g.size * scale });
    }
  }
}

// --- ground and asphalt -------------------------------------------------------------

type Speck = [RGB, number];
const PETAL = hex('#f6c3cf');
const SPECKS: ((u: number, a: number) => Speck)[] = [
  (_u, a) => (a < 8 ? [PETAL, 0.34 * (1 - smooth(4, 9, a))] : [hex('#f2d043'), 0.24 * smooth(7, 10, a) * (1 - smooth(15, 22, a))]),
  (u, a) => [hex(u > 0 ? '#d9582f' : '#e2a041'), u > 0 ? 0.3 * (1 - smooth(20, 60, a)) : 0.1],
  (_u, a) => [hex('#a9c07a'), 0.12 * (1 - smooth(20, 50, a))],
  (_u, a) => [hex('#fbf4e0'), 0.09 * (1 - smooth(6, 9, a))],
  () => [hex('#ffffff'), 0],
  (_u, a) => [hex('#f0c35a'), 0.09 * (1 - smooth(20, 60, a))],
  (_u, a) => [hex('#fdf0f0'), 0.13 * (1 - smooth(8, 26, a))],
  () => [hex('#ffb070'), 0],
  (_u, a) => [hex('#c9b878'), 0.3 * smooth(4, 6, a) * (1 - smooth(30, 60, a))],
  (_u, a) => [PETAL, 0.24 * (1 - smooth(6, 16, a))],
];
const ROAD_SPECKS: [RGB, number, number][] = [
  [PETAL, 0.03, 0.26], [hex('#d9682f'), 0.02, 0.15], [hex('#a08a5c'), 0.02, 0.1], [PETAL, 0, 0], [PETAL, 0, 0],
  [hex('#c9a25a'), 0, 0.04], [hex('#fbe6ea'), 0.01, 0.1], [PETAL, 0, 0], [hex('#9bb064'), 0.01, 0.09], [PETAL, 0.03, 0.26],
];

function speckAt(s: number, u: number): Speck {
  const k = stationOf(s);
  const w = weightOf(k, s);
  const [c, d] = SPECKS[k](u, Math.abs(u));
  return [c, d * smooth(0.45, 1, w)];
}

interface GroundData {
  pos: number[];
  nor: number[];
  col: number[];
  fx: number[];
  speck: number[];
  rd: number[];
  idx: number[];
}
const empty = (): GroundData => ({ pos: [], nor: [], col: [], fx: [], speck: [], rd: [], idx: [] });

function groundGeometry(d: GroundData) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(d.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(d.nor, 3));
  g.setAttribute('aCol', new THREE.BufferAttribute(new Uint8Array(d.col), 4, true));
  g.setAttribute('aFx', new THREE.BufferAttribute(new Uint8Array(d.fx), 4, true));
  g.setAttribute('aSpeck', new THREE.BufferAttribute(new Uint8Array(d.speck), 4, true));
  g.setAttribute('aRd', new THREE.Float32BufferAttribute(d.rd, 2));
  g.setIndex(d.idx);
  g.computeBoundingSphere();
  return g;
}

function buildGround(b: Builder) {
  const land = empty();
  const road = empty();
  const p: Pose = { x: 0, y: 0, z: 0, h: 0 };
  const cols = OFFS.length;

  for (const side of [-1, 1]) {
    const base = land.pos.length / 3;
    for (let i = 0; i <= ROWS; i++) {
      const s = b.s0 + (i * CHUNK) / ROWS;
      const ry = roadY(s);
      const ry2 = roadY(s + 1);
      const e = side < 0 ? leftEdge(s) : EDGE;
      const snow = snowAt(s);
      for (let j = 0; j < cols; j++) {
        const u = side * (e + OFFS[j]);
        const y = groundY(s, u, ry);
        const dyu = groundY(s, u + 0.5, ry) - (j === 0 && side > 0 ? y : groundY(s, u - 0.5, ry));
        const dys = groundY(s + 1, u, ry2) - y;
        roadPoint(s, u, p);
        const cu = Math.cos(p.h);
        const su = Math.sin(p.h);
        const gu = j === 0 ? 0 : dyu;
        // normal = up - slope along each road axis
        const nx = -gu * cu + dys * su;
        const nz = gu * su + dys * cu;
        const l = Math.hypot(nx, 1, nz);
        land.pos.push(p.x - b.ox, y, p.z - b.oz);
        land.nor.push(nx / l, 1 / l, nz / l);
        const c = groundColor(s, u, y, Math.hypot(gu, dys));
        land.col.push(c[0], c[1], c[2], 200);
        const a = Math.abs(u);
        land.fx.push(0, 0, snow * 255, 255 * smooth(98, 146, a));
        const [sc, sd] = speckAt(s, u);
        land.speck.push(sc[0], sc[1], sc[2], y > 0.3 ? sd * 255 : 0);
        land.rd.push(u, s - b.s0);
      }
    }
    for (let i = 0; i < ROWS; i++) {
      for (let j = 0; j < cols - 1; j++) {
        const a = base + i * cols + j;
        const c = a + cols;
        if (side > 0) land.idx.push(a, a + 1, c, a + 1, c + 1, c);
        else land.idx.push(a, c, a + 1, a + 1, c, c + 1);
      }
    }
  }

  const across = [-1, -0.62, -0.5, -0.25, 0, 0.25, 0.5, 1];
  for (let i = 0; i <= ROWS; i++) {
    const s = b.s0 + (i * CHUNK) / ROWS;
    const ry = roadY(s);
    const slope = roadY(s + 1) - ry;
    const c = asphaltColor(s);
    const e = leftEdge(s);
    const k = stationOf(s);
    const [sc, sMid, sEdge] = ROAD_SPECKS[k];
    const sw = smooth(0.45, 1, weightOf(k, s));
    const stone = weightOf(9, s);
    const snow = snowAt(s);
    for (const f of across) {
      const u = f === -1 ? -e : f * EDGE;
      roadPoint(s, u, p);
      const nx = slope * Math.sin(p.h);
      const nz = slope * Math.cos(p.h);
      const l = Math.hypot(nx, 1, nz);
      road.pos.push(p.x - b.ox, ry, p.z - b.oz);
      road.nor.push(nx / l, 1 / l, nz / l);
      road.col.push(c[0], c[1], c[2], 200);
      road.fx.push(stone * 255, 0, snow * 255, 0);
      road.speck.push(sc[0], sc[1], sc[2], 255 * sw * lerp(sMid, sEdge, smooth(0.55, 1, Math.abs(f))));
      road.rd.push(u, s - b.s0);
    }
  }
  const w = across.length;
  for (let i = 0; i < ROWS; i++) {
    for (let j = 0; j < w - 1; j++) {
      const a = i * w + j;
      road.idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
    }
  }
  return { land: groundGeometry(land), road: groundGeometry(road) };
}

// --- repeated roadside structures -------------------------------------------------------

function poles(b: Builder, u: number, lamp: boolean) {
  const lift = [0.95, 0.45, -0.45, -0.95];
  for (let s = b.s0; s < b.s1; s += 30) {
    const y0 = groundY(s, u);
    b.put(lamp ? 'poleLamp' : 'pole', s, u, { face: 'back', y: y0 });
    const y1 = groundY(s + 30, u);
    for (const d of lift) b.wire(b.at(s, u + d, y0 + 7.98), b.at(s + 30, u + d, y1 + 7.98), 0.55);
    b.wire(b.at(s, u + 0.2, y0 + 6.5), b.at(s + 30, u + 0.2, y1 + 6.5), 0.7, 6, '#3b3a47', 0.045);
  }
}

function guardRail(b: Builder, u: number) {
  const runs: [number, number][] = [];
  let from: number | null = null;
  for (let s = b.s0; s <= b.s1; s += 3) {
    const ok = Math.abs(s - stopAt(b.leg)) > 30 && groundY(s, u) > 1;
    if (ok && from === null) from = s;
    if ((!ok || s >= b.s1) && from !== null) {
      if (s - from > 5) runs.push([from, ok ? s : s - 3]);
      from = null;
    }
  }
  for (const [a, z] of runs) {
    b.strip(a, z, 3, (s) => [u, roadY(s)], [[-0.05, 0.42], [-0.05, 0.56], [-0.01, 0.6], [-0.05, 0.64], [-0.05, 0.78], [0.05, 0.78], [0.05, 0.64], [0.09, 0.6], [0.05, 0.56], [0.05, 0.42]], ['#f3eee2']);
    for (let s = a; s < z; s += 4) b.bar(b.at(s, u - 0.08, roadY(s) - 0.7), b.at(s, u - 0.08, roadY(s) + 0.72), 0.1, 0.1, '#d6d0c2');
  }
}

function bridge(b: Builder) {
  const spec = BRIDGES[mod(b.leg, COUNT)];
  if (!spec) return;
  const c = b.leg * LEG + spec.at;
  if (c < b.s0 || c >= b.s1) return;
  const red = mod(b.leg, COUNT) === 0;
  const post = red ? '#cf452c' : '#8a6248';
  const rail = red ? '#d9543a' : '#9b7155';
  const cap = red ? '#e3bd58' : '#5d7a72';
  const a = c - spec.half - 4;
  const z = c + spec.half + 4;
  for (const side of [-1, 1]) {
    const u = side * (EDGE + 0.3);
    const cap2: [number, number][] = [[-0.26, -0.75], [-0.26, 0.2], [0.26, 0.2], [0.26, -0.75]];
    b.strip(a, z, 2, (s) => [u, roadY(s)], cap2, [post], { caps: true });
    for (const [h, t] of [[1.02, 0.09], [0.62, 0.06]] as const) {
      b.strip(a, z, 2, (s) => [u, roadY(s) + h], [[-t, -t], [-t, t], [t, t], [t, -t], [-t, -t]], [rail]);
    }
    const n = Math.round((z - a) / 3.3);
    for (let i = 0; i <= n; i++) {
      const s = lerp(a, z, i / n);
      const y = roadY(s);
      const [x, , w] = b.at(s, u, 0);
      const big = i % 3 === 0;
      solid.color(post).fxv().cyl(x, y + 0.1, w, big ? 1.22 : 0.98, big ? 0.16 : 0.09, big ? 0.16 : 0.09, 8);
      if (big) solid.color(cap).cyl(x, y + 1.32, w, 0.1, 0.2, 0.18, 8).blob(x, y + 1.55, w, 0.16, 0.2, 0.16, null, 0, cap, cap, 1).cyl(x, y + 1.7, w, 0.16, 0.06, 0.01, 6, false);
    }
  }
  b.strip(a, z, 2, (s) => [0, roadY(s)], [[3.5, -0.5], [-3.5, -0.5]], ['#6b4a3b']);
  for (let s = c - spec.half + 3; s <= c + spec.half - 2.9; s += Math.max(6, (spec.half * 2 - 6) / 5)) {
    for (const u of [-2.7, 0, 2.7]) {
      const [x, , w] = b.at(s, u, 0);
      solid.color(red ? '#a83a28' : '#6b4a3b').fxv().cyl(x, -2, w, roadY(s) + 1.5, 0.24, 0.24, 8, false);
    }
    b.bar(b.at(s, -3.8, roadY(s) - 0.62), b.at(s, 3.8, roadY(s) - 0.62), 0.32, 0.32, red ? '#a83a28' : '#6b4a3b');
  }
  // abutments
  for (const e of [c - spec.half - 3.4, c + spec.half + 3.4]) {
    b.slab(e - 2.6, e + 2.6, -4.1, 4.1, roadY(e) - 0.22, -1.8, '#a09a92', '#a09a92', 5);
  }
}

// --- scenery, station by station ------------------------------------------------------------

function nihonbashi(b: Builder, w: number) {
  const { r } = b;
  for (let s = b.s0 + 3; s < b.s1; s += 11.5) {
    if (r() > w) continue;
    const t = s + range(r, -2, 2);
    if (b.open(t, -7.6)) b.put('sakura', t, -range(r, 7.2, 8.4), { scale: range(r, 1.0, 1.25) });
    if (b.open(t + 5, 8)) b.put('sakura', t + 5, range(r, 7.6, 8.8), { scale: range(r, 0.95, 1.2) });
  }
  b.scatter('nanohana', 34 * w, -8.2, -13.5, { smin: 0.9, smax: 1.5 });
  b.scatter('nanohana', 34 * w, 9, 15, { smin: 0.9, smax: 1.5 });
  b.both('grass', 90 * w, 3.7, 8.2, { near: 1.5 });
  b.scatter('grass', 26 * w, 14, 30);
  if (w > 0.5) {
    for (let s = b.s0 + 4; s < b.s1; s += 8.4) {
      if (!b.open(s - 5, 27) || !b.open(s + 5, 27)) continue;
      b.put(r() < 0.35 ? 'machiyaShop' : 'machiya', s, 25.5 + range(r, -0.6, 0.6), { face: 'road' });
      if (r() < 0.75) b.put('farHouse', s + range(r, -2, 2), 43 + range(r, -2, 2), { face: 'road', scale: 1.1 });
      if (r() < 0.6) b.put('farHouse', s, 66 + range(r, -4, 4), { face: 'road', scale: 1.25 });
      if (r() < 0.5) b.put('farHouse', s, 94 + range(r, -6, 6), { face: 'road', scale: 1.4 });
    }
    b.scatter('kura', 0.5, 56, 60, { face: 'road' });
    if (b.open(b.mid, -40) || groundY(b.mid, -40) < 0) b.put(r() < 0.5 ? 'boat' : 'sailBoat', b.mid + range(r, -20, 20), -range(r, 30, 72), { y: 0, face: 'back', rot: range(r, -0.5, 0.5) });
  }
  b.scatter('broad', 5 * w, -114, -132, { scale: 1.5 });
  b.scatter('sakura', 3 * w, -112, -124, { scale: 1.3 });
  b.scatter('farHouse', 4 * w, -118, -136, { face: 'road', scale: 1.4 });
}

function hakone(b: Builder, w: number) {
  const { r } = b;
  b.scatter('maple', 17 * w, 7.5, 46, { near: 1.4, smin: 1, smax: 1.5 });
  b.scatter('maple', 9 * w, 46, 110, { smin: 1.5, smax: 2.1 });
  b.scatter('cedar', 8 * w, 22, 116, { smin: 0.8, smax: 1.2 });
  b.scatter('bushRed', 9 * w, 6, 26);
  b.scatter('maple', 1.7 * w, -7.4, -11, { smin: 0.8, smax: 1.05 });
  b.scatter('susuki', 22 * w, -4.7, -11, { near: 1.2, smin: 0.9, smax: 1.35 });
  b.scatter('susuki', 14 * w, 4.6, 9, { near: 1.4 });
  b.both('grassGold', 90 * w, 3.7, 10, { near: 1.5 });
  b.scatter('rock', 4 * w, -9, -20);
  if (w > 0.5) {
    guardRail(b, -4.4);
    if (r() < 0.45) b.put('mirror', b.mid, 4.5, { face: 'back', rot: -0.5 });
    if (r() < 0.4) b.put('boat', b.mid, -range(r, 34, 70), { y: 0 });
  }
}

function mishima(b: Builder, w: number) {
  const { r } = b;
  b.both('cedarTall', 30 * w, 6.6, 36, { near: 1.2, smin: 0.9, smax: 1.3 });
  b.both('cedar', 16 * w, 32, 80, { smin: 1.1, smax: 1.6 });
  b.both('bushDark', 40 * w, 5.2, 24, { near: 1.5, smin: 0.7, smax: 1.3 });
  b.both('grassDark', 170 * w, 3.8, 15, { near: 1.4 });
  b.both('rock', 4 * w, 6, 16);
  if (w < 0.5) return;
  for (let s = b.s0 + 10; s < b.s1; s += 20) {
    for (const u of [-5.3, 5.3]) if (padAt(s, u) < 0.1) b.put('stoneLantern', s, u, { face: 'road', dy: 0.12 });
  }
  // a tunnel of vermilion gates over the road
  for (let s = b.s0; s < b.s1; s += 4.6) {
    const l = b.local(s);
    if (l > 418 && l < 545) b.put('toriiRoad', s, 0, { face: 'back', y: roadY(s) - 0.05, rot: 0 });
  }
  if (r() < 0.5) for (let i = 0; i < 3; i++) b.put('jizo', b.s0 + 22 + i * 0.9, 5.2, { face: 'road', dy: 0.1, scale: 1.05 });
}

/** Bunds between the paddies, and rows of young rice. */
function paddies(b: Builder) {
  const { r } = b;
  const lines = [9, 27, 50, 80, 114];
  const prof: [number, number][] = [[-0.55, -0.5], [-0.3, 0.26], [0.3, 0.26], [0.55, -0.5]];
  const green = ['#7ba052', '#94b75e', '#7ba052'];
  const crossing = b.leg * LEG + CROSSING_AT;
  for (const side of [-1, 1]) {
    for (const u of lines) {
      b.strip(b.s0, b.s1, 6, () => [side * u, 0], prof, green, { ink: 0.7, fx: [0, 0, 0, smooth(98, 140, u)] });
    }
    for (let i = 0; i < 4; i++) {
      for (let k = 0; k < 2; k++) {
        const s = b.s0 + 30 * k + (i % 2 ? 15 : 0) + 0.3;
        if (Math.abs(s - crossing) < 5) continue;
        const u0 = side * lines[i];
        const u1 = side * lines[i + 1];
        const a = b.at(s, u0, 0.06);
        const z = b.at(s, u1, 0.06);
        b.bar(a, z, 0.62, 0.4, '#9abd60', 0.6);
        if (padAt(s + 15, u0) > 0 || Math.abs(s + 15 - crossing) < 18) continue;
        const kind = r();
        if (kind < 0.12 || i > 2) continue; // open water
        const du = i === 0 ? 1.05 : i === 1 ? 1.5 : 3;
        const ds = i === 0 ? 1.5 : i === 1 ? 2.2 : 4.4;
        for (let u = Math.abs(u0) + 1.3; u < Math.abs(u1) - 0.9; u += du) {
          for (let t = s + 1.2; t < s + 29; t += ds) {
            b.put('rice', t + range(r, -0.15, 0.15), side * u, { y: -0.04, face: 'along', scale: i === 0 ? 1 : i === 1 ? 1.3 : 2.1 });
          }
        }
      }
    }
  }
}

function hara(b: Builder, w: number) {
  const { r } = b;
  b.both('grass', 120 * w, 3.7, 6.6, { near: 1.2 });
  b.both('wildflower', 14 * w, 4, 6.4);
  if (w < 0.5) return;
  paddies(b);
  const i = mod(b.index, 4);
  const l = b.local(b.mid);
  const far = Math.abs(l - CROSSING_AT) > 45;
  if (far && (i === 1 || i === 3)) {
    const side = i === 1 ? 1 : -1;
    const u = side * 38;
    b.slab(b.mid - 13, b.mid + 13, u - 9, u + 10, 0.62, -0.5, '#a7c06c', '#a68a62');
    const o = { y: 0.6 };
    b.put('minka', b.mid + 2, u + side * 1.5, { ...o, face: 'road' });
    b.put('kura', b.mid - 8.4, u + side * 3.5, { ...o, face: 'road', scale: 0.8 });
    b.put('broad', b.mid + 10, u - side * 5, { ...o, scale: 1.2 });
    b.put('broad', b.mid - 11, u - side * 4, { ...o, scale: 1.0 });
    b.put('mikan', b.mid + 10.5, u + side * 6, { ...o, scale: 1.1 });
    if (r() < 0.8) b.put('koinobori', b.mid - 2, u - side * 7, { ...o, rot: 0.3, scale: 1.05 });
  }
  for (let k = 0; k < 4; k++) {
    const s = range(r, b.s0, b.s1);
    const u = (r() < 0.6 ? -1 : 1) * range(r, 11, 46);
    if (padAt(s, u) === 0 && Math.abs(b.local(s) - CROSSING_AT) > 6) b.put('egret', s, u, { y: -0.05, scale: 1.15 });
  }
  if (r() < 0.6) b.put('scarecrow', b.mid + 14, (r() < 0.5 ? -1 : 1) * 17, { y: -0.1, face: 'road' });
  for (let k = 0; k < 5; k++) b.put('broad', range(r, b.s0, b.s1), (r() < 0.5 ? -1 : 1) * range(r, 102, 132), { scale: range(r, 1.4, 2), y: 0 });
}

function kambara(b: Builder, w: number) {
  const { r } = b;
  b.both('cedar', 8 * w, 24, 70, { smin: 0.8, smax: 1.2 });
  b.scatter('cedar', 14 * w, 56, 128, { smin: 1, smax: 1.5 });
  b.both('pine', 4 * w, 7.4, 22);
  b.both('grassSnow', 18 * w, 3.9, 14);
  b.both('bushDark', 8 * w, 6, 20);
  if (w < 0.5) return;
  for (let s = b.s0 + 8; s < b.s1; s += 19) {
    for (const side of [-1, 1]) {
      const t = s + range(r, -2, 2) + (side > 0 ? 7 : 0);
      if (padAt(t, side * 12) > 0 || padAt(t - 7, side * 12) > 0 || padAt(t + 7, side * 12) > 0) continue;
      const q = r();
      if (q < 0.62) b.put('minka', t, side * range(r, 13.5, 16.5), { face: 'road', rot: range(r, -0.1, 0.1) });
      else if (q < 0.8) b.put('kura', t, side * 14, { face: 'road', scale: 0.95 });
      if (r() < 0.55) b.put('minka', t + 8, side * range(r, 34, 40), { face: 'road', rot: range(r, -0.4, 0.4) });
      if (r() < 0.4) b.put('farHouse', t + 4, side * range(r, 58, 66), { face: 'road' });
    }
  }
  for (let s = b.s0 + 14; s < b.s1; s += 30) if (padAt(s, -5.2) < 0.1) b.put('streetLamp', s, -5.0, { face: 'road' });
  if (r() < 0.35) b.put('vendingRed', b.s0 + 25, 6.2, { face: 'road' });
  if (r() < 0.4) b.put('stoneLantern', b.s0 + 40, -5.8, { face: 'road' });
  // banks thrown up by the plough
  for (const side of [-1, 1]) {
    for (let k = 0; k < 9; k++) {
      const s = range(r, b.s0, b.s1);
      const e = (side < 0 ? leftEdge(s) : EDGE) + range(r, 0.6, 1.2);
      const [x, , z] = b.at(s, side * e, 0);
      solid.fxv(0, 0, 0).blob(x, groundY(s, side * e) - 0.05, z, range(r, 0.7, 1.5), range(r, 0.2, 0.42), range(r, 0.7, 1.5), r, 0.12, '#eef2fb', '#c3cde2');
    }
  }
}

function yui(b: Builder, w: number) {
  const { r } = b;
  b.scatter('mikan', 13 * w, 8, 44, { smin: 0.8, smax: 1.05 });
  b.scatter('mikan', 7 * w, 44, 84, { smin: 1.1, smax: 1.4 });
  b.scatter('pine', 4 * w, 30, 110, { smin: 1, smax: 1.5 });
  b.scatter('bush', 7 * w, 6.4, 30);
  b.scatter('susuki', 8 * w, 5.8, 14);
  b.scatter('susuki', 8 * w, -4.8, -7);
  b.both('grassGold', 80 * w, 3.7, 9, { near: 1.4 });
  if (w < 0.5) return;
  for (let s = b.s0 + 6; s < b.s1; s += 23) {
    const t = s + range(r, -5, 5);
    if (padAt(t, -7) < 0.05) {
      const p = roadPoint(t, 0);
      // wind-bent towards the land
      b.put('pineSea', t, -range(r, 6.4, 8.2), { rot: p.h + range(r, -0.4, 0.5), scale: range(r, 0.95, 1.25) });
    }
  }
  guardRail(b, -4.4);
  b.strip(b.s0, b.s1, 3, (s) => [4.75, roadY(s)], [[-0.25, -0.2], [-0.12, 0.95], [0.5, 1.0], [0.5, -0.2]], ['#a2978e', '#b8aea2', '#a2978e']);
  for (let k = 0; k < 7; k++) b.put('rock', range(r, b.s0, b.s1), -range(r, 17, 34), { y: range(r, -0.35, 0.1), scale: range(r, 0.8, 2.2) });
  // foam where the swell runs up the beach
  const line = (s: number) => {
    let lo = -14;
    let hi = -34;
    for (let k = 0; k < 9; k++) {
      const m = (lo + hi) / 2;
      if (groundY(s, m) > 0.02) lo = m;
      else hi = m;
    }
    return lo;
  };
  for (const [off, amp, wd] of [[0, 0.9, 0.9], [-3.2, 1.6, 0.5], [-8, 2.6, 0.34]] as const) {
    const edge = (s: number) => line(s) + off + Math.sin(s * 0.31 + off) * amp * 0.5 + (noise1(s * 0.22 + off * 3) - 0.5) * amp * 2;
    let prev: V3[] | null = null;
    for (let s = b.s0; s <= b.s1; s += 2) {
      const u = edge(s);
      const ww = wd * (0.35 + 1.3 * noise1(s * 0.4 + off * 7));
      const row: V3[] = [b.at(s, u, 0.05), b.at(s, u - ww, 0.045)];
      if (prev) {
        thin.color('#fdf4e6', 0.35).fxv(0.85, 0, 0);
        thin.poly([prev[1], prev[0], row[0], row[1]], true);
      }
      prev = row;
    }
  }
  if (r() < 0.3) b.put('sailBoat', b.mid + range(r, -20, 20), -range(r, 56, 95), { y: 0, face: 'along', rot: range(r, -0.5, 0.5), scale: 1.2 });
  if (r() < 0.75) b.put('sailBoat', b.mid + range(r, -30, 30), -range(r, 130, 330), { y: 0, face: 'along', rot: range(r, -0.6, 0.6), scale: 1.9, mist: 0 });
}

function mariko(b: Builder, w: number) {
  const { r } = b;
  b.both('ume', 5 * w, 5.2, 6.8, { smin: 0.9, smax: 1.25 });
  b.both('sakura', 1.6 * w, 9, 20, { smin: 0.8, smax: 1.05 });
  b.both('grass', 90 * w, 3.7, 9, { near: 1.3 });
  b.both('wildflower', 26 * w, 3.9, 12);
  b.both('broad', 7 * w, 50, 118, { smin: 1.2, smax: 1.9 });
  b.both('cedar', 5 * w, 86, 130, { smin: 0.9, smax: 1.3 });
  if (w < 0.5) return;
  const prof: [number, number][] = [[-0.72, -0.35], [-0.68, 0.42], [-0.36, 0.8], [0.36, 0.8], [0.68, 0.42], [0.72, -0.35]];
  const leaf = ['#4f8646', '#74aa4e', '#a2cc5c', '#74aa4e', '#4f8646'];
  for (const side of [-1, 1]) {
    for (let k = 0; k < 24; k++) {
      const u = side * (7.6 + k * 2.3 + (k > 12 ? (k - 12) * 0.55 : 0));
      const step = k < 9 ? 4 : 6;
      let from: number | null = null;
      for (let s = b.s0; s <= b.s1 + 0.01; s += step) {
        // paths cut the fields into plots
        const ok = noise2(s * 0.016 + side * 9, u * 0.02 + 3) > 0.17 && Math.abs(mod(s, 47) - 23) > 1.8 && padAt(s, u) < 0.01 && padAt(s, u - side * 2) < 0.01;
        if (ok && from === null) from = s;
        if ((!ok || s + step > b.s1 + 0.01) && from !== null) {
          const to = ok ? s : s - step;
          if (to - from >= step) b.strip(from, to, step, (q) => [u, groundY(q, u)], prof, leaf, { ink: 0.8, caps: true });
          from = null;
        }
      }
    }
  }
  for (let k = 0; k < 2; k++) {
    const u = (r() < 0.5 ? -1 : 1) * range(r, 15, 52);
    const s = range(r, b.s0, b.s1);
    if (padAt(s, u) === 0) b.put('frostFan', s, u, { rot: range(r, -1, 1) });
  }
  if (r() < 0.5) b.put('farHouse', b.mid, (r() < 0.5 ? -1 : 1) * range(r, 60, 74), { face: 'road' });
}

function miya(b: Builder, w: number) {
  const { r } = b;
  if (w < 0.5) {
    b.both('grass', 40 * w, 4, 12);
    b.scatter('farHouse', 6 * w, 14, 60, { face: 'road' });
    return;
  }
  // the quay
  b.slab(b.s0, b.s1, -15.2, -10.6, 2.52, -1.8, '#8a8896', '#7b7888');
  b.strip(b.s0, b.s1, 6, () => [-15, 2.52], [[-0.2, 0], [-0.2, 0.24], [0.2, 0.24], [0.2, 0]], ['#9b98a4']);
  const gate = stopAt(b.leg) - 34;
  for (let s = b.s0 + 3; s < b.s1; s += 6.7) {
    b.put(r() < 0.55 ? 'machiyaShop' : 'machiya', s, 14.6, { face: 'road' });
    if (r() < 0.7) b.put('farHouse', s, 31 + range(r, -2, 2), { face: 'road' });
    if (r() < 0.6) b.put('farHouse', s, 50 + range(r, -3, 3), { face: 'road', scale: 1.2 });
    if (r() < 0.5) b.put('farHouse', s, 76 + range(r, -5, 5), { face: 'road', scale: 1.5 });
  }
  for (let s = b.s0 + 5; s < b.s1; s += 6) {
    if (Math.abs(s - gate) < 5) continue;
    if (r() < 0.62) b.put('stall', s, 6.7, { face: 'road' });
    if (r() < 0.3 && padAt(s, -6.7) < 0.02 && padAt(s - 4, -6.7) < 0.02 && padAt(s + 4, -6.7) < 0.02) b.put('stall', s, -6.7, { face: 'road' });
  }
  for (let k = 0; k < 9; k++) b.put('person', range(r, b.s0, b.s1), range(r, 4.2, 5.2) + (r() < 0.4 ? 4.6 : 0), { face: r() < 0.6 ? undefined : 'road', scale: 1.05 });
  for (let k = 0; k < 7; k++) b.put('person', range(r, b.s0, b.s1), -range(r, 12.6, 14.2), { y: 2.52, face: 'road', rot: Math.PI + range(r, -0.5, 0.5), scale: 1.05 });
  for (let s = b.s0 + 4; s < b.s1; s += 10) {
    const y = roadY(s);
    const h = roadPoint(s, 0).h;
    for (const u of [-4.5, 4.5]) b.bar(b.at(s, u, y - 0.2), b.at(s, u, y + 5.6), 0.11, 0.11, '#6b4d40');
    b.lanterns(b.at(s, -4.5, y + 5.45), b.at(s, 4.5, y + 5.45), 8, 0.62, ['lanternRed', 'lanternPale'], h);
    const [gx, , gz] = b.at(s, 0, 0);
    b.glows.push({ x: gx, y: y + 0.05, z: gz, size: 6.5, c: hex('#b8683a'), flat: true });
  }
  // paper lights along the harbour wall
  for (let s = b.s0; s < b.s1; s += 10) {
    b.bar(b.at(s, -14.4, 2.4), b.at(s, -14.4, 5.0), 0.09, 0.09, '#6b4d40');
    const h = roadPoint(s + 5, 0).h;
    b.lanterns(b.at(s, -14.4, 4.9), b.at(s + 10, -14.4, 4.9), 4, 0.35, ['lanternSmall'], h + Math.PI / 2);
  }
  for (let k = 0; k < 2; k++) b.put('lanternBoat', range(r, b.s0, b.s1), -range(r, 24, 70), { y: 0, face: 'back', rot: range(r, -0.6, 0.6), scale: 1.25 });
  if (r() < 0.5) b.put('noboriMatsuri', b.s0 + 9, 4.3, { face: 'back' });
  if (r() < 0.5) b.put('noboriMatsuri', b.s0 + 39, -4.7, { face: 'back' });
}

function shono(b: Builder, w: number) {
  const { r } = b;
  b.both('bamboo', 104 * w, 5.7, 25, { near: 1.35, smin: 0.85, smax: 1.15 });
  b.both('bamboo', 30 * w, 25, 46, { smin: 1, smax: 1.35 });
  b.both('cedar', 9 * w, 46, 90, { smin: 0.9, smax: 1.4 });
  b.both('hydrangea', 20 * w, 4.4, 5.8, { smin: 0.7, smax: 1.05 });
  b.both('bushDark', 22 * w, 5.4, 20, { smin: 0.7, smax: 1.2 });
  b.both('grassDark', 130 * w, 3.7, 12, { near: 1.5 });
  b.both('rock', 5 * w, 4.6, 8, { smin: 0.4, smax: 0.8 });
  if (w < 0.5) return;
  if (r() < 0.55) for (let i = 0; i < 2 + Math.floor(r() * 2); i++) b.put('jizoHat', b.s0 + 20 + i * 0.95, -4.9, { face: 'road', dy: 0.05, scale: 1.05 });
  if (r() < 0.35) b.put('stoneLantern', b.s0 + 44, -5, { face: 'road' });
}

function kyoto(b: Builder, w: number) {
  const { r } = b;
  if (w < 0.5) {
    b.both('sakura', 5 * w, 7, 30);
    b.both('grass', 60 * w, 4, 14);
    return;
  }
  const spec = BRIDGES[9];
  const river = b.leg * LEG + spec.at;
  const wet = (s: number) => Math.abs(s - river) < spec.half + 9;
  for (let s = b.s0 + 3.2; s < b.s1; s += 6.6) {
    for (const side of [-1, 1]) {
      if (wet(s) || wet(s - 5) || wet(s + 5)) continue;
      const temple = side > 0 && b.local(s) > spec.at + 30 && b.local(s) < spec.at + 190;
      if (!temple && padAt(s, side * 9) === 0 && padAt(s - 5, side * 9) === 0 && padAt(s + 5, side * 9) === 0) {
        b.put(r() < 0.4 ? 'machiyaShop' : 'machiya', s, side * 13.4, { face: 'road' });
      }
      if (temple) {
        if (r() < 0.8) b.put('sakura', s, range(r, 11.5, 15), { scale: range(r, 1, 1.3) });
        if (r() < 0.4) b.put('pine', s, range(r, 18, 28), { scale: 1.2 });
        continue;
      }
      if (r() < 0.75) b.put('farHouse', s, side * (30 + range(r, -2, 2)), { face: 'road' });
      if (r() < 0.6) b.put('farHouse', s, side * (49 + range(r, -3, 3)), { face: 'road', scale: 1.2 });
      if (r() < 0.45) b.put('farHouse', s, side * (76 + range(r, -5, 5)), { face: 'road', scale: 1.45 });
    }
  }
  const a = Math.max(b.s0, b.leg * LEG + spec.at + 31);
  const z = Math.min(b.s1, b.leg * LEG + spec.at + 190);
  if (z > a) {
    b.strip(a, z, 6, (s) => [8.6, roadY(s)], [[-0.22, 0], [-0.22, 1.7], [0.22, 1.7], [0.22, 0]], ['#efe2c8']);
    b.strip(a, z, 6, (s) => [8.6, roadY(s) + 1.7], [[-0.55, 0], [0, 0.4], [0.55, 0]], ['#566377']);
  }
  for (let s = b.s0 + 8; s < b.s1; s += 15) {
    for (const side of [-1, 1]) {
      const t = s + (side > 0 ? 7.5 : 0);
      if (wet(t) || padAt(t, side * 5.6) > 0) continue;
      if (r() < 0.45) b.put('sakura', t, side * 6.2, { scale: 0.86 });
      else if (r() < 0.4) b.put('willow', t, side * 6.2, { scale: 1.0 });
      b.put('streetLamp', t + 4, side * 4.7, { face: 'road' });
    }
  }
  for (let k = 0; k < 4; k++) {
    const s = range(r, b.s0, b.s1);
    const u = (r() < 0.5 ? -1 : 1) * range(r, 4.3, 7);
    if (!wet(s) && padAt(s, u) === 0) b.put('person', s, u, { scale: 1.05 });
  }
  // cherry trees and lamps down both banks of the river
  for (const bank of [-1, 1]) {
    const s = river + bank * (spec.half + 6.5);
    if (s < b.s0 || s >= b.s1) continue;
    for (let u = 9; u < 120; u += 8.5) {
      for (const side of [-1, 1]) {
        b.put(r() < 0.75 ? 'sakura' : 'willow', s + range(r, -1, 1), side * (u + range(r, -1.5, 1.5)), { scale: range(r, 0.95, 1.25) });
        if (r() < 0.45) b.put('streetLamp', s - bank * 2.6, side * (u + 4), { rot: roadPoint(s, 0).h + (bank > 0 ? 0 : Math.PI) });
      }
    }
  }
  const tower = b.leg * LEG + 1042;
  if (tower >= b.s0 && tower < b.s1) b.put('pagoda', tower, 42, { face: 'road', scale: 1.42 });
}

const DRESS = [nihonbashi, hakone, mishima, hara, kambara, yui, mariko, miya, shono, kyoto];
/** Which stations carry utility poles on the right-hand verge. */
const POLES = new Set([3, 4, 5, 6, 8]);

// --- rest stops ----------------------------------------------------------------------------

function restStop(b: Builder) {
  const s = stopAt(b.leg);
  if (s < b.s0 || s >= b.s1) return;
  const k = mod(b.leg, COUNT);
  const road = { face: 'road' as const };
  b.put('post', s + (k === 0 ? 13.5 : 10.5), k === 0 ? -7.7 : -8.1, { face: 'back', v: k });

  switch (k) {
    case 0:
      b.put('sakura', s - 13, -9.4, { scale: 1.35, v: 0 });
      b.put('sakura', s + 7, -13, { scale: 1.2, v: 1 });
      b.put('sakura', s - 1, -10.8, { scale: 1.3, v: 2 });
      b.put('parasol', s + 5.5, -8.9, road);
      b.put('postBox', s - 6, -8.2, road);
      b.put('noboriCha', s + 8, -9, { face: 'back' });
      b.put('person', s + 7.6, -8.6, road);
      break;
    case 1:
      b.put('toriiLake', s + 30, -26, { face: 'road', rot: 0.5, y: -0.4 });
      b.put('maple', s - 12, -10.6, { scale: 1.35, v: 0 });
      b.put('maple', s + 17, -10.2, { scale: 1.25, v: 1 });
      b.put('parasol', s + 5, -10.4, road);
      b.put('noboriCha', s + 1.6, -10.8, { face: 'back' });
      b.put('stoneLantern', s - 5, -10.8, road);
      b.put('boat', s + 6, -21, { y: 0, face: 'back', rot: 0.3 });
      b.put('susuki', s + 9, -11);
      b.put('susuki', s + 10, -11.6);
      break;
    case 2:
      b.put('torii', s + 2, -10.6, { ...road, scale: 1.05 });
      b.put('shrine', s + 2, -21, road);
      for (const d of [-3, 7]) b.put('stoneLantern', s + d, -13.4, road);
      for (const d of [-3.4, 7.4]) b.put('stoneLantern', s + d, -9, road);
      for (let i = 0; i < 4; i++) b.put('jizo', s - 9 - i * 0.95, -9.6, road);
      b.put('cedarTall', s - 14, -13, { scale: 1.3 });
      b.put('cedarTall', s + 17, -12, { scale: 1.3 });
      break;
    case 3:
      b.put('busStop', s + 5, -11, road);
      b.put('vendingRed', s - 0.4, -10.4, road);
      b.put('koinobori', s + 18, -13, { rot: 0.3, scale: 1.15 });
      b.put('broad', s - 12, -14, { scale: 1.3 });
      b.put('broad', s - 18, -11, { scale: 1.1 });
      b.put('postBox', s - 3.4, -9.4, road);
      b.put('minka', s - 9, -19.5, { face: 'road', scale: 0.92 });
      break;
    case 4:
      b.put('minka', s + 5, -17, road);
      b.put('vendingWhite', s - 5.4, -10, road);
      b.put('streetLamp', s + 13, -8.6, road);
      b.put('pine', s - 15, -12, { scale: 1.3 });
      // six Jizō in straw hats, after the old New Year's Eve tale
      for (let i = 0; i < 6; i++) b.put('jizoHat', s - 13.6 + i * 0.95, -9, { face: 'road', scale: 1.1 });
      break;
    case 5:
      b.put('pineSea', s - 11, -10.6, { rot: roadPoint(s, 0).h, scale: 1.4, v: 0 });
      b.put('pineSea', s + 17, -10.8, { rot: roadPoint(s, 0).h + 0.3, scale: 1.25, v: 1 });
      b.put('parasol', s + 4.5, -10.6, { face: 'road', rot: Math.PI });
      b.put('noboriEbi', s + 8, -8.9, { face: 'back' });
      b.put('noboriMikan', s + 1, -9.4, { face: 'back' });
      b.put('postBox', s - 4.6, -9, road);
      for (let i = 0; i < 3; i++) {
        const [x, , z] = b.at(s - 1.6 + i * 0.7, -9.2, 0);
        const y = roadY(s);
        solid.color('#b98d63').fxv().box(x, y + 0.2, z, 0.56, 0.4, 0.56);
        for (let q = 0; q < 5; q++) solid.blob(x + range(b.r, -0.18, 0.18), y + 0.44, z + range(b.r, -0.18, 0.18), 0.1, 0.1, 0.1, null, 0, '#f3a03a', '#d97f26', 0);
      }
      break;
    case 6:
      b.put('teaHouse', s + 4, -16.5, road);
      b.put('parasol', s - 4.6, -11, road);
      b.put('parasol', s + 12.4, -11, road);
      b.put('noboriTororo', s - 1.4, -9.4, { face: 'back' });
      b.put('noboriCha', s + 7.4, -9.4, { face: 'back' });
      b.put('ume', s - 11, -12, { scale: 1.7, v: 0 });
      b.put('ume', s + 19, -12, { scale: 1.6, v: 1 });
      b.put('ume', s - 17, -9.6, { scale: 1.4, v: 1 });
      b.put('person', s - 3.4, -11.9, road);
      b.put('person', s + 2.4, -13.2, road);
      break;
    case 7:
      b.put('toriiRoad', s - 34, 0, { face: 'back', rot: 0, y: roadY(s - 34) - 0.05, scale: 1.08 });
      for (let i = 0; i < 8; i++) b.put('person', s - 9 + i * 2.6 + range(b.r, -0.6, 0.6), -13.3, { y: 2.52, face: 'road', rot: Math.PI + range(b.r, -0.35, 0.35), scale: 1.05 });
      b.put('noboriMatsuri', s - 12, -8.6, { face: 'back' });
      b.put('noboriMatsuri', s + 15, -8.6, { face: 'back' });
      break;
    case 8:
      b.put('busStop', s + 4, -11, road);
      b.put('vendingWhite', s - 1.6, -10.4, road);
      for (let i = 0; i < 9; i++) b.put('hydrangea', s - 14 + i * 1.5, -9.8 - (i % 2) * 0.8, { scale: 1.1 });
      for (let i = 0; i < 6; i++) b.put('hydrangea', s + 9 + i * 1.6, -11 - (i % 3) * 0.7, { scale: 1.15 });
      for (let i = 0; i < 3; i++) b.put('jizoHat', s - 5.5 - i * 0.95, -9.0, { face: 'road', scale: 1.1 });
      break;
    default:
      b.put('willow', s + 14, -10, { scale: 1.25 });
      b.put('willow', s + 25, -9.6, { scale: 1.15 });
      b.put('sakura', s - 12, -10.4, { scale: 1.3 });
      b.put('sakura', s + 20, -14, { scale: 1.3 });
      b.put('machiyaShop', s - 1, -16, { face: 'road', v: 0 });
      b.put('machiyaShop', s + 6, -16, { face: 'road', v: 3 });
      b.put('parasol', s + 3.6, -10.4, road);
      b.put('person', s + 6, -9.8, road);
      b.put('person', s + 6.9, -10.1, road);
  }

  // sign for the next station, on the way out
  const next = mod(k + 1, COUNT);
  if (k !== 9) b.put('guide', s + 44, -5.6, { face: 'back', v: next });
}

function verge(b: Builder) {
  const k = mod(b.leg, COUNT);
  const l = b.local(b.s0);
  if (mod(b.index, 6) === 1 && k !== 2 && k !== 7 && padAt(b.s0 + 20, -4.8) === 0) b.put('route', b.s0 + 20, -4.8, { face: 'back' });
  if (l === 60 && k !== 0) b.put('guide', b.s0 + 5, -5.4, { face: 'back', v: k });
}

// --- chunks ------------------------------------------------------------------------------------

export interface WorldMaterials {
  solid: THREE.Material;
  thin: THREE.Material;
  signs: THREE.Material;
  ground: THREE.Material;
  road: THREE.Material;
  glow: THREE.Material;
}

function glowGeometry(list: Glow[]) {
  const n = list.length;
  const pos = new Float32Array(n * 12);
  const cor = new Float32Array(n * 8);
  const col = new Float32Array(n * 16);
  const flat = new Float32Array(n * 4);
  const idx = new Uint32Array(n * 6);
  const C = [-1, -1, 1, -1, 1, 1, -1, 1];
  list.forEach((g, i) => {
    for (let v = 0; v < 4; v++) {
      const q = i * 4 + v;
      pos.set([g.x, g.y, g.z], q * 3);
      cor.set([C[v * 2], C[v * 2 + 1]], q * 2);
      col.set([g.c[0] / 255, g.c[1] / 255, g.c[2] / 255, g.size], q * 4);
      flat[q] = g.flat ? 1 : 0;
    }
    // flat pools are wound to face upwards
    const o = i * 4;
    idx.set(g.flat ? [o, o + 2, o + 1, o, o + 3, o + 2] : [o, o + 1, o + 2, o, o + 2, o + 3], i * 6);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aCorner', new THREE.BufferAttribute(cor, 2));
  g.setAttribute('aGlow', new THREE.BufferAttribute(col, 4));
  g.setAttribute('aFlat', new THREE.BufferAttribute(flat, 1));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  if (g.boundingSphere) g.boundingSphere.radius += 5;
  return g;
}

class Chunk {
  readonly group = new THREE.Group();

  constructor(readonly index: number, lib: Library, m: WorldMaterials) {
    const b = new Builder(index, lib);
    this.group.position.set(b.ox, 0, b.oz);

    const g = buildGround(b);
    this.add(g.land, m.ground, false);
    this.add(g.road, m.road, false);

    const here = mod(b.leg, COUNT);
    for (const k of new Set([here, stationOf(b.mid + 130), stationOf(b.mid - 130)])) {
      const w = weightOf(k, b.mid);
      if (w > 0.03) DRESS[k](b, w);
    }
    if (POLES.has(here)) poles(b, 5.5, here === 4);
    bridge(b);
    restStop(b);
    verge(b);

    if (solid.nv) this.add(toGeometry(solid.data()), m.solid, true);
    if (thin.nv) this.add(toGeometry(thin.data()), m.thin, true);
    if (signs.nv) this.add(toGeometry(signs.data()), m.signs, false);
    if (b.glows.length) {
      const q = new THREE.Mesh(glowGeometry(b.glows), m.glow);
      q.renderOrder = 80;
      this.group.add(q);
    }
    this.group.updateMatrixWorld(true);
  }

  private add(geo: THREE.BufferGeometry, mat: THREE.Material, casts: boolean) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.matrixAutoUpdate = false;
    if (casts) mesh.layers.enable(1);
    this.group.add(mesh);
  }

  dispose() {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    this.group.removeFromParent();
  }
}

export class World {
  readonly group = new THREE.Group();
  readonly mats: WorldMaterials;
  private chunks = new Map<number, Chunk>();
  private lib = library();

  constructor(atlas: THREE.Texture) {
    this.mats = {
      solid: printMaterial({ cutaway: true }),
      thin: printMaterial({ thin: true, cutaway: true }),
      signs: printMaterial({ atlas, thin: true, cutaway: true }),
      ground: printMaterial({ ground: true }),
      road: printMaterial({ road: true }),
      glow: glowMaterial(),
    };
  }

  /** Keeps chunks loaded around s. Builds at most `budget` per call. */
  update(s: number, budget = 1, reach = 600) {
    const c = Math.floor(s / CHUNK);
    for (const [i, k] of this.chunks) {
      if (i < c - BEHIND - 1 || i > c + AHEAD + 1) {
        k.dispose();
        this.chunks.delete(i);
      }
    }
    for (let d = 0; d <= AHEAD && budget > 0; d++) {
      for (const i of d === 0 ? [c] : d <= BEHIND ? [c + d, c - d] : [c + d]) {
        if (budget <= 0 || this.chunks.has(i)) continue;
        const k = new Chunk(i, this.lib, this.mats);
        this.chunks.set(i, k);
        this.group.add(k.group);
        budget--;
      }
    }
    for (const [i, k] of this.chunks) k.group.visible = Math.abs(i * CHUNK + CHUNK / 2 - s) < clamp(reach, 150, 660) + CHUNK / 2;
  }

  dispose() {
    for (const k of this.chunks.values()) k.dispose();
    this.chunks.clear();
    for (const m of Object.values(this.mats)) m.dispose();
  }
}
