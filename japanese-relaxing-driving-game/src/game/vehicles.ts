import * as THREE from 'three';
import { atlasRect } from './atlas';
import { Geo, type V3 } from './geo';
import { L } from './shaders';
import { hex, lerp, mixRGB, TAU } from './util';

/** Traditional Japanese paint colours for the player's car. */
export const PAINTS = [
  { id: 'shu', name: 'Vermilion', ja: '朱', hex: '#cf4a30' },
  { id: 'wakakusa', name: 'Young grass', ja: '若草', hex: '#9cb85a' },
  { id: 'ai', name: 'Indigo', ja: '藍', hex: '#35628f' },
  { id: 'yamabuki', name: 'Yamabuki yellow', ja: '山吹', hex: '#eaa52e' },
  { id: 'sakura', name: 'Cherry blossom', ja: '桜', hex: '#eeb0b8' },
  { id: 'byakuroku', name: 'Pale verdigris', ja: '白緑', hex: '#a3cbb8' },
] as const;
export type PaintId = (typeof PAINTS)[number]['id'];

const CREAM = '#f5ead2';
const CHROME = '#d5d8d6';
const GLASS = '#39566b';

type Sec = [z: number, w: number, y0: number, y1: number];

/** A body panel shape: superellipse sections swept along the length of the car. */
class Hull {
  constructor(readonly secs: Sec[], readonly n: number, readonly tumble: number) {}

  sec(z: number): [number, number, number] {
    const s = this.secs;
    if (z <= s[0][0]) return [s[0][1], s[0][2], s[0][3]];
    for (let i = 1; i < s.length; i++) {
      if (z <= s[i][0]) {
        const f = (z - s[i - 1][0]) / (s[i][0] - s[i - 1][0]);
        return [lerp(s[i - 1][1], s[i][1], f), lerp(s[i - 1][2], s[i][2], f), lerp(s[i - 1][3], s[i][3], f)];
      }
    }
    const e = s[s.length - 1];
    return [e[1], e[2], e[3]];
  }

  ring(z: number, seg = 22): V3[] {
    const [w, y0, y1] = this.sec(z);
    const yc = (y0 + y1) / 2;
    const hh = (y1 - y0) / 2;
    const p = 2 / this.n;
    const out: V3[] = [];
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * TAU;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const t = Math.sign(s) * Math.abs(s) ** p;
      out.push([w * Math.sign(c) * Math.abs(c) ** p * (1 - this.tumble * Math.max(0, t)), yc + hh * t, z]);
    }
    return out;
  }

  skin(g: Geo, seg = 22) {
    g.loft(this.secs.map((s) => this.ring(s[0], seg)));
  }

  /** Half-width of the surface at a height. */
  side(z: number, y: number) {
    const [w, y0, y1] = this.sec(z);
    const t = (y - (y0 + y1) / 2) / ((y1 - y0) / 2);
    const q = Math.max(0, 1 - Math.min(1, Math.abs(t)) ** this.n);
    return w * q ** (1 / this.n) * (1 - this.tumble * Math.max(0, t));
  }

  /** Height of the upper surface at a lateral offset. */
  top(x: number, z: number) {
    const [, y0, y1] = this.sec(z);
    let lo = (y0 + y1) / 2;
    let hi = y1;
    for (let i = 0; i < 14; i++) {
      const m = (lo + hi) / 2;
      if (this.side(z, m) > Math.abs(x)) lo = m;
      else hi = m;
    }
    return lo;
  }

  /** Panel lying on the flank. Corners are [z, y]: front-low, back-low, back-high, front-high. */
  sidePanel(g: Geo, c: [number, number][], out = 0.008, nu = 6, nv = 3) {
    for (const sd of [1, -1]) {
      const first = g.nv;
      for (let j = 0; j <= nv; j++) {
        for (let i = 0; i <= nu; i++) {
          const u = i / nu;
          const v = j / nv;
          const z = lerp(lerp(c[0][0], c[1][0], u), lerp(c[3][0], c[2][0], u), v);
          const y = lerp(lerp(c[0][1], c[1][1], u), lerp(c[3][1], c[2][1], u), v);
          g.vtx(sd * (this.side(z, y) + out), y, z, sd, 0.22, 0);
        }
      }
      for (let j = 0; j < nv; j++) {
        for (let i = 0; i < nu; i++) {
          const a = first + j * (nu + 1) + i;
          const b = a + nu + 1;
          if (sd > 0) {
            g.face(a, b, a + 1);
            g.face(a + 1, b, b + 1);
          } else {
            g.face(a, a + 1, b);
            g.face(a + 1, b + 1, b);
          }
        }
      }
    }
  }

  /** Panel lying on the upper surface between two z lines. */
  topPanel(g: Geo, z0: number, z1: number, w0: number, w1: number, out = 0.01, ny = 0.6, nz = -0.8, shift = 0) {
    const nu = 8;
    const nv = 5;
    const first = g.nv;
    for (let j = 0; j <= nv; j++) {
      const z = lerp(z0, z1, j / nv);
      const w = lerp(w0, w1, j / nv);
      for (let i = 0; i <= nu; i++) {
        const x = (i / nu - 0.5) * 2 * w + shift;
        g.vtx(x, this.top(x, z) + out, z + Math.sign(nz) * out, 0, ny, nz);
      }
    }
    const fwd = z1 > z0;
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const a = first + j * (nu + 1) + i;
        const b = a + nu + 1;
        if (fwd) {
          g.face(a, b, a + 1);
          g.face(a + 1, b, b + 1);
        } else {
          g.face(a, a + 1, b);
          g.face(a + 1, b + 1, b);
        }
      }
    }
  }
}

