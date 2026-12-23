import * as THREE from 'three';
import { hex, type RGB, type RNG } from './util';

export type V3 = [number, number, number];

/**
 * Raw mesh data. Every surface in the world shares one vertex layout:
 *   col: rgb + ink (how strongly the outline pass draws on it)
 *   fx:  sway, glow, snow cover, edge mist
 */
export interface GeoData {
  nv: number;
  pos: Float32Array;
  nor: Float32Array;
  col: Uint8Array;
  fx: Uint8Array;
  idx: Uint32Array;
  uv: Float32Array | null;
}

export interface StampOpts {
  sy?: number;
  snow?: number;
  mist?: number;
  tint?: RGB;
  tintAmt?: number;
  uvRect?: [number, number, number, number];
}

interface Ico {
  p: V3[];
  i: number[];
}
const icoCache: Ico[] = [];

/** Geodesic sphere: each icosahedron face split into freq x freq triangles. */
function ico(detail: number): Ico {
  const hit = icoCache[detail];
  if (hit) return hit;
  const freq = detail + 1;
  const t = (1 + Math.sqrt(5)) / 2;
  const v: V3[] = [
    [-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t],
    [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1],
  ];
  const f = [
    0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8,
    3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1,
  ];
  const p: V3[] = [];
  const seen = new Map<string, number>();
  const add = (x: number, y: number, z: number) => {
    const l = Math.hypot(x, y, z);
    const q: V3 = [x / l, y / l, z / l];
    const key = q.map((n) => Math.round(n * 1e4)).join();
    const old = seen.get(key);
    if (old !== undefined) return old;
    p.push(q);
    seen.set(key, p.length - 1);
    return p.length - 1;
  };
  const i: number[] = [];
  for (let k = 0; k < f.length; k += 3) {
    const [a, b, c] = [v[f[k]], v[f[k + 1]], v[f[k + 2]]];
    const at = (m: number, n: number) => {
      const u = m / freq;
      const w = n / freq;
      const o = 1 - u - w;
      return add(a[0] * o + b[0] * u + c[0] * w, a[1] * o + b[1] * u + c[1] * w, a[2] * o + b[2] * u + c[2] * w);
    };
    for (let m = 0; m < freq; m++) {
      for (let n = 0; n < freq - m; n++) {
        i.push(at(m, n), at(m + 1, n), at(m, n + 1));
        if (m + n < freq - 1) i.push(at(m + 1, n), at(m + 1, n + 1), at(m, n + 1));
      }
    }
  }
  return (icoCache[detail] = { p, i });
}

const IDENT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];

export class Geo {
  nv = 0;
  ni = 0;
  pos: Float32Array;
  nor: Float32Array;
  col: Uint8Array;
  fx: Uint8Array;
  idx: Uint32Array;
  uv: Float32Array | null;

  private c: RGB = [255, 255, 255];
  private ink = 255;
  private f: [number, number, number, number] = [0, 0, 0, 0];
  private m = IDENT.slice();
  private cof = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  private st: number[][] = [];

  constructor(cap = 1024, withUv = false) {
    this.pos = new Float32Array(cap * 3);
    this.nor = new Float32Array(cap * 3);
    this.col = new Uint8Array(cap * 4);
    this.fx = new Uint8Array(cap * 4);
    this.idx = new Uint32Array(cap * 3);
    this.uv = withUv ? new Float32Array(cap * 2) : null;
  }

  reset() {
    this.nv = 0;
    this.ni = 0;
    this.m = IDENT.slice();
    this.st.length = 0;
    this.refresh();
    return this;
  }

  ensure(v: number, i: number) {
    const needV = this.nv + v;
    if (needV * 3 > this.pos.length) {
      const cap = Math.max(needV, (this.pos.length / 3) * 2);
      const grow = <T extends Float32Array | Uint8Array | Uint32Array>(a: T, n: number): T => {
        const b = new (a.constructor as { new (n: number): T })(n);
        b.set(a as never);
        return b;
      };
      this.pos = grow(this.pos, cap * 3);
      this.nor = grow(this.nor, cap * 3);
      this.col = grow(this.col, cap * 4);
      this.fx = grow(this.fx, cap * 4);
      if (this.uv) this.uv = grow(this.uv, cap * 2);
    }
    const needI = this.ni + i;
    if (needI > this.idx.length) {
      const b = new Uint32Array(Math.max(needI, this.idx.length * 2));
      b.set(this.idx);
      this.idx = b;
    }
  }

