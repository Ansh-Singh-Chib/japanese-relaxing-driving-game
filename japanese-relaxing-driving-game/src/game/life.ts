import * as THREE from 'three';
import { Geo, type V3 } from './geo';
import { CROSSING_AT, CROSSING_LEG, EDGE, LANE, LEG, legIndex, roadPoint, roadY, stopAt, type Pose } from './road';
import { L, look, printMaterial, U } from './shaders';
import { COUNT } from './stations';
import { clamp, damp, lerp, mod, pick, range, rngFrom, smooth, TAU } from './util';
import { buildBus, buildKeiCar, buildKeiTruck, buildTrain, disposeRig, type Rig, type RigMaterials } from './vehicles';

const inkFree = {
  blending: THREE.CustomBlending,
  blendSrc: THREE.SrcAlphaFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
} as const;
const screenBlend = {
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcColorFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
} as const;

// --- falling things: petals, leaves, snow, rain ------------------------------------------

function quads(n: number) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const r = rngFrom(n);
  const seed = new Float32Array(n * 4);
  for (let i = 0; i < seed.length; i++) seed[i] = r();
  g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
  g.instanceCount = 0;
  return g;
}

const WRAP = /* glsl */ `
vec3 wrap(vec3 p,vec3 b){ return mod(p-uC+b*.5,b)-b*.5+uC; }
`;

export class Weather {
  readonly group = new THREE.Group();
  private center = { value: new THREE.Vector3() };
  private vel = { value: new THREE.Vector3() };
  private kinds: { g: THREE.InstancedBufferGeometry; n: number; mesh: THREE.Mesh; amount: () => number }[] = [];
  /** Scaled down on small screens. */
  density = 1;