export interface Rig {
  group: THREE.Group;
  /** Leans and pitches on the suspension. */
  body: THREE.Group;
  wheels: THREE.Object3D[];
  steer: THREE.Object3D[];
  brake: THREE.Object3D | null;
  length: number;
}

export interface RigMaterials {
  paint: THREE.Material;
  signs: THREE.Material;
  glow: THREE.Material;
}

function glowMesh(list: [number, number, number, number, string][], mat: THREE.Material) {
  const n = list.length;
  const g = new THREE.BufferGeometry();
  const C = [-1, -1, 1, -1, 1, 1, -1, 1];
  const pos: number[] = [];
  const cor: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  list.forEach(([x, y, z, size, c], i) => {
    const q = hex(c);
    for (let v = 0; v < 4; v++) {
      pos.push(x, y, z);
      cor.push(C[v * 2], C[v * 2 + 1]);
      col.push(q[0] / 255, q[1] / 255, q[2] / 255, size);
    }
    idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  });
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aCorner', new THREE.Float32BufferAttribute(cor, 2));
  g.setAttribute('aGlow', new THREE.Float32BufferAttribute(col, 4));
  g.setAttribute('aFlat', new THREE.Float32BufferAttribute(new Array(n * 4).fill(0), 1));
  g.setIndex(idx);
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  m.renderOrder = 81;
  return m;
}

function shadowed(mesh: THREE.Mesh) {
  mesh.layers.enable(1);
  return mesh;
}

function wheelMesh(r: number, w: number, hub: string, mat: THREE.Material) {
  const g = new Geo(256);
  g.push().rotZ(Math.PI / 2);
  g.color('#2d2c35').cyl(0, -w / 2, 0, w, r, r, 18, true, true);
  g.color('#efe6d2').cyl(0, -w / 2 - 0.006, 0, w + 0.012, r * 0.7, r * 0.7, 16, true, true);
  g.color(hub).cyl(0, -w / 2 - 0.014, 0, w + 0.028, r * 0.52, r * 0.52, 14, true, true);
  g.color(CHROME).cyl(0, -w / 2 - 0.03, 0, w + 0.06, r * 0.24, r * 0.24, 10, true, true);
  // bolts show the wheel turning
  g.color('#8d8f94');
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU;
    g.cyl(Math.cos(a) * r * 0.38, -w / 2 - 0.02, Math.sin(a) * r * 0.38, w + 0.04, r * 0.07, r * 0.07, 5, true, true);
  }
  g.pop();
  return shadowed(new THREE.Mesh(g.geometry(), mat));
}

function lamp(g: Geo, x: number, y: number, z: number, dir: number, r: number, lens: string, glow: number, ring = CHROME) {
  g.push().move(x, y, z).rotX((dir * Math.PI) / 2);
  g.color(ring).fxv().cyl(0, -0.03, 0, 0.06, r, r * 0.96, 16);
  g.color(lens).fxv(0, glow, 0).cyl(0, 0.03, 0, 0.022, r * 0.8, r * 0.66, 14);
  g.pop();
  g.fxv();
}

