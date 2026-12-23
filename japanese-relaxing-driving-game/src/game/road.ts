import { COUNT, STATIONS } from './stations';
import { clamp, hex, lerp, mixRGB, mod, noise2, smooth, TAU, type RGB } from './util';

/** Length of the road that belongs to one station, in metres. */
export const LEG = 1500;
/** Half-width of the asphalt. */
export const EDGE = 3.3;
/** Centre of the left lane (Japan drives on the left). */
export const LANE = -1.62;
export const TRIP = LEG * COUNT;

const STEP = 2;
const BLEND = 110;

// Level crossing on the Hara plain, and the two bridges.
export const CROSSING_LEG = 3;
export const CROSSING_AT = 560;
export const BRIDGES: Record<number, { at: number; half: number; rise: number }> = {
  0: { at: 232, half: 15, rise: 1.7 },
  9: { at: 985, half: 27, rise: 1.5 },
};

export const legIndex = (s: number) => Math.floor(s / LEG);
export const stationOf = (s: number) => mod(legIndex(s), COUNT);
export const stopAt = (leg: number) => leg * LEG + STATIONS[mod(leg, COUNT)].stop;

export interface Mix {
  a: number;
  b: number;
  f: number;
}

/** Which two stations a point on the road lies between, and how far. */
export function mixAt(s: number, reach = BLEND, out: Mix = { a: 0, b: 0, f: 0 }): Mix {
  const n = Math.round(s / LEG);
  const d = s - n * LEG;
  if (Math.abs(d) < reach) {
    out.a = mod(n - 1, COUNT);
    out.b = mod(n, COUNT);
    out.f = smooth(-reach, reach, d);
  } else {
    out.a = out.b = stationOf(s);
    out.f = 0;
  }
  return out;
}

const mTmp: Mix = { a: 0, b: 0, f: 0 };

// --- plan: heading and position --------------------------------------------

/** Heading in radians. 0 looks down -Z and positive turns left. */
function headingAt(s: number) {
  const leg = legIndex(s);
  const m = mixAt(s, 200, mTmp);
  const amp = lerp(STATIONS[m.a].curve, STATIONS[m.b].curve, m.f);
  // straighten out around rest stops so every view is composed
  const calm =
    smooth(60, 340, Math.abs(s - stopAt(leg - 1))) *
    smooth(60, 340, Math.abs(s - stopAt(leg))) *
    smooth(60, 340, Math.abs(s - stopAt(leg + 1)));
  return (
    calm * amp * (0.46 * Math.sin((TAU * s) / 1240 + 0.6) + 0.1 * Math.sin((TAU * s) / 437 + 2.1))
  );
}

const fx: number[] = [0];
const fz: number[] = [0];
const bx: number[] = [0];
const bz: number[] = [0];

function grow(i: number) {
  while (fx.length <= i + 1) {
    const n = fx.length;
    const h = headingAt((n - 0.5) * STEP);
    fx.push(fx[n - 1] - Math.sin(h) * STEP);
    fz.push(fz[n - 1] - Math.cos(h) * STEP);
  }
}
function growBack(i: number) {
  while (bx.length <= i + 1) {
    const n = bx.length;
    const h = headingAt(-(n - 0.5) * STEP);
    bx.push(bx[n - 1] + Math.sin(h) * STEP);
    bz.push(bz[n - 1] + Math.cos(h) * STEP);
  }
}

export interface Pose {
  x: number;
  y: number;
  z: number;
  h: number;
}

/** World position of road coordinate s (along), u (metres right of centre). */
export function roadPoint(s: number, u: number, out: Pose = { x: 0, y: 0, z: 0, h: 0 }): Pose {
  let x: number;
  let z: number;
  if (s >= 0) {
    const i = Math.floor(s / STEP);
    grow(i);
    const f = s / STEP - i;
    x = lerp(fx[i], fx[i + 1], f);
    z = lerp(fz[i], fz[i + 1], f);
  } else {
    const i = Math.floor(-s / STEP);
    growBack(i);
    const f = -s / STEP - i;
    x = lerp(bx[i], bx[i + 1], f);
    z = lerp(bz[i], bz[i + 1], f);
  }
  const h = headingAt(s);
  out.x = x + Math.cos(h) * u;
  out.z = z - Math.sin(h) * u;
  out.h = h;
  return out;
}