  constructor() {
    const common = {
      uTime: U.uTime, uC: this.center, uVel: this.vel, uCar: U.uCar, uCarSpeed: U.uCarSpeed, uWind: L.wind,
      uFog: L.fog, uFogD: L.fogD, uLight: L.light, uShade: L.shade, uInk: U.uInk,
    } as Record<string, THREE.IUniform>;

    const flutter = (n: number, a: string, b: string, size: number, fall: number, shape: string, amount: () => number) => {
      const g = quads(n);
      const m = new THREE.ShaderMaterial({
        uniforms: { ...common, uA: { value: new THREE.Color(a) }, uB: { value: new THREE.Color(b) } },
        vertexShader: /* glsl */ `
          attribute vec4 aSeed; varying vec2 vQ; varying vec3 vCol; varying float vF;
          uniform float uTime,uWind,uFogD,uCarSpeed; uniform vec3 uC,uCar,uA,uB,uLight,uShade;
          ${WRAP}
          void main(){
            float t=uTime; vec3 b=vec3(46.,15.,46.);
            vec3 p=aSeed.xyz*b+vec3(t*uWind*1.7,-t*${fall.toFixed(2)}*(.75+aSeed.w*.5),t*uWind*.6);
            p.x+=sin(t*1.1+aSeed.w*50.)*.7; p.z+=cos(t*.9+aSeed.x*50.)*.6;
            p=wrap(p,b);
            // the car leaves a swirl in its wake
            vec3 d=p-uCar-vec3(0.,.5,0.); float k=exp(-dot(d.xz,d.xz)*.16-d.y*d.y*.35)*min(uCarSpeed,16.)*.12;
            p+=vec3(normalize(d.xz+.01)*1.5,1.).xzy*k;
            float a1=t*(1.6+aSeed.x*2.4)+aSeed.y*40.,a2=t*(1.1+aSeed.z*2.)+aSeed.w*40.;
            vec3 ux=vec3(cos(a1),sin(a1)*sin(a2),sin(a1)*cos(a2)),uy=vec3(0.,cos(a2),-sin(a2));
            float s=${size.toFixed(3)}*(.7+aSeed.y*.6)*smoothstep(1.2,3.6,length(cameraPosition-p));
            vec3 w=p+ux*position.x*s+uy*position.y*s*1.25;
            vec3 n=cross(ux,uy);
            float dist=length(cameraPosition-w);
            vF=1.-exp(-pow(dist*uFogD,2.)); vQ=position.xy;
            vCol=mix(uA,uB,step(.5,aSeed.w))*mix(uShade,uLight,.62+.38*abs(n.y));
            gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);
          }`,
        fragmentShader: /* glsl */ `
          varying vec2 vQ; varying vec3 vCol; varying float vF; uniform vec3 uFog;
          void main(){ vec2 q=vQ; ${shape} gl_FragColor=vec4(mix(vCol,uFog,vF),0.); }`,
        side: THREE.DoubleSide,
      });
      this.add(g, n, m, amount);
    };
    const petal = `float n=max(0.,.34-abs(q.x)*1.3)*step(0.,q.y); if(length(vec2(q.x*1.25,q.y+n*.6))>.92-n*.5) discard;`;
    const leaf = `float a=atan(q.x,q.y); float r=.52+.40*pow(abs(cos(a*2.5)),2.2); if(length(q)>r) discard;`;
    flutter(520, '#f9d3da', '#f3b4c3', 0.058, 0.95, petal, () => look('petals'));
    flutter(200, '#d5472e', '#e79a3a', 0.1, 1.15, leaf, () => look('leaves'));

    const snow = new THREE.ShaderMaterial({
      uniforms: common,
      vertexShader: /* glsl */ `
        attribute vec4 aSeed; varying vec2 vQ; varying float vF;
        uniform float uTime,uWind,uCarSpeed; uniform vec3 uC,uCar;
        ${WRAP}
        void main(){
          float t=uTime; vec3 b=vec3(44.,17.,44.);
          vec3 p=aSeed.xyz*b+vec3(t*uWind*1.6,-t*(1.0+aSeed.w*.7),t*.25);
          p.x+=sin(t*.8+aSeed.w*60.)*.45; p.z+=cos(t*.7+aSeed.x*60.)*.45;
          p=wrap(p,b);
          vec3 d=p-uCar-vec3(0.,.6,0.); float k=exp(-dot(d.xz,d.xz)*.2-d.y*d.y*.4)*min(uCarSpeed,16.)*.09;
          p+=vec3(normalize(d.xz+.01)*1.3,.9).xzy*k;
          vec4 mv=viewMatrix*vec4(p,1.); float s=.030+.035*aSeed.y;
          mv.xy+=position.xy*s; vQ=position.xy; vF=smoothstep(.6,2.2,-mv.z)*(1.-smoothstep(16.,24.,-mv.z));
          gl_Position=projectionMatrix*mv;
        }`,
      fragmentShader: `varying vec2 vQ; varying float vF; void main(){ float d=length(vQ); if(d>1.) discard; gl_FragColor=vec4(vec3(.97,.98,1.),(1.-smoothstep(.72,1.,d))*vF*.95); }`,
      transparent: true, depthWrite: false, ...inkFree,
    });
    this.add(quads(1500), 1500, snow, () => look('snowfall'));

    // rain as Hiroshige cut it: fine straight ink lines at two slightly different angles
    const rain = new THREE.ShaderMaterial({
      uniforms: common,
      vertexShader: /* glsl */ `
        attribute vec4 aSeed; varying float vA; varying float vS;
        uniform float uTime; uniform vec3 uC,uVel;
        ${WRAP}
        void main(){
          vec3 b=vec3(36.,15.,36.);
          float set=step(.5,aSeed.w); vec3 v=vec3(mix(2.0,4.2,set),-15.-aSeed.y*4.,mix(1.2,-.6,set));
          vec3 p=wrap(aSeed.xyz*b+v*uTime,b);
          vec3 dir=normalize(v-uVel*.35);
          float len=mix(.55,1.15,aSeed.x);
          vec4 a=viewMatrix*vec4(p-dir*len,1.),c=viewMatrix*vec4(p+dir*len,1.);
          vec2 sd=normalize(c.xy/-c.z-a.xy/-a.z+1e-5); vec2 nr=vec2(-sd.y,sd.x);
          vec4 mv=mix(a,c,position.y*.5+.5); mv.xy+=nr*position.x*.0052*max(1.,-mv.z*.17);
          vA=smoothstep(1.,3.5,-mv.z)*(1.-smoothstep(13.,20.,-mv.z)); vS=set;
          gl_Position=projectionMatrix*mv;
        }`,
      fragmentShader: `varying float vA; varying float vS; uniform vec3 uInk; void main(){ gl_FragColor=vec4(mix(uInk,vec3(.95,.97,.96),vS),vA*mix(.34,.5,vS)); }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, ...inkFree,
    });
    this.add(quads(1500), 1500, rain, () => look('rain'));
  }

  private add(g: THREE.InstancedBufferGeometry, n: number, m: THREE.Material, amount: () => number) {
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    mesh.renderOrder = 90;
    this.kinds.push({ g, n, mesh, amount });
    this.group.add(mesh);
  }

  update(cam: THREE.Camera, ground: number, vel: THREE.Vector3) {
    const e = cam.matrixWorld.elements;
    this.center.value.set(cam.position.x - e[8] * 15, ground + 6.4, cam.position.z - e[10] * 15);
    this.vel.value.copy(vel);
    for (const k of this.kinds) {
      const a = k.amount() * this.density;
      k.g.instanceCount = Math.floor(k.n * clamp(a));
      k.mesh.visible = k.g.instanceCount > 0;
    }
  }

  dispose() {
    for (const k of this.kinds) {
      k.g.dispose();
      (k.mesh.material as THREE.Material).dispose();
    }
  }
}

// --- paper cranes -----------------------------------------------------------------------------

function craneGeometry() {
  const g = new Geo(64);
  const tri = (a: V3, b: V3, c: V3, tip = [0, 0, 0]) => {
    const first = g.nv;
    const n = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2])).normalize();
    [a, b, c].forEach((p, i) => {
      g.fxv(tip[i], 0, 0);
      g.vtx(p[0], p[1], p[2], n.x, n.y, n.z);
    });
    g.face(first, first + 1, first + 2);
  };
  g.color('#ffffff', 0.9);
  const F: V3 = [0, 0, -0.2];
  const B: V3 = [0, 0, 0.2];
  const T: V3 = [0, 0.13, 0];
  const D: V3 = [0, -0.09, 0];
  for (const s of [-1, 1]) {
    const S: V3 = [s * 0.09, 0.01, 0];
    tri(F, T, S);
    tri(T, B, S);
    tri(F, S, D);
    tri(S, B, D);
    // wing, folded once along its length
    g.color('#ffffff', 0.9);
    tri([s * 0.03, 0.09, -0.15], [s * 0.03, 0.12, 0.02], [s * 0.62, 0.12, 0.02], [0, 0, 1]);
    g.color('#e4e0d8', 0.9);
    tri([s * 0.03, 0.12, 0.02], [s * 0.03, 0.07, 0.17], [s * 0.62, 0.12, 0.02], [0, 0, 1]);
    g.color('#ffffff', 0.9);
  }
  g.color('#efeae0', 0.9);
  tri([-0.028, 0.02, -0.15], [0.028, 0.02, -0.15], [0, 0.32, -0.42]);
  tri([0, -0.03, -0.14], [0, 0.07, -0.12], [0, 0.32, -0.42]);
  tri([0, 0.32, -0.42], [0, 0.27, -0.385], [0, 0.23, -0.53]);
  tri([-0.028, 0.02, 0.15], [0.028, 0.02, 0.15], [0, 0.3, 0.46]);
  tri([0, -0.03, 0.14], [0, 0.07, 0.12], [0, 0.3, 0.46]);
  return g.geometry();
}

interface Crane {
  s: number;
  u: number;
  note: number;
  color: number;
  phase: number;
}
interface Follower {
  p: THREE.Vector3;
  v: THREE.Vector3;
  color: number;
  age: number;
  leaving: number;
}

const CRANE_COLORS = ['#e0523a', '#fbf3e2', '#4f7fb8', '#f0b440', '#f0a3b6', '#6fa37c'].map((c) => new THREE.Color(c));
const MAX = 56;

export class Cranes {
  readonly mesh: THREE.InstancedMesh;
  private list: Crane[] = [];
  private leg = NaN;
  private taken = new Set<string>();
  private flock: Follower[] = [];
  private d = new THREE.Object3D();

  constructor(private onCatch: (note: number, x: number) => void) {
    const mat = printMaterial({ crane: true, double: true });
    this.mesh = new THREE.InstancedMesh(craneGeometry(), mat, MAX);
    this.mesh.frustumCulled = false;
    this.mesh.layers.enable(1);
    this.mesh.setColorAt(0, CRANE_COLORS[0]);
  }

  /** Lines of cranes weave across the lane, a phrase of notes to each line. */
  private plan(leg: number) {
    this.list = [];
    for (const l of [leg - 1, leg, leg + 1]) {
      if (l < 0) continue;
      const r = rngFrom(l * 131 + 7);
      const stop = stopAt(l) - l * LEG;
      const k = mod(l, COUNT);
      for (let at = 90; at < LEG - 60; at += range(r, 118, 170)) {
        const n = 7 + Math.floor(r() * 4);
        const gap = 8.2;
        const end = at + n * gap;
        if (at < stop + 40 && end > stop - 45) continue;
        if (k === CROSSING_LEG && at < CROSSING_AT + 25 && end > CROSSING_AT - 45) continue;
        const kind = Math.floor(r() * 4);
        const ph = r() * TAU;
        const color = Math.floor(r() * CRANE_COLORS.length);
        const base = Math.floor(r() * 4);
        for (let i = 0; i < n; i++) {
          const f = i / (n - 1);
          let u = LANE;
          if (kind === 0) u = LANE + Math.sin(f * TAU + ph) * 1.0;
          else if (kind === 1) u = lerp(LANE - 0.7, 1.5, smooth(0, 1, f));
          else if (kind === 2) u = lerp(1.4, LANE, smooth(0, 1, f));
          const note = base + (kind === 2 ? n - i : kind === 0 ? Math.round(2.4 + 2.4 * Math.sin(f * TAU)) : i);
          this.list.push({ s: l * LEG + at + i * gap, u, note, color: (color + (i % 2 ? 1 : 0)) % CRANE_COLORS.length, phase: r() * TAU });
        }
      }
    }
  }

  reset() {
    this.taken.clear();
    this.leg = NaN;
  }

  update(dt: number, t: number, s: number, u: number, moving: boolean, car: THREE.Vector3, yaw: number) {
    const leg = legIndex(s);
    if (leg !== this.leg) {
      this.leg = leg;
      this.plan(leg);
    }
    const { d, mesh } = this;
    const p: Pose = { x: 0, y: 0, z: 0, h: 0 };
    let n = 0;
    for (const c of this.list) {
      const ds = c.s - s;
      if (ds < -12 || ds > 230 || n >= MAX - 14) continue;
      const key = `${c.s | 0}`;
      if (this.taken.has(key)) continue;
      const y = roadY(c.s) + 1.02 + Math.sin(t * 1.7 + c.phase) * 0.1;
      roadPoint(c.s, c.u, p);
      if (moving && Math.abs(ds) < 1.5 && Math.abs(c.u - u) < 1.25) {
        this.taken.add(key);
        this.onCatch(c.note, clamp(c.u / 3, -1, 1));
        this.flock.push({ p: new THREE.Vector3(p.x, y, p.z), v: new THREE.Vector3(0, 3.4, 0), color: c.color, age: 0, leaving: 0 });
        const live = this.flock.filter((f) => !f.leaving);
        if (live.length > 7) live[0].leaving = 0.001;
        continue;
      }
      d.position.set(p.x, y, p.z);
      d.rotation.set(0, p.h + Math.PI + Math.sin(t * 0.6 + c.phase) * 0.3, Math.sin(t * 1.3 + c.phase) * 0.08);
      d.scale.setScalar(0.92);
      d.updateMatrix();
      mesh.setMatrixAt(n, d.matrix);
      mesh.setColorAt(n, CRANE_COLORS[c.color]);
      n++;
    }
    // caught cranes keep the car company for a while
    let i = 0;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    for (const f of this.flock) {
      f.age += dt;
      const slot = i++;
      const side = slot % 2 ? 1 : -1;
      const row = Math.floor(slot / 2) + 1;
      const out = side * (1.15 + row * 0.62);
      const back = -0.6 + row * 0.95;
      const tx = car.x + Math.cos(yaw) * out - fx * back;
      const tz = car.z - Math.sin(yaw) * out - fz * back;
      const ty = car.y + 2.0 + row * 0.32 + Math.sin(t * 1.5 + slot * 1.9) * 0.2;
      if (f.leaving) {
        f.leaving += dt;
        f.v.y = damp(f.v.y, 5, 1.6, dt);
        f.v.x = damp(f.v.x, fx * 9 + side * 3, 1, dt);
        f.v.z = damp(f.v.z, fz * 9, 1, dt);
        f.p.addScaledVector(f.v, dt);
      } else {
        const k = smooth(0.1, 0.9, f.age) * 5.5;
        f.p.y += f.v.y * dt * (1 - smooth(0, 0.8, f.age));
        f.p.x = damp(f.p.x, tx, k + 1.5, dt);
        f.p.y = damp(f.p.y, ty, k * 0.6, dt);
        f.p.z = damp(f.p.z, tz, k + 1.5, dt);
      }
      if (n >= MAX) break;
      d.position.copy(f.p);
      d.rotation.set(-0.08, yaw, Math.sin(t * 1.2 + slot) * 0.12);
      d.scale.setScalar(0.72 * (1 - smooth(1.6, 3.4, f.leaving)));
      d.updateMatrix();
      mesh.setMatrixAt(n, d.matrix);
      mesh.setColorAt(n, CRANE_COLORS[f.color]);
      n++;
    }
    this.flock = this.flock.filter((f) => f.leaving < 3.4);
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

// --- oncoming traffic ---------------------------------------------------------------------------

interface Other {
  rig: Rig;
  s: number;
  u: number;
  v: number;
  cruise: number;
  greeted: boolean;
}

export class Traffic {
  readonly group = new THREE.Group();
  private pool: Rig[];
  private live: Other[] = [];
  private wait = 6;
  private r = rngFrom(88);

  constructor(m: RigMaterials) {
    this.pool = [
      buildKeiTruck('#f3efe4', m), buildBus('#c4513c', m), buildKeiCar('#7f9fb8', m, false), buildKeiTruck('#9fc0b4', m), buildBus('#3f6f8f', m), buildKeiCar('#e9dcc0', m, false),
    ];
    for (const p of this.pool) {
      p.group.visible = false;
      this.group.add(p.group);
    }
  }

  clear() {
    for (const o of this.live) o.rig.group.visible = false;
    this.live = [];
    this.wait = 8;
  }

  /** Nearest vehicle still ahead, for answering the horn. */
  nearest(s: number) {
    let best: Other | null = null;
    for (const o of this.live) if (o.s > s - 5 && (!best || o.s < best.s)) best = o;
    return best ? { gap: best.s - s, other: best } : null;
  }

  update(dt: number, s: number, u: number, gateShut: number | null) {
    this.wait -= dt;
    if (this.wait <= 0 && this.live.length < 2) {
      const free = this.pool.filter((p) => !this.live.some((o) => o.rig === p));
      const rig = pick(this.r, free);
      const at = s + range(this.r, 380, 470);
      if (!this.live.some((o) => Math.abs(o.s - at) < 60)) {
        const cruise = range(this.r, 8.5, 12);
        this.live.push({ rig, s: at, u: -LANE, v: cruise, cruise, greeted: false });
        rig.group.visible = true;
      }
      this.wait = range(this.r, 9, 24);
    }
    const p: Pose = { x: 0, y: 0, z: 0, h: 0 };
    for (const o of this.live) {
      let want = o.cruise;
      if (gateShut !== null && o.s > gateShut + 6) want = Math.min(want, Math.max(0, (o.s - gateShut - 10) * 0.5));
      // make room if the player wanders over the line
      const near = o.s - s;
      const over = near > 0 && near < 45 && u > -0.7;
      if (over) want = Math.min(want, Math.max(0, near - 9) * 0.35);
      o.v = damp(o.v, want, want < o.v ? 2.4 : 0.8, dt);
      o.u = damp(o.u, over ? EDGE - 0.75 : -LANE, 1.2, dt);
      o.s -= o.v * dt;
      roadPoint(o.s, o.u, p);
      const g = o.rig.group;
      g.position.set(p.x, roadY(o.s), p.z);
      g.rotation.set(-Math.atan((roadY(o.s - 1.5) - roadY(o.s + 1.5)) / 3), p.h + Math.PI, 0, 'YXZ');
      for (const w of o.rig.wheels) w.rotation.x -= (o.v * dt) / 0.3;
      if (o.s < s - 130) g.visible = false;
    }
    this.live = this.live.filter((o) => o.s >= s - 130);
  }

  dispose() {
    this.pool.forEach(disposeRig);
  }
}

// --- the level crossing at Hara ---------------------------------------------------------------------

export class Crossing {
  readonly group = new THREE.Group();
  private gates: THREE.Group[] = [];
  private lampsA: THREE.Object3D;
  private lampsB: THREE.Object3D;
  private train: ReturnType<typeof buildTrain>;
  private trainMat: THREE.ShaderMaterial;
  private leg = NaN;
  private t = 0;
  private x = 0;
  private dir = 1;
  private done = NaN;
  phase: 'idle' | 'warning' | 'train' | 'opening' = 'idle';
  /** 0 up, 1 across the road. */
  shut = 0;
  s = -1e6;

  constructor(m: RigMaterials, static_: THREE.Material) {
    this.trainMat = printMaterial({ gloss: true });
    this.train = buildTrain({ paint: this.trainMat, glow: m.glow });
    this.train.group.visible = false;

    const g = new Geo(3000);
    // ballast, sleepers, rails; X runs along the track
    g.color('#a39a92').poly([[-150, 0.02, 1.9], [-3.6, 0.02, 1.9], [-3.6, 0.02, -1.9], [-150, 0.02, -1.9]], true);
    g.poly([[3.6, 0.02, 1.9], [150, 0.02, 1.9], [150, 0.02, -1.9], [3.6, 0.02, -1.9]], true);
    g.color('#6b5548', 0.4);
    for (let x = -92; x <= 92; x += 0.95) if (Math.abs(x) > 3.6) g.box(x, 0.06, 0, 0.24, 0.1, 2.2);
    g.color('#7d6b5e', 0.5);
    for (const z of [-1.25, 0, 1.25]) g.box(0, 0.02, z, 7.0, 0.07, z === 0 ? 1.05 : 0.5);
    g.color('#6d6a74');
    for (const z of [-0.62, 0.62]) g.box(0, 0.12, z, 300, 0.1, 0.08);
    // overhead line
    for (const x of [-118, -84, -50, -17, 17, 50, 84, 118]) {
      g.color('#7f7a80').cyl(x, -1, -2.9, 7.6, 0.13, 0.1, 6).box(x, 5.7, -1.4, 0.08, 0.08, 3.1);
    }
    g.color('#3b3a47', 0.25).box(0, 5.35, 0, 300, 0.03, 0.03).box(0, 6.0, 0, 300, 0.03, 0.03);
    for (const side of [-1, 1]) {
      // warning post, on the left of each approach
      const x = -4.35 * side;
      const z = 5.2 * side;
      g.color('#e9c63a').cyl(x, -0.3, z, 3.7, 0.075, 0.075, 8);
      for (let i = 0; i < 5; i++) g.color('#2b2a33').cyl(x, 0.35 + i * 0.7, z, 0.33, 0.078, 0.078, 8, false);
      for (const a of [0.62, -0.62]) {
        for (let i = -3; i < 4; i++) {
          g.color(i % 2 ? '#2b2a33' : '#f0cd40').push().move(x, 3.25, z + side * 0.09).rotZ(a).box(i * 0.19, 0, 0, 0.19, 0.17, 0.035);
          g.pop();
        }
      }
      g.color('#2b2a33').box(x, 2.35, z + side * 0.06, 1.0, 0.09, 0.07);
      for (const d of [-0.38, 0.38]) {
        g.push().move(x + d, 2.35, z + side * 0.1).rotX((side * Math.PI) / 2).color('#2b2a33').cyl(0, 0, 0, 0.05, 0.2, 0.2, 14).color('#b83a2c').cyl(0, 0.05, 0, 0.02, 0.13, 0.12, 12);
        g.pop();
      }
      g.color('#8d9096').box(x + side * 0.42, 0.45, z, 0.34, 0.95, 0.34);
      // barrier
      const gate = new THREE.Group();
      const b = new Geo(256);
      for (let i = 0; i < 9; i++) b.color(i % 2 ? '#2b2a33' : '#f0cd40').box(side * (0.4 + i * 0.74), 0, 0, 0.74, 0.085, 0.07);
      b.color('#5a5862').box(-side * 0.35, 0, 0, 0.7, 0.24, 0.12);
      const mesh = new THREE.Mesh(b.geometry(), static_);
      mesh.layers.enable(1);
      gate.add(mesh);
      gate.position.set(x + side * 0.42, 0.98, z);
      this.gates.push(gate);
      this.group.add(gate);
    }
    const fixed = new THREE.Mesh(g.geometry(), static_);
    fixed.layers.enable(1);
    this.group.add(fixed, this.train.group);

    const lamp = (d: number) => {
      const q = new THREE.Group();
      const mat = new THREE.MeshBasicMaterial({ color: '#ff5a40' });
      for (const side of [-1, 1]) {
        const disc = new THREE.Mesh(new THREE.CircleGeometry(0.15, 14), mat);
        disc.position.set(-4.35 * side + d, 2.35, 5.2 * side + side * 0.19);
        if (side < 0) disc.rotation.y = Math.PI;
        q.add(disc);
      }
      this.group.add(q);
      return q;
    };
    this.lampsA = lamp(-0.38);
    this.lampsB = lamp(0.38);
    this.group.visible = false;
  }

  /** Road position the car must hold before, or null when the way is clear. */
  hold(s: number) {
    if (this.phase === 'idle' || (this.phase === 'opening' && this.shut < 0.35)) return null;
    const line = this.s - 8.2;
    return s < line + 2 ? line : null;
  }

  get ringing() {
    return this.phase === 'warning' || this.phase === 'train';
  }

  /** Lateral position of the train's nose, for sound. */
  get trainX() {
    return this.phase === 'train' ? this.x : null;
  }

  update(dt: number, s: number) {
    const leg = Math.round((legIndex(s) - CROSSING_LEG) / COUNT) * COUNT + CROSSING_LEG;
    if (leg !== this.leg) {
      this.leg = leg;
      this.s = leg * LEG + CROSSING_AT;
      const p = roadPoint(this.s, 0);
      this.group.position.set(p.x, roadY(this.s), p.z);
      this.group.rotation.y = p.h;
      this.phase = 'idle';
      this.shut = 0;
      this.done = NaN;
    }
    const gap = this.s - s;
    this.group.visible = Math.abs(gap) < 520;
    if (Math.abs(gap) > 260) {
      this.done = NaN;
      this.phase = 'idle';
      this.train.group.visible = false;
    }
    this.t += dt;
    if (this.phase === 'idle') {
      if (gap > 20 && gap < 175 && this.done !== this.leg) {
        this.phase = 'warning';
        this.t = 0;
        this.dir = -this.dir;
      }
    } else if (this.phase === 'warning') {
      if (this.t > 3.4 && (gap < 115 || this.t > 12)) {
        this.phase = 'train';
        this.t = 0;
        this.x = -this.dir * 158;
        this.train.group.visible = true;
      }
    } else if (this.phase === 'train') {
      this.x += this.dir * 17 * dt;
      if (this.x * this.dir > 48 && this.t > 1) {
        // last carriage is clear of the road
        this.done = this.leg;
        this.phase = 'opening';
        this.t = 0;
      }
    } else if (this.phase === 'opening') {
      this.x += this.dir * 17 * dt;
      if (this.x * this.dir > 200) {
        this.phase = 'idle';
        this.train.group.visible = false;
      }
    }
    const want = this.ringing && !(this.phase === 'warning' && this.t < 1.2) ? 1 : 0;
    this.shut = clamp(this.shut + Math.sign(want - this.shut) * dt * 0.5);
    const a = (1 - smooth(0, 1, this.shut)) * 1.42;
    this.gates[0].rotation.z = -a;
    this.gates[1].rotation.z = a;
    const blink = this.ringing && Math.floor(this.t * 2.4) % 2 === 0;
    this.lampsA.visible = blink;
    this.lampsB.visible = this.ringing && !blink;
    if (this.train.group.visible) {
      const g = this.train.group;
      g.position.set(this.x, 0.12, 0);
      g.rotation.y = this.dir > 0 ? -Math.PI / 2 : Math.PI / 2;
      const mid = Math.abs(this.x - this.dir * 17);
      this.trainMat.uniforms.uFade.value = smooth(92, 146, mid);
    }
  }

  dispose() {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    this.trainMat.dispose();
  }
}

// --- fireworks over the harbour at Miya ------------------------------------------------------------------

interface Shell {
  mesh: THREE.Mesh;
  u: Record<string, THREE.IUniform>;
  t: number;
  life: number;
  live: boolean;
  burst: boolean;
  color: THREE.Color;
  dist: number;
}

const FIRE: [string, string, number][] = [
  ['#ffd27a', '#ff7a4a', 0], ['#ff8fa8', '#8fb8ff', 0], ['#a8f0c8', '#ffe08a', 0], ['#ffcf6a', '#f0a030', 1], ['#c8b4ff', '#ff9ab8', 0], ['#fff0c8', '#e85a3a', 0],
];

export class Fireworks {
  readonly group = new THREE.Group();
  private shells: Shell[] = [];
  private wait = 1;
  private r = rngFrom(314);

  constructor(private onBoom: (dist: number, pan: number) => void) {
    const rays = 170;
    const dir: number[] = [];
    const end: number[] = [];
    const seed: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i < rays; i++) {
      const y = 1 - (2 * (i + 0.5)) / rays;
      const q = Math.sqrt(1 - y * y);
      const a = i * 2.39996;
      const k = this.r();
      for (const [e, sd] of [[0, -1], [0, 1], [1, 1], [1, -1]]) {
        dir.push(Math.cos(a) * q, y, Math.sin(a) * q);
        end.push(e, sd);
        seed.push(k);
      }
      const o = i * 4;
      idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(dir, 3));
    g.setAttribute('aEnd', new THREE.Float32BufferAttribute(end, 2));
    g.setAttribute('aK', new THREE.Float32BufferAttribute(seed, 1));
    g.setIndex(idx);
    for (let i = 0; i < 6; i++) {
      const u: Record<string, THREE.IUniform> = {
        uT: { value: 0 }, uA: { value: new THREE.Color() }, uB: { value: new THREE.Color() }, uSpeed: { value: 30 }, uWillow: { value: 0 },
      };
      const m = new THREE.ShaderMaterial({
        uniforms: u,
        vertexShader: /* glsl */ `
          attribute vec2 aEnd; attribute float aK; varying vec3 vC; varying vec2 vE;
          uniform float uT,uSpeed,uWillow; uniform vec3 uA,uB;
          vec3 at(vec3 d,float t){ float k=mix(1.5,1.05,uWillow); float r=uSpeed*(.86+.14*aK)*(1.-exp(-k*t))/k;
            return d*r-vec3(0.,mix(1.6,4.6,uWillow)*t*t*.5*smoothstep(0.,1.4,t),0.); }
          void main(){
            float t=max(uT,0.),tail=mix(.20,.62,uWillow)*smoothstep(0.,.5,t);
            vec3 q0=at(position,max(t-tail,0.)),q1=at(position,t);
            vec4 a=modelViewMatrix*vec4(q0,1.),b=modelViewMatrix*vec4(q1,1.);
            vec2 s=normalize(b.xy-a.xy+1e-4),n=vec2(-s.y,s.x);
            vec4 mv=mix(a,b,aEnd.x); float w=(.14+.0026*-mv.z)*mix(.4,1.,aEnd.x);
            mv.xy+=n*aEnd.y*w+s*w*aEnd.x;
            float fade=1.-smoothstep(mix(1.15,1.9,uWillow),mix(2.3,3.6,uWillow),t+aK*.35);
            float tw=.7+.3*step(.5,fract(aK*17.+t*6.*step(1.1,t)));
            vC=mix(vec3(1.,.98,.9),mix(uA,uB,smoothstep(.5,1.3,t+aK*.3)),smoothstep(.02,.3,t))*fade*tw*mix(.2,1.15,aEnd.x);
            vE=aEnd; gl_Position=projectionMatrix*mv;
          }`,
        fragmentShader: `varying vec3 vC; varying vec2 vE; void main(){ float d=1.-abs(vE.y); gl_FragColor=vec4(vC*smoothstep(0.,.75,d),0.); }`,
        transparent: true, depthWrite: false, side: THREE.DoubleSide, ...screenBlend,
      });
      const mesh = new THREE.Mesh(g, m);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 60;
      this.group.add(mesh);
      this.shells.push({ mesh, u, t: 0, life: 3, live: false, burst: false, color: new THREE.Color(), dist: 0 });
    }
  }

  update(dt: number, s: number, amount: number) {
    this.wait -= dt;
    if (amount > 0.5 && this.wait <= 0) {
      const f = this.shells.find((x) => !x.live);
      if (f) {
        const [a, b, willow] = pick(this.r, FIRE);
        const p = roadPoint(s + range(this.r, 110, 250), -range(this.r, 24, 140));
        f.mesh.position.set(p.x, range(this.r, 52, 88), p.z);
        f.u.uA.value.set(a);
        f.u.uB.value.set(b);
        f.color.set(a);
        f.u.uWillow.value = willow;
        f.u.uSpeed.value = range(this.r, 46, 84) * (willow ? 0.72 : 1);
        f.t = -0.4;
        f.life = willow ? 4 : 2.8;
        f.live = true;
        f.burst = false;
      }
      this.wait = this.r() < 0.3 ? 0.35 : range(this.r, 1.1, 3.2);
    }
    const fl = U.uFlash.value;
    fl.multiplyScalar(Math.exp(-dt * 2.6));
    for (const f of this.shells) {
      if (!f.live) continue;
      f.t += dt;
      f.u.uT.value = f.t;
      if (f.t >= 0 && !f.burst) {
        f.burst = true;
        f.mesh.visible = true;
        const p = roadPoint(s, 0);
        f.dist = Math.hypot(f.mesh.position.x - p.x, f.mesh.position.z - p.z, f.mesh.position.y);
        fl.r = Math.min(0.3, fl.r + f.color.r * 0.17);
        fl.g = Math.min(0.3, fl.g + f.color.g * 0.17);
        fl.b = Math.min(0.3, fl.b + f.color.b * 0.17);
        this.onBoom(f.dist, -0.4);
      }
      if (f.t > f.life) {
        f.live = false;
        f.mesh.visible = false;
      }
    }
  }

  dispose() {
    this.shells[0].mesh.geometry.dispose();
    for (const f of this.shells) (f.mesh.material as THREE.Material).dispose();
  }
}