/** The player's little two-door kei car. */
export function buildKeiCar(paint: string, m: RigMaterials, luggage = true): Rig {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const g = new Geo(4000);
  const low = mixRGB(hex(paint), hex('#2b2a3a'), 0.24);

  const hull = new Hull(
    [
      [-1.5, 0.4, 0.42, 0.66], [-1.465, 0.51, 0.33, 0.745], [-1.36, 0.595, 0.27, 0.815], [-1.12, 0.65, 0.245, 0.87],
      [-0.8, 0.672, 0.24, 0.91], [-0.45, 0.682, 0.24, 0.94], [0, 0.688, 0.24, 0.95], [0.55, 0.688, 0.24, 0.95],
      [1.0, 0.675, 0.25, 0.93], [1.27, 0.63, 0.28, 0.875], [1.42, 0.55, 0.335, 0.795], [1.48, 0.43, 0.41, 0.69],
    ],
    3.5, 0.05,
  );
  const cabin = new Hull(
    [
      [-0.66, 0.53, 0.82, 0.915], [-0.52, 0.555, 0.82, 1.04], [-0.28, 0.572, 0.82, 1.25], [-0.1, 0.578, 0.82, 1.35],
      [0.14, 0.58, 0.82, 1.4], [0.48, 0.576, 0.82, 1.405], [0.78, 0.566, 0.82, 1.35], [1.0, 0.55, 0.82, 1.22],
      [1.17, 0.525, 0.82, 1.04], [1.29, 0.5, 0.82, 0.91],
    ],
    4.2, 0.17,
  );

  g.color(paint);
  hull.skin(g);
  g.color(low).box(0, 0.25, 0, 1.2, 0.1, 2.5);
  g.color(CREAM);
  cabin.skin(g);

  // glass, with a slanted glint cut across it
  g.color(GLASS);
  cabin.sidePanel(g, [[-0.41, 0.965], [0.29, 0.965], [0.29, 1.25], [-0.13, 1.25]]);
  cabin.sidePanel(g, [[0.37, 0.965], [0.98, 0.965], [0.84, 1.23], [0.37, 1.25]]);
  cabin.topPanel(g, -0.6, -0.16, 0.47, 0.415);
  cabin.topPanel(g, 1.23, 0.93, 0.42, 0.37, 0.01, 0.6, 0.8);
  g.color('#a9c6cf', 0.2);
  cabin.sidePanel(g, [[-0.2, 0.975], [-0.1, 0.975], [0.02, 1.24], [-0.06, 1.24]], 0.013, 1, 3);
  cabin.sidePanel(g, [[0.56, 0.975], [0.63, 0.975], [0.73, 1.22], [0.67, 1.22]], 0.013, 1, 3);
  cabin.topPanel(g, -0.56, -0.2, 0.05, 0.05, 0.016, 0.6, -0.8, 0.22);
  cabin.topPanel(g, -0.56, -0.2, 0.02, 0.02, 0.016, 0.6, -0.8, 0.31);

  // bright strip along the flank
  g.color(CHROME);
  hull.sidePanel(g, [[-1.2, 0.635], [1.22, 0.635], [1.22, 0.66], [-1.2, 0.66]], 0.012, 14, 1);
  // door seams and handle
  g.color('#3a3441', 0.3);
  hull.sidePanel(g, [[-0.43, 0.36], [-0.415, 0.36], [-0.415, 0.925], [-0.43, 0.925]], 0.013, 1, 4);
  hull.sidePanel(g, [[0.335, 0.36], [0.35, 0.36], [0.35, 0.925], [0.335, 0.925]], 0.013, 1, 4);
  g.color(CHROME);
  hull.sidePanel(g, [[0.17, 0.79], [0.29, 0.79], [0.29, 0.815], [0.17, 0.815]], 0.024, 1, 1);
  // bonnet crease
  g.color(CHROME).tube([[0, hull.top(0, -1.42) + 0.01, -1.42], [0, hull.top(0, -1.1) + 0.012, -1.1], [0, hull.top(0, -0.72) + 0.012, -0.72]], [0.012, 0.012, 0.006], 5);

  // wheel wells
  g.color('#2a2833');
  for (const z of [-0.94, 0.94]) {
    for (const x of [-1, 1]) {
      g.push().move(x * 0.6, 0.3, z).rotZ(Math.PI / 2).cyl(0, -0.083, 0, 0.166, 0.315, 0.315, 18, true, true);
      g.pop();
    }
  }

  // face
  for (const x of [-0.375, 0.375]) {
    lamp(g, x, 0.625, -1.468, -1, 0.128, '#fff1c8', 1);
    lamp(g, x * 1.02, 0.44, -1.468, -1, 0.045, '#f0933a', 0.4);
  }
  g.color(CHROME);
  for (let i = 0; i < 3; i++) g.box(0, 0.575 + i * 0.045, -1.51, 0.38 - Math.abs(i - 1) * 0.06, 0.017, 0.03);
  g.push().move(0, 0.7, -1.5).rotX(-Math.PI / 2).cyl(0, 0, 0, 0.03, 0.045, 0.04, 12);
  g.pop();
  const bumper = (z: number, s: number) =>
    g.tube([[-0.61, 0.36, z - s * 0.12], [-0.5, 0.36, z], [0, 0.36, z + s * 0.03], [0.5, 0.36, z], [0.61, 0.36, z - s * 0.12]], [0.028, 0.036, 0.036, 0.036, 0.028], 7);
  g.color(CHROME);
  bumper(-1.55, -1);
  bumper(1.53, 1);

  // tail
  for (const x of [-0.45, 0.45]) {
    lamp(g, x, 0.63, 1.455, 1, 0.062, '#e2402e', 1);
    lamp(g, x, 0.505, 1.46, 1, 0.045, '#f0933a', 0.4);
  }
  g.color(CHROME).box(0, 0.735, 1.485, 0.16, 0.03, 0.03);
  g.color('#4a4852').tube([[0.34, 0.24, 1.2], [0.34, 0.235, 1.56]], [0.024, 0.026], 7, true);

  // fender mirrors, as on cars of the time
  g.color(CHROME);
  for (const x of [-1, 1]) {
    const y = hull.top(0.52, -0.82);
    g.tube([[x * 0.52, y - 0.01, -0.82], [x * 0.55, y + 0.12, -0.8]], [0.01, 0.008], 5);
    g.push().move(x * 0.56, y + 0.15, -0.79).rotX(Math.PI / 2).cyl(0, -0.025, 0, 0.05, 0.05, 0.055, 12, true, true);
    g.pop();
  }

  if (luggage) {
    // roof rack with a wicker case, a wrapped bundle and a rolled mat
    g.color(CHROME);
    for (const x of [-0.4, 0.4]) {
      g.tube([[x, 1.47, -0.08], [x, 1.47, 0.72]], [0.013], 5);
      for (const z of [0, 0.62]) g.cyl(x, 1.35, z, 0.12, 0.012, 0.012, 5);
    }
    for (const z of [-0.06, 0.12, 0.32, 0.52, 0.7]) g.tube([[-0.4, 1.47, z], [0.4, 1.47, z]], [0.011], 5);
    g.color('#a9764a').box(-0.14, 1.575, 0.16, 0.5, 0.18, 0.34);
    g.color('#6d4530').box(-0.26, 1.576, 0.16, 0.035, 0.19, 0.35).box(-0.02, 1.576, 0.16, 0.035, 0.19, 0.35);
    g.blob(0.25, 1.585, 0.15, 0.165, 0.125, 0.165, null, 0, '#5d8f74', '#3e6a58');
    g.color('#4c7a64').blob(0.21, 1.71, 0.15, 0.055, 0.04, 0.03, null, 0, '#5d8f74', '#4c7a64', 0).blob(0.29, 1.71, 0.15, 0.055, 0.04, 0.03, null, 0, '#5d8f74', '#4c7a64', 0);
    g.color('#dcc27c').push().move(-0.36, 1.55, 0.54).rotZ(-Math.PI / 2).cyl(0, 0, 0, 0.72, 0.072, 0.072, 10, true, true);
    g.pop();
    g.color('#b84a34').push().move(-0.22, 1.55, 0.54).rotZ(-Math.PI / 2).cyl(0, 0, 0, 0.035, 0.077, 0.077, 10).cyl(0, 0.4, 0, 0.035, 0.077, 0.077, 10);
    g.pop();
  }
  body.add(shadowed(new THREE.Mesh(g.geometry(), m.paint)));

  const s = new Geo(16, true);
  s.color('#ffffff', 0.6);
  s.card(0, 0.52, 1.515, 0.3, 0.15, atlasRect('plate'));
  s.push().move(0, 0.47, -1.535).rotY(Math.PI).card(0, 0, 0, 0.27, 0.135, atlasRect('plate'));
  s.pop();
  body.add(new THREE.Mesh(s.geometry(), m.signs));

  const wheels: THREE.Object3D[] = [];
  const steer: THREE.Object3D[] = [];
  for (const [x, z] of [[-0.6, -0.94], [0.6, -0.94], [-0.6, 0.94], [0.6, 0.94]]) {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.268, z);
    const w = wheelMesh(0.268, 0.17, paint, m.paint);
    pivot.add(w);
    group.add(pivot);
    wheels.push(w);
    if (z < 0) steer.push(pivot);
  }

  body.add(glowMesh([[-0.375, 0.625, -1.56, 0.62, '#ffe0a0'], [0.375, 0.625, -1.56, 0.62, '#ffe0a0'], [-0.45, 0.63, 1.54, 0.34, '#ff4a30'], [0.45, 0.63, 1.54, 0.34, '#ff4a30']], m.glow));
  const brake = glowMesh([[-0.45, 0.63, 1.55, 0.62, '#ff5a3a'], [0.45, 0.63, 1.55, 0.62, '#ff5a3a']], m.glow);
  brake.visible = false;
  body.add(brake);
  return { group, body, wheels, steer, brake, length: 3 };
}