export const heading = headingAt;
export const curvature = (s: number) => (headingAt(s + 3) - headingAt(s - 3)) / 6;

/** Finds road coordinates for a world position, starting from a guess. */
export function project(x: number, z: number, guess: number): { s: number; u: number } {
  const p: Pose = { x: 0, y: 0, z: 0, h: 0 };
  let s = guess;
  for (let i = 0; i < 6; i++) {
    roadPoint(s, 0, p);
    const dx = x - p.x;
    const dz = z - p.z;
    s += clamp(-Math.sin(p.h) * dx - Math.cos(p.h) * dz, -60, 60);
  }
  roadPoint(s, 0, p);
  return { s, u: Math.cos(p.h) * (x - p.x) - Math.sin(p.h) * (z - p.z) };
}

// --- section: heights --------------------------------------------------------

const bell = (x: number, c: number, w: number) => {
  const d = Math.abs(x - c) / w;
  return d >= 1 ? 0 : 0.5 + 0.5 * Math.cos(Math.PI * d);
};

interface Land {
  road: (s: number, l: number) => number;
  /** Absolute ground height at lateral offset u. a = |u|. l = metres into the leg. */
  side: (s: number, u: number, a: number, ry: number, l: number) => number;
  grass: [RGB, RGB];
  earth: RGB;
  shore: RGB;
  asphalt: RGB;
}

const land = (
  road: Land['road'], side: Land['side'], g1: string, g2: string, earth: string, shore: string, asphalt: string,
): Land => ({ road, side, grass: [hex(g1), hex(g2)], earth: hex(earth), shore: hex(shore), asphalt: hex(asphalt) });

