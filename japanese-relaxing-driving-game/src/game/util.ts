export type RGB = [number, number, number];
export type RNG = () => number;

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

export const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const mod = (a: number, n: number) => ((a % n) + n) % n;
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Frame-rate independent easing towards a target. */
export const damp = (a: number, b: number, k: number, dt: number) => b + (a - b) * Math.exp(-k * dt);
export const wrapAngle = (a: number) => mod(a + Math.PI, TAU) - Math.PI;

export function rngFrom(seed: number): RNG {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(n: number) {
  let t = Math.imul(n ^ 0x5bd1e995, 0x27d4eb2d);
  t = Math.imul(t ^ (t >>> 15), 0x85ebca6b);
  t ^= t >>> 13;
  return (t >>> 0) / 4294967296;
}

/** Value noise, 0..1. */
export function noise1(x: number) {
  const i = Math.floor(x);
  const f = x - i;
  const t = f * f * (3 - 2 * f);
  return lerp(hash(i), hash(i + 1), t);
}

export function noise2(x: number, y: number) {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const fx = x - i;
  const fy = y - j;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash(i + j * 7919);
  const b = hash(i + 1 + j * 7919);
  const c = hash(i + (j + 1) * 7919);
  const d = hash(i + 1 + (j + 1) * 7919);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}

export function hex(h: string): RGB {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export const mixRGB = (a: RGB, b: RGB, t: number): RGB => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
];

export const pick = <T,>(r: RNG, list: readonly T[]): T => list[Math.floor(r() * list.length) % list.length];
export const range = (r: RNG, a: number, b: number) => a + (b - a) * r();