/** Kei truck with crates in the bed, for oncoming traffic. */
export function buildKeiTruck(paint: string, m: RigMaterials): Rig {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const g = new Geo(3000);
  const cab = new Hull(
    [[-1.6, 0.6, 0.34, 0.95], [-1.56, 0.66, 0.3, 1.05], [-1.4, 0.69, 0.28, 1.4], [-1.2, 0.7, 0.28, 1.68], [-0.7, 0.7, 0.28, 1.74], [-0.5, 0.69, 0.3, 1.72]],
    6, 0.07,
  );
  g.color(paint);
  cab.skin(g, 24);
  g.color(GLASS);
  cab.sidePanel(g, [[-1.36, 1.02], [-0.66, 1.02], [-0.66, 1.5], [-1.16, 1.5]]);
  cab.topPanel(g, -1.52, -1.24, 0.58, 0.54, 0.012, 0.3, -0.95);
  g.color('#a9c6cf', 0.2);
  cab.sidePanel(g, [[-1.12, 1.04], [-1.02, 1.04], [-0.88, 1.48], [-0.96, 1.48]], 0.017, 1, 3);
  g.color('#3a3441', 0.3);
  cab.sidePanel(g, [[-0.62, 0.42], [-0.605, 0.42], [-0.605, 1.56], [-0.62, 1.56]], 0.013, 1, 4);
  for (const x of [-0.46, 0.46]) lamp(g, x, 0.68, -1.6, -1, 0.115, '#fff1c8', 1);
  g.color('#4a4852').box(0, 0.42, -1.6, 1.3, 0.14, 0.08);
  // bed
  g.color(paint).box(0, 0.6, 0.55, 1.36, 0.08, 1.98);
  for (const x of [-0.67, 0.67]) g.box(x, 0.77, 0.55, 0.045, 0.3, 1.98);
  g.box(0, 0.77, 1.53, 1.36, 0.3, 0.045);
  g.color('#4a4852').box(0, 0.44, 0.5, 0.8, 0.22, 2.1);
  g.color('#8b6244');
  for (const x of [-0.6, 0.6]) for (const z of [-0.36]) g.box(x, 1.15, z, 0.05, 1.0, 0.05);
  g.box(0, 1.62, -0.36, 1.25, 0.05, 0.05);
  const crops: [string, string][] = [['#f3a03a', '#d97f26'], ['#8fbf5e', '#5d8f45'], ['#f4eedd', '#d8cfb6'], ['#d2452f', '#a8352a']];
  for (let i = 0; i < 6; i++) {
    const x = i % 2 ? 0.32 : -0.32;
    const z = -0.02 + Math.floor(i / 2) * 0.55;
    g.color('#b98d63').box(x, 0.78, z, 0.56, 0.3, 0.48);
    const [a, b] = crops[i % 4];
    for (let j = 0; j < 6; j++) g.blob(x - 0.17 + (j % 3) * 0.17, 0.95, z - 0.1 + Math.floor(j / 3) * 0.2, 0.1, 0.1, 0.1, null, 0, a, b, 0);
  }
  for (const x of [-0.56, 0.56]) lamp(g, x, 0.6, 1.54, 1, 0.06, '#e2402e', 1);
  body.add(shadowed(new THREE.Mesh(g.geometry(), m.paint)));
  const s = new Geo(8, true);
  s.color('#ffffff', 0.6).push().move(0, 0.5, -1.65).rotY(Math.PI).card(0, 0, 0, 0.3, 0.15, atlasRect('plate'));
  s.pop();
  body.add(new THREE.Mesh(s.geometry(), m.signs));
  const wheels: THREE.Object3D[] = [];
  for (const [x, z] of [[-0.58, -1.0], [0.58, -1.0], [-0.58, 0.95], [0.58, 0.95]]) {
    const w = wheelMesh(0.27, 0.17, '#c9c6bc', m.paint);
    w.position.set(x, 0.27, z);
    group.add(w);
    wheels.push(w);
  }
  body.add(glowMesh([[-0.46, 0.68, -1.7, 1.0, '#ffe0a0'], [0.46, 0.68, -1.7, 1.0, '#ffe0a0'], [-0.56, 0.6, 1.62, 0.3, '#ff4a30'], [0.56, 0.6, 1.62, 0.3, '#ff4a30']], m.glow));
  return { group, body, wheels, steer: [], brake: null, length: 3.2 };
}