const LANDS: Land[] = [
  // Nihonbashi: a levee between the river and the town
  land(
    (s) => 4 + 0.2 * Math.sin(s / 70),
    (_s, u, a, ry) => {
      if (u < 0) {
        const bank = Math.max(-1.4, ry - Math.max(0, a - 6.4) * 0.5 - (a - EDGE) * 0.03);
        return lerp(bank, 2.8, smooth(98, 114, a));
      }
      return lerp(ry - (a - EDGE) * 0.03, 1.1, smooth(6.6, 15, a));
    },
    '#8db060', '#6f9a55', '#b59a70', '#c9b48a', '#8f8a90',
  ),
  // Hakone: the road clings to a wooded slope above the lake
  land(
    (_s, l) => 5 + 8 * bell(l, 430, 420) + 7 * smooth(1080, 1500, l),
    (s, u, a, ry) => {
      if (u < 0) {
        const d = Math.max(0, a - 5.6);
        return Math.max(-2.6, ry - d * (0.5 + 0.16 * noise2(s * 0.04, 3)) - d * d * 0.004);
      }
      const d = Math.max(0, a - 5);
      return ry + 27 * smooth(0, 100, d) + 0.16 * d + 3.4 * (noise2(s * 0.03, u * 0.05) - 0.4) * clamp(d / 16);
    },
    '#b9a45a', '#9a8a4c', '#8d6a4e', '#bfa680', '#837d84',
  ),
  // Mishima: a cedar avenue sunk between mossy banks
  land(
    (s, l) => lerp(12, 4, smooth(480, 1500, l)) + 1.1 * Math.sin(s / 95),
    (s, u, a, ry) =>
      ry - 0.3 * bell(a, 4.5, 1) + 2.2 * smooth(5.4, 17, a) + 5 * noise2(s * 0.02 + 40, u * 0.03) * smooth(12, 60, a) + 0.05 * Math.max(0, a - 16),
    '#83a06a', '#66895a', '#85735a', '#8a9a80', '#8b9290',
  ),
  // Hara: a causeway through flooded paddies
  land(
    (s) => 1.75 + 0.1 * Math.sin(s / 60),
    (_s, _u, a, ry) => lerp(ry, -0.45, smooth(4.6, 8.4, a)),
    '#8fbf5e', '#74ab54', '#a68a62', '#a68a62', '#8c8d92',
  ),
  // Kambara: a village on a gentle slope
  land(
    (s) => 6 + 1.6 * Math.sin(s / 130),
    (s, u, a, ry) => {
      const n = noise2(s * 0.03 + 9, u * 0.04) - 0.5;
      if (u < 0) return ry - 0.075 * Math.max(0, a - 26) + n * 2.4 * smooth(26, 60, a);
      return ry + 24 * smooth(30, 125, a) + n * 5 * smooth(26, 70, a);
    },
    '#8a8f86', '#777d78', '#6f6a68', '#8a8f86', '#7d8494',
  ),
  // Yui: a coast road under orange groves
  land(
    (s) => 7.2 + 1.2 * Math.sin(s / 140),
    (s, u, a, ry) => {
      if (u < 0) {
        const cliff = lerp(ry, 0.95, smooth(5.4, 13.5, a));
        return cliff - 2.7 * smooth(14 + 5 * noise2(s * 0.02, 1), 32, a);
      }
      const d = Math.max(0, a - 5);
      return ry + 33 * smooth(0, 85, d) + 0.14 * d + 4 * (noise2(s * 0.025, u * 0.05) - 0.45) * clamp(d / 14);
    },
    '#a3a65c', '#83934f', '#a8805e', '#dcbb8c', '#8a7f8a',
  ),
  // Mariko: rolling tea fields
  land(
    (s) => 8 + 2 * Math.sin(s / 150) + 0.8 * Math.sin(s / 61),
    (s, u, a, ry) =>
      ry + smooth(6, 44, a) * (8 * noise2(s * 0.009 + 5, u * 0.013) - 1.4 + 2 * Math.sin(s * 0.02 + u * 0.03)) + 0.035 * a,
    '#a3c862', '#83b254', '#a78a5c', '#b9a67a', '#8f9090',
  ),
  // Miya: a harbour front
  land(
    () => 2.5,
    (_s, u, a, ry) => (u < 0 ? lerp(ry - 0.02, -1.6, smooth(15.2, 16.4, a)) : ry - 0.02),
    '#a08d86', '#93817f', '#8d7a78', '#8a7a7e', '#7a7486',
  ),
  // Shōno: a holloway through bamboo
  land(
    (s) => 8 + 2.6 * Math.sin(s / 170),
    (s, u, a, ry) =>
      ry - 0.25 * bell(a, 4.3, 0.9) + 1.7 * smooth(4.8, 9.6, a) + 3.4 * noise2(s * 0.024 + 7, u * 0.04) * smooth(9, 50, a) + 0.05 * Math.max(0, a - 10),
    '#86a262', '#6d8c55', '#8a7a58', '#8d8a70', '#6d757a',
  ),
  // Kyoto: city streets and the Kamo river
  land(
    () => 3.2,
    (_s, _u, _a, ry) => ry - 0.02,
    '#93a070', '#7f9068', '#9a8a80', '#a89a90', '#93888f',
  ),
];

/** Slight arch over each bridge. */
function bridgeRise(s: number) {
  const b = BRIDGES[stationOf(s)];
  if (!b) return 0;
  return b.rise * bell(s - legIndex(s) * LEG, b.at, b.half + 26);
}

export function roadY(s: number) {
  const l = mod(s, LEG);
  const m = mixAt(s, BLEND, mTmp);
  const a = m.a;
  const b = m.b;
  const f = m.f;
  let y: number;
  if (a === b) {
    y = LANDS[a].road(s, l);
  } else {
    const near = l > LEG / 2;
    y = lerp(LANDS[a].road(s, near ? l : LEG), LANDS[b].road(s, near ? 0 : l), f);
  }
  return y + bridgeRise(s);
}