  // --- drawing state -------------------------------------------------------

  color(c: string | RGB, ink = 1) {
    this.c = typeof c === 'string' ? hex(c) : c;
    this.ink = Math.round(ink * 255);
    return this;
  }

  /** sway: moves in wind. glow: lit at night. snow: gathers snow. mist: dissolves. */
  fxv(sway = 0, glow = 0, snow = 0, mist = 0) {
    this.f = [sway * 255, glow * 255, snow * 255, mist * 255];
    return this;
  }

  push() {
    this.st.push(this.m.slice());
    return this;
  }
  pop() {
    this.m = this.st.pop() ?? IDENT.slice();
    this.refresh();
    return this;
  }
  private mul(b: number[]) {
    const a = this.m;
    const o = new Array<number>(12);
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 4; c++) {
        o[r * 4 + c] =
          a[r * 4] * b[c] + a[r * 4 + 1] * b[4 + c] + a[r * 4 + 2] * b[8 + c] + (c === 3 ? a[r * 4 + 3] : 0);
      }
    }
    this.m = o;
    this.refresh();
    return this;
  }
  private refresh() {
    const m = this.m;
    this.cof = [
      m[5] * m[10] - m[6] * m[9], m[6] * m[8] - m[4] * m[10], m[4] * m[9] - m[5] * m[8],
      m[2] * m[9] - m[1] * m[10], m[0] * m[10] - m[2] * m[8], m[1] * m[8] - m[0] * m[9],
      m[1] * m[6] - m[2] * m[5], m[2] * m[4] - m[0] * m[6], m[0] * m[5] - m[1] * m[4],
    ];
  }
  move(x: number, y: number, z: number) {
    return this.mul([1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z]);
  }
  rotY(a: number) {
    const c = Math.cos(a);
    const s = Math.sin(a);
    return this.mul([c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0]);
  }
  rotX(a: number) {
    const c = Math.cos(a);
    const s = Math.sin(a);
    return this.mul([1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0]);
  }
  rotZ(a: number) {
    const c = Math.cos(a);
    const s = Math.sin(a);
    return this.mul([c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0]);
  }
  scale(x: number, y = x, z = x) {
    return this.mul([x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0]);
  }

  // --- vertices ------------------------------------------------------------

  vtx(x: number, y: number, z: number, nx: number, ny: number, nz: number, u = 0, v = 0) {
    this.ensure(1, 0);
    const m = this.m;
    const k = this.cof;
    const i = this.nv++;
    const p = i * 3;
    const q = i * 4;
    this.pos[p] = m[0] * x + m[1] * y + m[2] * z + m[3];
    this.pos[p + 1] = m[4] * x + m[5] * y + m[6] * z + m[7];
    this.pos[p + 2] = m[8] * x + m[9] * y + m[10] * z + m[11];
    const ax = k[0] * nx + k[1] * ny + k[2] * nz;
    const ay = k[3] * nx + k[4] * ny + k[5] * nz;
    const az = k[6] * nx + k[7] * ny + k[8] * nz;
    const l = Math.hypot(ax, ay, az) || 1;
    this.nor[p] = ax / l;
    this.nor[p + 1] = ay / l;
    this.nor[p + 2] = az / l;
    this.col[q] = this.c[0];
    this.col[q + 1] = this.c[1];
    this.col[q + 2] = this.c[2];
    this.col[q + 3] = this.ink;
    this.fx[q] = this.f[0];
    this.fx[q + 1] = this.f[1];
    this.fx[q + 2] = this.f[2];
    this.fx[q + 3] = this.f[3];
    if (this.uv) {
      this.uv[i * 2] = u;
      this.uv[i * 2 + 1] = v;
    }
    return i;
  }

  face(a: number, b: number, c: number) {
    this.ensure(0, 3);
    this.idx[this.ni++] = a;
    this.idx[this.ni++] = b;
    this.idx[this.ni++] = c;
  }

  // --- primitives ----------------------------------------------------------

  /** Flat polygon, counter-clockwise from the outside. */
  poly(pts: V3[], up = false) {
    const [a, b] = pts;
    const c = pts[2];
    const e = pts[pts.length - 1];
    let nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
    let ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    let nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (nx * nx + ny * ny + nz * nz < 1e-12) {
      nx = (c[1] - a[1]) * (e[2] - a[2]) - (c[2] - a[2]) * (e[1] - a[1]);
      ny = (c[2] - a[2]) * (e[0] - a[0]) - (c[0] - a[0]) * (e[2] - a[2]);
      nz = (c[0] - a[0]) * (e[1] - a[1]) - (c[1] - a[1]) * (e[0] - a[0]);
    }
    const flip = up && ny < 0;
    if (flip) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const first = this.nv;
    for (const p of pts) this.vtx(p[0], p[1], p[2], nx, ny, nz);
    for (let i = 1; i < pts.length - 1; i++) {
      if (flip) this.face(first, first + i + 1, first + i);
      else this.face(first, first + i, first + i + 1);
    }
    return this;
  }

  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number) {
    const x0 = cx - sx / 2;
    const x1 = cx + sx / 2;
    const y0 = cy - sy / 2;
    const y1 = cy + sy / 2;
    const z0 = cz - sz / 2;
    const z1 = cz + sz / 2;
    this.poly([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]);
    this.poly([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]]);
    this.poly([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]]);
    this.poly([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]);
    this.poly([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]]);
    this.poly([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]);
    return this;
  }

  /** Upright cylinder or cone from y to y+h. */
  cyl(cx: number, y: number, cz: number, h: number, r0: number, r1: number, seg = 8, top = true, bottom = false) {
    const slope = (r0 - r1) / h;
    const first = this.nv;
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      this.vtx(cx + c * r0, y, cz + s * r0, c, slope, s);
      this.vtx(cx + c * r1, y + h, cz + s * r1, c, slope, s);
    }
    for (let i = 0; i < seg; i++) {
      const a = first + i * 2;
      this.face(a, a + 1, a + 2);
      this.face(a + 1, a + 3, a + 2);
    }
    if (top && r1 > 0.001) {
      const pts: V3[] = [];
      for (let i = seg - 1; i >= 0; i--) {
        const a = (i / seg) * Math.PI * 2;
        pts.push([cx + Math.cos(a) * r1, y + h, cz + Math.sin(a) * r1]);
      }
      this.poly(pts);
    }
    if (bottom && r0 > 0.001) {
      const pts: V3[] = [];
      for (let i = 0; i < seg; i++) {
        const a = (i / seg) * Math.PI * 2;
        pts.push([cx + Math.cos(a) * r0, y, cz + Math.sin(a) * r0]);
      }
      this.poly(pts);
    }
    return this;
  }

  tube(pts: V3[], radii: number[], seg = 6, capEnd = false) {
    const first = this.nv;
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(n - 1, i + 1)];
      let tx = b[0] - a[0];
      let ty = b[1] - a[1];
      let tz = b[2] - a[2];
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl;
      ty /= tl;
      tz /= tl;
      // frame from a reference that is never parallel to the tangent
      const ref: V3 = Math.abs(ty) > 0.9 ? [0, 0, 1] : [0, 1, 0];
      let ux = ty * ref[2] - tz * ref[1];
      let uy = tz * ref[0] - tx * ref[2];
      let uz = tx * ref[1] - ty * ref[0];
      const ul = Math.hypot(ux, uy, uz) || 1;
      ux /= ul;
      uy /= ul;
      uz /= ul;
      const vx = ty * uz - tz * uy;
      const vy = tz * ux - tx * uz;
      const vz = tx * uy - ty * ux;
      const r = radii[Math.min(i, radii.length - 1)];
      for (let j = 0; j <= seg; j++) {
        const an = (j / seg) * Math.PI * 2;
        const c = Math.cos(an);
        const s = Math.sin(an);
        const nx = ux * c + vx * s;
        const ny = uy * c + vy * s;
        const nz = uz * c + vz * s;
        this.vtx(pts[i][0] + nx * r, pts[i][1] + ny * r, pts[i][2] + nz * r, nx, ny, nz);
      }
    }
    for (let i = 0; i < n - 1; i++) {
      for (let j = 0; j < seg; j++) {
        const a = first + i * (seg + 1) + j;
        const b = a + seg + 1;
        this.face(a, a + 1, b);
        this.face(a + 1, b + 1, b);
      }
    }
    if (capEnd) {
      const base = first + (n - 1) * (seg + 1);
      for (let j = 1; j < seg - 1; j++) this.face(base, base + j, base + j + 1);
    }
    return this;
  }

  /** Lumpy ellipsoid shaded from bottom colour to top colour. */
  blob(
    x: number, y: number, z: number,
    rx: number, ry: number, rz: number,
    r: RNG | null, jitter = 0.12, top?: string | RGB, bottom?: string | RGB, detail = r ? 2 : 1,
  ) {
    const s = ico(detail);
    const t = top ? (typeof top === 'string' ? hex(top) : top) : this.c;
    const b = bottom ? (typeof bottom === 'string' ? hex(bottom) : bottom) : t;
    const keep = this.c;
    const ink = this.ink;
    // leaf masses get an outline but no lines across their surface
    if (r) this.ink = Math.min(ink, 128);
    const first = this.nv;
    this.ensure(s.p.length, s.i.length);
    for (const p of s.p) {
      const k = 1 + (r ? (r() - 0.5) * 2 * jitter : 0);
      const g = Math.min(1, Math.max(0, p[1] * 0.75 + 0.42));
      this.c = [b[0] + (t[0] - b[0]) * g, b[1] + (t[1] - b[1]) * g, b[2] + (t[2] - b[2]) * g];
      const yy = p[1] < 0 ? p[1] * 0.72 : p[1];
      this.vtx(x + p[0] * rx * k, y + yy * ry * k, z + p[2] * rz * k, p[0] / rx, p[1] / ry, p[2] / rz);
    }
    for (let i = 0; i < s.i.length; i += 3) this.face(first + s.i[i], first + s.i[i + 1], first + s.i[i + 2]);
    this.c = keep;
    this.ink = ink;
    return this;
  }

  /** Skins a list of equal-length rings with smooth normals. */
  loft(rings: V3[][], caps = true) {
    const first = this.nv;
    const n = rings.length;
    const w = rings[0].length;
    for (let i = 0; i < n; i++) {
      const c: V3 = [0, 0, 0];
      for (const p of rings[i]) {
        c[0] += p[0] / w;
        c[1] += p[1] / w;
        c[2] += p[2] / w;
      }
      for (let j = 0; j < w; j++) {
        const p = rings[i][j];
        const l = rings[i][(j + w - 1) % w];
        const r = rings[i][(j + 1) % w];
        const a = rings[Math.max(0, i - 1)][j];
        const b = rings[Math.min(n - 1, i + 1)][j];
        const ux = r[0] - l[0];
        const uy = r[1] - l[1];
        const uz = r[2] - l[2];
        const vx = b[0] - a[0];
        const vy = b[1] - a[1];
        const vz = b[2] - a[2];
        let nx = uy * vz - uz * vy;
        let ny = uz * vx - ux * vz;
        let nz = ux * vy - uy * vx;
        if (nx * (p[0] - c[0]) + ny * (p[1] - c[1]) + nz * (p[2] - c[2]) < 0) {
          nx = -nx;
          ny = -ny;
          nz = -nz;
        }
        this.vtx(p[0], p[1], p[2], nx, ny, nz);
      }
    }
    // pick the winding that agrees with the normals
    const wind = (a: number, b: number, c: number) => {
      const P = this.pos;
      const N = this.nor;
      const ux = P[b * 3] - P[a * 3];
      const uy = P[b * 3 + 1] - P[a * 3 + 1];
      const uz = P[b * 3 + 2] - P[a * 3 + 2];
      const vx = P[c * 3] - P[a * 3];
      const vy = P[c * 3 + 1] - P[a * 3 + 1];
      const vz = P[c * 3 + 2] - P[a * 3 + 2];
      const d =
        (uy * vz - uz * vy) * (N[a * 3] + N[b * 3] + N[c * 3]) +
        (uz * vx - ux * vz) * (N[a * 3 + 1] + N[b * 3 + 1] + N[c * 3 + 1]) +
        (ux * vy - uy * vx) * (N[a * 3 + 2] + N[b * 3 + 2] + N[c * 3 + 2]);
      if (d >= 0) this.face(a, b, c);
      else this.face(a, c, b);
    };
    for (let i = 0; i < n - 1; i++) {
      for (let j = 0; j < w; j++) {
        const a = first + i * w + j;
        const b = first + i * w + ((j + 1) % w);
        wind(a, b, a + w);
        wind(b, b + w, a + w);
      }
    }
    if (caps) {
      for (const [ring, back] of [[rings[0], rings[1]], [rings[n - 1], rings[n - 2]]] as const) {
        const a = ring[0];
        const b = ring[Math.floor(w / 3)];
        const c = ring[Math.floor((2 * w) / 3)];
        const nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
        const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
        const nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        const out = nx * (a[0] - back[0][0]) + ny * (a[1] - back[0][1]) + nz * (a[2] - back[0][2]);
        this.poly(out >= 0 ? ring.slice() : ring.slice().reverse());
      }
    }
    return this;
  }

  /** Rectangle facing +Z that samples an atlas region. */
  card(cx: number, cy: number, cz: number, w: number, h: number, rect: [number, number, number, number]) {
    const [u0, v0, u1, v1] = rect;
    const a = this.vtx(cx - w / 2, cy - h / 2, cz, 0, 0, 1, u0, v0);
    this.vtx(cx + w / 2, cy - h / 2, cz, 0, 0, 1, u1, v0);
    this.vtx(cx + w / 2, cy + h / 2, cz, 0, 0, 1, u1, v1);
    this.vtx(cx - w / 2, cy + h / 2, cz, 0, 0, 1, u0, v1);
    this.face(a, a + 1, a + 2);
    this.face(a, a + 2, a + 3);
    return this;
  }

  /** Copies a prebuilt template into this mesh. */
  stamp(t: GeoData, x: number, y: number, z: number, ry = 0, s = 1, o: StampOpts = {}) {
    const n = t.nv;
    const ni = t.idx.length;
    this.ensure(n, ni);
    const c = Math.cos(ry);
    const d = Math.sin(ry);
    const sy = s * (o.sy ?? 1);
    const snow = o.snow ?? 0;
    const mist = o.mist !== undefined ? o.mist * 255 : 0;
    const base = this.nv;
    const { pos, nor, col, fx } = this;
    const k = o.tint ? (o.tintAmt ?? 0.5) : 0;
    const tint = o.tint ?? [0, 0, 0];
    for (let i = 0; i < n; i++) {
      const a = i * 3;
      const p = (base + i) * 3;
      const q = i * 4;
      const e = (base + i) * 4;
      const px = t.pos[a] * s;
      const pz = t.pos[a + 2] * s;
      pos[p] = x + px * c + pz * d;
      pos[p + 1] = y + t.pos[a + 1] * sy;
      pos[p + 2] = z - px * d + pz * c;
      const nx = t.nor[a];
      const nz = t.nor[a + 2];
      nor[p] = nx * c + nz * d;
      nor[p + 1] = t.nor[a + 1];
      nor[p + 2] = -nx * d + nz * c;
      col[e] = t.col[q] + (tint[0] - t.col[q]) * k;
      col[e + 1] = t.col[q + 1] + (tint[1] - t.col[q + 1]) * k;
      col[e + 2] = t.col[q + 2] + (tint[2] - t.col[q + 2]) * k;
      col[e + 3] = t.col[q + 3];
      fx[e] = t.fx[q];
      fx[e + 1] = t.fx[q + 1];
      fx[e + 2] = t.fx[q + 2] * snow;
      fx[e + 3] = Math.max(t.fx[q + 3], mist);
    }
    if (this.uv && t.uv) this.uv.set(t.uv, base * 2);
    for (let i = 0; i < ni; i++) this.idx[this.ni + i] = t.idx[i] + base;
    this.nv += n;
    this.ni += ni;
    return this;
  }

  data(): GeoData {
    return {
      nv: this.nv,
      pos: this.pos.slice(0, this.nv * 3),
      nor: this.nor.slice(0, this.nv * 3),
      col: this.col.slice(0, this.nv * 4),
      fx: this.fx.slice(0, this.nv * 4),
      idx: this.idx.slice(0, this.ni),
      uv: this.uv ? this.uv.slice(0, this.nv * 2) : null,
    };
  }

  geometry() {
    return toGeometry(this.data());
  }
}

export function toGeometry(d: GeoData): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const n8 = new Int8Array(d.nv * 4);
  for (let i = 0; i < d.nv; i++) {
    n8[i * 4] = Math.round(d.nor[i * 3] * 127);
    n8[i * 4 + 1] = Math.round(d.nor[i * 3 + 1] * 127);
    n8[i * 4 + 2] = Math.round(d.nor[i * 3 + 2] * 127);
  }
  g.setAttribute('position', new THREE.BufferAttribute(d.pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(n8, 4, true));
  g.setAttribute('aCol', new THREE.BufferAttribute(d.col, 4, true));
  g.setAttribute('aFx', new THREE.BufferAttribute(d.fx, 4, true));
  if (d.uv) g.setAttribute('aUv', new THREE.BufferAttribute(d.uv, 2));
  g.setIndex(new THREE.BufferAttribute(d.nv < 65536 ? new Uint16Array(d.idx) : d.idx, 1));
  g.computeBoundingSphere();
  return g;
}