/** Round-nosed country bus. */
export function buildBus(paint: string, m: RigMaterials): Rig {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const g = new Geo(4000);
  const coach = new Hull(
    [[-1.6, 0.96, 0.5, 2.1], [-1.5, 1.02, 0.46, 2.42], [-1.1, 1.06, 0.44, 2.62], [0, 1.07, 0.44, 2.68], [2.4, 1.07, 0.44, 2.66], [3.2, 1.03, 0.48, 2.52], [3.42, 0.92, 0.6, 2.2]],
    5.5, 0.06,
  );
  const nose = new Hull([[-3.0, 0.5, 0.62, 1.16], [-2.92, 0.62, 0.52, 1.3], [-2.6, 0.72, 0.46, 1.42], [-1.9, 0.84, 0.44, 1.52], [-1.4, 0.9, 0.44, 1.56]], 3.4, 0.08);
  g.color(CREAM);
  coach.skin(g, 26);
  g.color(paint);
  nose.skin(g);
  coach.sidePanel(g, [[-1.5, 0.62], [3.3, 0.62], [3.3, 1.16], [-1.5, 1.16]], 0.01, 12, 2);
  g.color(CHROME);
  coach.sidePanel(g, [[-1.5, 1.17], [3.32, 1.17], [3.32, 1.22], [-1.5, 1.22]], 0.016, 12, 1);
  g.color(GLASS).fxv(0, 0.75, 0);
  // lit saloon windows at night
  g.color('#e9cf94');
  for (let i = 0; i < 6; i++) {
    const z = -0.95 + i * 0.7;
    coach.sidePanel(g, [[z, 1.42], [z + 0.58, 1.42], [z + 0.58, 2.1], [z, 2.1]], 0.012, 3, 2);
  }
  g.fxv().color(GLASS);
  coach.topPanel(g, -1.6, -1.45, 0.82, 0.8, 0.02, 0.15, -1);
  g.poly([[0.84, 1.55, -1.63], [-0.84, 1.55, -1.63], [-0.8, 2.12, -1.6], [0.8, 2.12, -1.6]]);
  g.color('#a9c6cf', 0.2).poly([[0.4, 1.57, -1.645], [0.22, 1.57, -1.645], [0.42, 2.1, -1.61], [0.58, 2.1, -1.61]]);
  for (const x of [-1, 1]) {
    g.color(paint).blob(x * 0.78, 0.72, -2.35, 0.26, 0.36, 0.62, null, 0, paint, paint, 2);
    lamp(g, x * 0.7, 0.98, -2.86, -1, 0.15, '#fff1c8', 1);
    lamp(g, x * 0.78, 0.8, 3.42, 1, 0.08, '#e2402e', 1);
  }
  g.color(CHROME);
  for (let i = 0; i < 6; i++) g.box(-0.3 + i * 0.12, 0.92, -3.02, 0.035, 0.44, 0.03);
  g.tube([[-0.95, 0.46, -2.95], [-0.7, 0.46, -3.12], [0.7, 0.46, -3.12], [0.95, 0.46, -2.95]], [0.05], 7);
  g.color(paint).box(0, 2.5, -1.42, 0.9, 0.26, 0.1);
  body.add(shadowed(new THREE.Mesh(g.geometry(), m.paint)));
  const wheels: THREE.Object3D[] = [];
  for (const [x, z] of [[-0.9, -2.3], [0.9, -2.3], [-0.93, 2.1], [0.93, 2.1]]) {
    const w = wheelMesh(0.42, 0.24, '#d8d2c2', m.paint);
    w.position.set(x, 0.42, z);
    group.add(w);
    wheels.push(w);
  }
  body.add(glowMesh([[-0.7, 0.98, -3.0, 1.2, '#ffe0a0'], [0.7, 0.98, -3.0, 1.2, '#ffe0a0'], [0, 1.8, 1, 3.2, '#c98a4a']], m.glow));
  return { group, body, wheels, steer: [], brake: null, length: 6.4 };
}