/** Width of the asphalt on the left, which widens at lay-bys. */
export function leftEdge(s: number) {
  const d = Math.abs(s - stopAt(legIndex(s)));
  return EDGE + 3.5 * (1 - smooth(15, 27, d));
}

/** 1 on the levelled ground beside a rest stop. */
export function padAt(s: number, u: number) {
  if (u > 0) return 0;
  const leg = legIndex(s);
  const k = mod(leg, COUNT);
  const d = Math.abs(s - stopAt(leg));
  const depth = k === 1 ? 14 : k === 5 ? 13.5 : k === 0 ? 11 : 21;
  return (1 - smooth(23, 33, d)) * (1 - smooth(depth, depth + 5, -u));
}

export function groundY(s: number, u: number, ry = roadY(s)) {
  const a = Math.abs(u);
  if (a <= EDGE) return ry;
  const l = mod(s, LEG);
  const m = mixAt(s, BLEND, mTmp);
  const { a: ka, b: kb, f } = m;
  const near = l > LEG / 2;
  let y: number;
  if (ka === kb) y = LANDS[ka].side(s, u, a, ry, l);
  else y = lerp(LANDS[ka].side(s, u, a, ry, near ? l : LEG), LANDS[kb].side(s, u, a, ry, near ? 0 : l), f);

  const pad = padAt(s, u);
  if (pad > 0) y = lerp(y, ry - 0.03, pad);

  const b = BRIDGES[stationOf(s)];
  if (b) y = lerp(y, -1.4, 1 - smooth(b.half - 1.5, b.half + 3.5, Math.abs(l - b.at)));
  if (stationOf(s) === CROSSING_LEG) {
    // the railway runs on a low embankment
    y = Math.max(y, lerp(y, ry - 0.05, 1 - smooth(2.4, 4.6, Math.abs(l - CROSSING_AT))));
  }
  return y;
}

const cTmp: RGB = [0, 0, 0];
export function groundColor(s: number, u: number, y: number, slope: number): RGB {
  const m = mixAt(s, BLEND, mTmp);
  const L = LANDS[m.a];
  const R = LANDS[m.b];
  const f = m.f;
  const n = noise2(s * 0.09 + 11, u * 0.12 + 5) * 0.6 + noise2(s * 0.35, u * 0.4) * 0.4;
  const ga = mixRGB(L.grass[0], L.grass[1], n);
  const gb = mixRGB(R.grass[0], R.grass[1], n);
  let c = mixRGB(ga, gb, f);
  const shore = mixRGB(L.shore, R.shore, f);
  const earth = mixRGB(L.earth, R.earth, f);
  c = mixRGB(c, earth, smooth(0.5, 0.95, slope) * 0.75);
  c = mixRGB(c, shore, 1 - smooth(0.7, 1.7, y));
  // trodden verge along the asphalt
  c = mixRGB(c, earth, (1 - smooth(EDGE + 0.1, EDGE + 1.1, Math.abs(u))) * 0.55);
  cTmp[0] = c[0];
  cTmp[1] = c[1];
  cTmp[2] = c[2];
  return cTmp;
}

export function asphaltColor(s: number): RGB {
  const m = mixAt(s, BLEND, mTmp);
  return mixRGB(LANDS[m.a].asphalt, LANDS[m.b].asphalt, m.f);
}

/** 0..1 snow lying on the ground. */
export function snowAt(s: number) {
  const m = mixAt(s, BLEND + 30, mTmp);
  return (m.a === 4 ? 1 - m.f : 0) + (m.b === 4 ? (m.a === 4 ? m.f : m.f) : 0);
}

/** Weight of one station's scenery at s. */
export function weightOf(k: number, s: number) {
  const m = mixAt(s, BLEND, mTmp);
  if (m.a === m.b) return m.a === k ? 1 : 0;
  return m.a === k ? 1 - m.f : m.b === k ? m.f : 0;
}