/** Two-car local train in Shōnan orange and green, the Tōkaidō Line's own colours. */
export function buildTrain(m: { paint: THREE.Material; glow: THREE.Material }) {
  const group = new THREE.Group();
  const g = new Geo(6000);
  const green = '#2f6b55';
  const orange = '#e07a34';
  for (let c = 0; c < 2; c++) {
    const z0 = c * 17.4;
    const z1 = z0 + 16.8;
    const mid = (z0 + z1) / 2;
    const len = z1 - z0;
    g.color('#3a3944').box(0, 0.62, mid, 2.3, 0.5, len - 1.2);
    for (const b of [z0 + 2.6, z1 - 2.6]) {
      g.color('#33323c').box(0, 0.45, b, 2.2, 0.5, 2.6);
      for (const x of [-0.75, 0.75]) for (const d of [-0.9, 0.9]) {
        g.push().move(x, 0.42, b + d).rotZ(Math.PI / 2).color('#55535f').cyl(0, -0.07, 0, 0.14, 0.42, 0.42, 14, true, true);
        g.pop();
      }
    }
    g.color(green).box(0, 1.3, mid, 2.86, 0.95, len);
    g.color(orange).box(0, 2.3, mid, 2.86, 1.08, len);
    g.color(green).box(0, 3.0, mid, 2.86, 0.34, len);
    g.color('#a7a9a8').box(0, 3.26, mid, 2.5, 0.2, len - 0.3).box(0, 3.4, mid, 1.9, 0.12, len - 0.6);
    for (let i = 0; i < 3; i++) g.color('#c5c6c0').box(0, 3.55, mid + (i - 1) * 4, 1.1, 0.24, 1.6);
    for (const x of [-1.44, 1.44]) {
      const n = 9;
      for (let i = 0; i < n; i++) {
        const z = z0 + 1.6 + (i * (len - 3.2)) / (n - 1);
        const door = i === 1 || i === 7;
        g.color(door ? '#d8c08a' : '#ffe2a6', 0.7).fxv(0, 0.8, 0).box(x, door ? 2.05 : 2.35, z, 0.03, door ? 1.7 : 0.78, door ? 1.0 : 1.18);
        g.fxv();
      }
    }
    for (const [z, d] of [[z0 - 0.01, -1], [z1 + 0.01, 1]] as const) {
      g.color(GLASS).box(-0.72, 2.42, z, 0.9, 0.78, 0.04).box(0.72, 2.42, z, 0.9, 0.78, 0.04);
      g.color(orange).box(0, 1.95, z, 0.72, 1.7, 0.03);
      lamp(g, 0, 3.02, z, d, 0.17, '#fff1c8', 1);
      for (const x of [-1, 1]) lamp(g, x, 1.35, z, d, 0.11, '#e2402e', 0.5);
      g.color('#3a3944').box(0, 0.72, z + d * 0.2, 0.5, 0.3, 0.5);
    }
  }
  // pantograph
  g.color('#3a3944');
  for (const x of [-0.5, 0.5]) {
    g.tube([[x, 3.5, 5.2], [x * 0.8, 4.3, 4.4], [x, 5.02, 5.2]], [0.035], 5);
  }
  g.box(0, 5.05, 5.2, 1.5, 0.05, 0.16);
  const mesh = shadowed(new THREE.Mesh(g.geometry(), m.paint));
  mesh.frustumCulled = false;
  group.add(mesh);
  group.add(glowMesh([[0, 3.02, -0.3, 1.8, '#ffe0a0']], m.glow));
  return { group, length: 34.2 };
}

export interface Cockpit {
  group: THREE.Group;
  wheel: THREE.Object3D;
  needle: THREE.Object3D;
  charm: THREE.Object3D;
}

/** What the driver sees: bonnet, painted dash, thin-rimmed wheel and a shrine charm on the mirror. */
export function buildCockpit(paint: string, m: RigMaterials): Cockpit {
  const group = new THREE.Group();
  const g = new Geo(3000);
  const low = mixRGB(hex(paint), hex('#2b2a3a'), 0.3);
  const nose = new Hull(
    [[-1.5, 0.4, 0.42, 0.66], [-1.465, 0.51, 0.33, 0.745], [-1.36, 0.595, 0.27, 0.815], [-1.12, 0.65, 0.245, 0.87], [-0.8, 0.672, 0.24, 0.905], [-0.55, 0.68, 0.24, 0.915]],
    3.5, 0.05,
  );
  g.color(paint);
  nose.skin(g);
  g.color(CHROME).tube([[0, nose.top(0, -1.42) + 0.01, -1.42], [0, nose.top(0, -1.1) + 0.012, -1.1], [0, nose.top(0, -0.72) + 0.012, -0.72]], [0.012, 0.012, 0.006], 5);
  for (const x of [-1, 1]) {
    const y = nose.top(0.52, -0.82);
    g.tube([[x * 0.52, y - 0.01, -0.82], [x * 0.55, y + 0.12, -0.8]], [0.01, 0.008], 5);
    g.push().move(x * 0.56, y + 0.15, -0.79).rotX(Math.PI / 2).cyl(0, -0.025, 0, 0.05, 0.05, 0.055, 12, true, true);
    g.pop();
  }
  // dash
  g.color('#4a4353').box(0, 0.925, -0.52, 1.14, 0.03, 0.2);
  g.color(paint).poly([[-0.57, 0.72, -0.4], [0.57, 0.72, -0.4], [0.57, 0.92, -0.43], [-0.57, 0.92, -0.43]]);
  g.color(low).poly([[-0.57, 0.5, -0.44], [0.57, 0.5, -0.44], [0.57, 0.72, -0.4], [-0.57, 0.72, -0.4]]);
  g.color(CHROME).box(0, 0.72, -0.395, 1.14, 0.012, 0.012);
  // radio with a lit dial
  g.color('#38333f').box(-0.06, 0.82, -0.41, 0.26, 0.09, 0.03);
  g.color('#ffcf83').fxv(0, 1, 0).box(-0.06, 0.835, -0.392, 0.17, 0.034, 0.006);
  g.fxv().color('#b8452f').box(-0.02, 0.835, -0.388, 0.005, 0.034, 0.004);
  for (const x of [-0.17, 0.05]) {
    g.push().move(x, 0.82, -0.392).rotX(Math.PI / 2).color(CREAM).cyl(0, 0, 0, 0.016, 0.015, 0.013, 10);
    g.pop();
  }
  // speedometer
  g.push().move(0.27, 0.86, -0.405).rotX(Math.PI / 2 - 0.1);
  g.color(CHROME).cyl(0, 0, 0, 0.022, 0.08, 0.077, 24);
  g.color('#fff0cf').fxv(0, 0.85, 0).cyl(0, 0.021, 0, 0.003, 0.069, 0.069, 24);
  g.color('#3a3441').fxv(0, 0.2, 0);
  for (let i = 0; i <= 8; i++) {
    const a = -2.25 + (i / 8) * 4.5;
    g.push().rotY(-a).box(0, 0.026, -0.056, 0.0045, 0.002, i % 2 ? 0.009 : 0.016);
    g.pop();
  }
  g.pop();
  g.fxv();
  // screen surround
  g.color(CREAM);
  for (const x of [-1, 1]) {
    bar4(g, [x * 0.575, 0.93, -0.66], [x * 0.53, 1.39, -0.14], 0.026, 0.026);
    bar4(g, [x * 0.53, 1.39, -0.14], [x * 0.53, 1.41, 0.6], 0.04, 0.04);
    g.color(paint);
    bar4(g, [x * 0.585, 0.9, -0.64], [x * 0.585, 0.9, 0.6], 0.05, 0.06);
    g.color(CREAM);
  }
  bar4(g, [-0.52, 1.385, -0.12], [0.52, 1.385, -0.12], 0.06, 0.05);
  g.color('#e9dcc0').poly([[-0.52, 1.41, 0.6], [-0.52, 1.41, -0.14], [0.52, 1.41, -0.14], [0.52, 1.41, 0.6]]);
  g.color('#4a4353').box(0, 1.342, -0.27, 0.17, 0.046, 0.018);
  g.color('#bfd0d3').box(0, 1.342, -0.26, 0.157, 0.035, 0.003);
  g.color('#4a4353').cyl(0, 1.36, -0.262, 0.03, 0.005, 0.005, 5);
  group.add(new THREE.Mesh(g.geometry(), m.paint));

  const wheel = new THREE.Group();
  const w = new Geo(600);
  const ring: V3[] = [];
  for (let i = 0; i <= 30; i++) ring.push([Math.cos((i / 30) * TAU) * 0.165, Math.sin((i / 30) * TAU) * 0.165, 0]);
  w.color('#f1e4c8').tube(ring, [0.0095], 7);
  w.color(CHROME);
  for (const a of [0.12, Math.PI - 0.12, -Math.PI / 2]) bar4(w, [0, 0, -0.012], [Math.cos(a) * 0.16, Math.sin(a) * 0.16, 0], 0.012, 0.007);
  w.push().rotX(Math.PI / 2).color(paint).cyl(0, -0.02, 0, 0.026, 0.036, 0.03, 16).color(CREAM).cyl(0, 0.006, 0, 0.003, 0.016, 0.016, 12);
  w.pop();
  const wm = new THREE.Mesh(w.geometry(), m.paint);
  wheel.add(wm);
  const column = new THREE.Group();
  column.position.set(0.27, 0.865, -0.27);
  column.rotation.x = -0.42;
  column.add(wheel);
  group.add(column);

  const needle = new THREE.Group();
  const n = new Geo(32);
  n.color('#d2402c').fxv(0, 0.6, 0).box(0, 0.024, 0, 0.004, 0.026, 0.003);
  const holder = new THREE.Group();
  holder.position.set(0.27, 0.862, -0.374);
  holder.rotation.x = -0.1;
  needle.add(new THREE.Mesh(n.geometry(), m.paint));
  holder.add(needle);
  group.add(holder);

  // omamori
  const charm = new THREE.Group();
  charm.position.set(0, 1.322, -0.258);
  charm.scale.setScalar(0.92);
  const c = new Geo(128);
  c.color('#e8c25a').box(0, -0.02, 0, 0.004, 0.045, 0.004);
  c.color('#c93b2c').box(0, -0.075, 0, 0.04, 0.056, 0.011).box(0, -0.043, 0, 0.026, 0.012, 0.01);
  c.color('#e8c25a').box(0, -0.076, 0.0062, 0.017, 0.036, 0.001).box(0, -0.047, 0.006, 0.02, 0.005, 0.002);
  c.color('#fbf3e2').box(-0.008, -0.04, 0.004, 0.006, 0.02, 0.004).box(0.008, -0.04, 0.004, 0.006, 0.02, 0.004);
  charm.add(new THREE.Mesh(c.geometry(), m.paint));
  group.add(charm);
  return { group, wheel, needle, charm };
}

function bar4(g: Geo, a: V3, b: V3, w: number, h: number) {
  const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l = Math.hypot(...d);
  const flat = Math.hypot(d[0], d[2]);
  g.push().move(a[0], a[1], a[2]).rotY(flat < 1e-5 ? 0 : Math.atan2(d[0], d[2])).rotX(-Math.atan2(d[1], flat)).box(0, 0, l / 2, w, h, l);
  g.pop();
}

/** Pale wedges of light ahead of the car, visible in mist, snow and dark. */
export function buildBeams() {
  const pos: number[] = [];
  const a: number[] = [];
  const idx: number[] = [];
  for (const x of [-0.375, 0.375]) {
    const seg = 10;
    const o = pos.length / 3;
    for (let i = 0; i <= seg; i++) {
      const t = (i / seg) * TAU;
      pos.push(x + Math.cos(t) * 0.09, 0.625 + Math.sin(t) * 0.09, -1.55);
      a.push(1);
      pos.push(x * 2.2 + Math.cos(t) * 1.9, 0.5 + Math.sin(t) * 0.75, -12);
      a.push(0);
    }
    for (let i = 0; i < seg; i++) idx.push(o + i * 2, o + i * 2 + 1, o + i * 2 + 2, o + i * 2 + 1, o + i * 2 + 3, o + i * 2 + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aA', new THREE.Float32BufferAttribute(a, 1));
  g.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uNight: L.night } as Record<string, THREE.IUniform>,
    vertexShader: `attribute float aA; varying float vA; void main(){ vA=aA; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `varying float vA; uniform float uNight; void main(){ gl_FragColor=vec4(vec3(1.,.88,.62)*vA*vA*.17*uNight,0.); }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcColorFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.renderOrder = 82;
  return mesh;
}

export function disposeRig(r: Rig | { group: THREE.Group }) {
  r.group.traverse((o) => {
    if (o instanceof THREE.Mesh) o.geometry.dispose();
  });
  r.group.removeFromParent();
}
