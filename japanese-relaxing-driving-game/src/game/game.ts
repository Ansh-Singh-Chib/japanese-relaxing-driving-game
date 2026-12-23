import * as THREE from 'three';
import { buildAtlas } from './atlas';
import { Cranes, Crossing, Fireworks, Traffic, Weather } from './life';
import {
  curvature, EDGE, groundY, heading, LANE, leftEdge, LEG, legIndex, mixAt, project, roadPoint, roadY, stationOf, stopAt, TRIP, type Pose,
} from './road';
import { applyLook, look, postMaterial, printMaterial, shadowMaterial, skyMesh, U, waterMaterial } from './shaders';
import { Sound } from './sound';
import { STATIONS, type Ambience } from './stations';
import { clamp, damp, DEG, lerp, mod, noise1, smooth, wrapAngle } from './util';
import { buildBeams, buildCockpit, buildKeiCar, disposeRig, type Cockpit, type Rig } from './vehicles';
import { World } from './world';

export const CAMERAS = ['chase', 'seat', 'scroll', 'high', 'roadside'] as const;
export type CamMode = (typeof CAMERAS)[number];
export type Prompt = 'go' | 'rest' | 'wait' | null;

export interface Hud {
  /** km/h */
  speed: number;
  station: number;
  /** 0..1 along the whole road. */
  progress: number;
  /** Metres to the next rest stop, or null once past it. */
  toStop: number | null;
  prompt: Prompt;
  parked: boolean;
}

export interface Handlers {
  hud: (h: Hud) => void;
  station: (k: number) => void;
  stamp: (k: number) => void;
  crane: () => void;
  ready: () => void;
}

export interface Margins {
  l: number;
  t: number;
  r: number;
  b: number;
}

const VMAX = 19.5;
const CRUISE = 11.5;
const SHADOW = 2048;
const SPAN = 46;

type Mode = 'title' | 'drive' | 'photo';

export class Game {
  readonly sound = new Sound();
  /** Held controls. axis is analogue steering from touch or a gamepad. */
  readonly input = { left: false, right: false, up: false, down: false, axis: 0 };
  mode: Mode = 'title';
  cam: CamMode = 'chase';
  /** Set once a thousand cranes have been caught: fireworks everywhere. */
  wish = false;
  /** Freezes the drive while a panel is open. */
  hold = false;

  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(46, 1, 0.3, 3000);
  private mirrorCam = new THREE.PerspectiveCamera();
  private sunCam = new THREE.OrthographicCamera(-SPAN, SPAN, SPAN, -SPAN, 1, 260);
  private main: THREE.WebGLRenderTarget;
  private refl: THREE.WebGLRenderTarget;
  private shade: THREE.WebGLRenderTarget;
  private shadeMat = shadowMaterial();
  private post = postMaterial();
  private postScene = new THREE.Scene();
  private postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  private world!: World;
  private water: THREE.Mesh;
  private weather = new Weather();
  private cranes: Cranes;
  private traffic!: Traffic;
  private crossing!: Crossing;
  private fireworks: Fireworks;
  private rig!: Rig;
  private cockpit!: Cockpit;
  private rigMats!: { paint: THREE.Material; signs: THREE.Material; glow: THREE.Material };
  private carRoot = new THREE.Group();
  private beams = buildBeams();
  private paint = '#cf4a30';

  private raf = 0;
  private last = 0;
  private time = 0;
  private hudClock = 0;
  private lastStation = -1;
  private ready = false;
  private dead = false;

  private size = { w: 1, h: 1, pr: 1 };
  private scale = 1;
  private slow = 0;
  private margins: Margins = { l: 0, t: 0, r: 0, b: 0 };

  private car = {
    s: stopAt(0), u: -5.2, v: 0, target: 0, psi: 0, steer: 0, steerIn: 0, free: 9, acc: 0,
    state: 'parked' as 'parked' | 'driving' | 'parking', stamped: false,
    roll: 0, rollV: 0, pitch: 0, pitchV: 0, charm: 0, charmV: 0, stopLeg: 0,
  };
  private pos = new THREE.Vector3();
  private vel = new THREE.Vector3();
  private yaw = 0;

  private view = {
    yaw: 0, pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 46,
    orbit: 0, tilt: 0, zoom: 1, idle: 9, blend: 1, fromPos: new THREE.Vector3(), fromQ: new THREE.Quaternion(), fromFov: 46,
    road: { s: -1, u: 0, y: 0 }, restT: 0, stand: 20,
  };
  private wash = { v: 1, to: 0, speed: 0.7, then: null as (() => void) | null };

  constructor(private canvas: HTMLCanvasElement, private on: Handlers) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setClearColor('#f4ebda', 0);

    const depth = (w: number, h: number) => new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    this.main = new THREE.WebGLRenderTarget(4, 4, { samples: 4, depthTexture: depth(4, 4) });
    this.refl = new THREE.WebGLRenderTarget(4, 4);
    const sd = depth(SHADOW, SHADOW);
    sd.compareFunction = THREE.LessEqualCompare;
    sd.minFilter = sd.magFilter = THREE.LinearFilter;
    this.shade = new THREE.WebGLRenderTarget(SHADOW, SHADOW, { depthTexture: sd });
    U.uShadowMap.value = sd;
    U.uShadowTexel.value = 1 / SHADOW;
    U.uRefl.value = this.refl.texture;

    const quad = new THREE.BufferGeometry();
    quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const pm = new THREE.Mesh(quad, this.post);
    pm.frustumCulled = false;
    this.postScene.add(pm);
    this.post.uniforms.tColor.value = this.main.texture;
    this.post.uniforms.tDepth.value = this.main.depthTexture;

    this.sunCam.layers.set(1);
    this.water = new THREE.Mesh(new THREE.PlaneGeometry(5200, 5200).rotateX(-Math.PI / 2), waterMaterial());
    this.water.frustumCulled = false;
    this.water.renderOrder = 40;
    this.scene.add(this.water, skyMesh(), this.weather.group, this.carRoot);
    this.fireworks = new Fireworks((d, p) => this.sound.boom(d, p));
    this.scene.add(this.fireworks.group);
    this.cranes = new Cranes((n, x) => {
      this.sound.crane(n, x);
      this.on.crane();
    });
    this.scene.add(this.cranes.mesh);
  }

  /** Builds the world. Fonts must be loaded first, since signs are painted with them. */
  async init(paint: string) {
    this.paint = paint;
    const atlas = buildAtlas();
    this.world = new World(atlas);
    this.scene.add(this.world.group);
    this.rigMats = { paint: printMaterial({ gloss: true }), signs: this.world.mats.signs, glow: this.world.mats.glow };
    this.traffic = new Traffic(this.rigMats);
    this.crossing = new Crossing(this.rigMats, printMaterial());
    this.scene.add(this.traffic.group, this.crossing.group);
    this.buildCar();
    this.applyLight();
    this.world.update(this.car.s, 5);
    this.snap();
    this.ready = true;
    this.on.ready();
  }

  start() {
    this.last = performance.now();
    const loop = (now: number) => {
      if (this.dead) return;
      this.raf = requestAnimationFrame(loop);
      const raw = (now - this.last) / 1000;
      this.last = now;
      if (!this.ready) return;
      this.tune(raw);
      this.step(Math.min(0.05, Math.max(0.001, raw)));
      this.render();
    };
    this.raf = requestAnimationFrame(loop);
    const c = this.canvas;
    c.addEventListener('pointerdown', this.down);
    window.addEventListener('pointermove', this.move);
    window.addEventListener('pointerup', this.up);
    window.addEventListener('pointercancel', this.up);
    c.addEventListener('wheel', this.wheel, { passive: true });
  }

  dispose() {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    this.canvas.removeEventListener('pointerdown', this.down);
    window.removeEventListener('pointermove', this.move);
    window.removeEventListener('pointerup', this.up);
    window.removeEventListener('pointercancel', this.up);
    this.canvas.removeEventListener('wheel', this.wheel);
    this.sound.dispose();
    if (this.ready) {
      this.world.dispose();
      this.traffic.dispose();
      this.crossing.dispose();
      disposeRig(this.rig);
      disposeRig(this.cockpit);
    }
    this.weather.dispose();
    this.cranes.dispose();
    this.fireworks.dispose();
    this.main.dispose();
    this.refl.dispose();
    this.shade.dispose();
    this.renderer.dispose();
  }

  // --- controls ----------------------------------------------------------------------------------

  /** Leaves the title screen; the first stamp lands before the wheels turn. */
  begin() {
    this.mode = 'drive';
    this.cut();
    this.car.stamped = true;
    this.on.stamp(0);
    this.on.station(0);
    this.lastStation = 0;
  }

  /** Pull in at the rest stop ahead, or set off again. */
  action() {
    const c = this.car;
    if (this.mode !== 'drive') return;
    if (c.state === 'parked') this.depart();
    else if (c.state === 'driving' && this.prompt() === 'rest') {
      c.state = 'parking';
      c.stopLeg = legIndex(c.s);
    } else if (c.state === 'parking') {
      c.state = 'driving';
      c.target = Math.max(c.target, 8);
    }
  }

  private depart() {
    const c = this.car;
    c.state = 'driving';
    c.target = Math.max(c.target, CRUISE);
    this.cut();
  }

  setCamera(m: CamMode) {
    if (m === this.cam) return;
    this.cut();
    this.cam = m;
    this.view.road.s = -1;
    this.view.orbit = this.view.tilt = 0;
    this.view.zoom = 1;
  }

  setPhoto(onOff: boolean) {
    if (onOff === (this.mode === 'photo')) return;
    this.cut();
    this.mode = onOff ? 'photo' : 'drive';
    this.view.orbit = onOff ? wrapAngle(2.45) : 0;
    this.view.tilt = 0;
    this.view.zoom = 1;
    this.input.left = this.input.right = this.input.up = this.input.down = false;
    this.input.axis = 0;
  }

  setPaint(hexColor: string) {
    if (hexColor === this.paint) return;
    this.paint = hexColor;
    if (!this.ready) return;
    disposeRig(this.rig);
    disposeRig(this.cockpit);
    this.buildCar();
    this.place(0);
  }

  horn() {
    this.sound.horn();
    const n = this.ready ? this.traffic.nearest(this.car.s) : null;
    if (n && n.gap < 80 && !n.other.greeted) {
      n.other.greeted = true;
      window.setTimeout(() => this.sound.reply(), 420);
    }
  }

  /** Washes the sheet back to bare paper, moves the car, and prints the new scene. */
  travel(k: number) {
    if (!this.ready || this.wash.then) return;
    this.wash.to = 1;
    this.wash.speed = 1.6;
    this.wash.then = () => {
      const leg = legIndex(this.car.s) - stationOf(this.car.s) + k;
      this.jump(leg * LEG + Math.max(30, STATIONS[k].stop - 330));
      const c = this.car;
      c.state = 'driving';
      c.v = c.target = CRUISE;
      c.u = LANE;
      c.psi = 0;
      this.mode = 'drive';
      this.snap();
    };
  }

  private jump(s: number) {
    this.car.s = s;
    this.car.stamped = false;
    this.cranes.reset();
    this.traffic.clear();
    this.world.update(s, 99);
  }

  resize(w: number, h: number, dpr: number, margins: Margins) {
    let pr = Math.min(dpr, 2);
    const cap = 3.4e6;
    if (w * h * pr * pr > cap) pr = Math.sqrt(cap / (w * h));
    this.size = { w, h, pr };
    this.margins = margins;
    this.weather.density = w < 700 ? 0.6 : 1;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.targets();
  }

  /** Moves the paper margin without touching the render targets, so it can animate. */
  setMargins(m: Margins) {
    this.margins = m;
    this.post.uniforms.uMargin.value.set(m.l, m.b, m.r, m.t);
  }

  private targets() {
    const { w, h, pr } = this.size;
    const rw = Math.max(2, Math.floor(w * pr * this.scale));
    const rh = Math.max(2, Math.floor(h * pr * this.scale));
    this.main.setSize(rw, rh);
    this.refl.setSize(Math.max(2, rw >> 1), Math.max(2, rh >> 1));
    this.camera.aspect = w / h;
    const u = this.post.uniforms;
    u.uRes.value.set(w * pr, h * pr);
    u.uDpr.value = pr;
    u.uTexel.value.set(1 / (w * pr), 1 / (h * pr));
    this.setMargins(this.margins);
  }

  /** Lowers internal resolution if the machine struggles. */
  private tune(raw: number) {
    if (raw > 0.25 || document.hidden) return;
    this.slow = damp(this.slow, raw > 0.027 ? 1 : 0, 0.8, raw);
    if (this.slow > 0.82 && this.scale > 0.55) {
      this.scale = Math.max(0.55, this.scale - 0.15);
      this.slow = 0;
      this.targets();
    }
  }

  private drag = { id: -1, x: 0, y: 0 };
  private down = (e: PointerEvent) => {
    if (this.drag.id >= 0) return;
    this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };
  private move = (e: PointerEvent) => {
    if (e.pointerId !== this.drag.id) return;
    const v = this.view;
    v.orbit -= (e.clientX - this.drag.x) * 0.0052;
    v.tilt = clamp(v.tilt + (e.clientY - this.drag.y) * 0.0036, -0.32, 0.95);
    v.idle = 0;
    this.drag.x = e.clientX;
    this.drag.y = e.clientY;
  };
  private up = (e: PointerEvent) => {
    if (e.pointerId === this.drag.id) this.drag.id = -1;
  };
  private wheel = (e: WheelEvent) => {
    this.view.zoom = clamp(this.view.zoom * Math.exp(e.deltaY * 0.0009), 0.55, 2.6);
    this.view.idle = 0;
  };

  // --- simulation -------------------------------------------------------------------------------------

  private buildCar() {
    this.rig = buildKeiCar(this.paint, this.rigMats);
    this.cockpit = buildCockpit(this.paint, this.rigMats);
    this.cockpit.group.visible = false;
    this.carRoot.add(this.rig.group);
    this.rig.body.add(this.beams);
    this.carRoot.add(this.cockpit.group);
  }

  private prompt(): Prompt {
    const c = this.car;
    if (c.state === 'parked') return 'go';
    if (c.state === 'parking') return null;
    if (this.crossing.hold(c.s) !== null) return 'wait';
    const d = stopAt(legIndex(c.s)) - c.s;
    if (d > 6 && d < 190 && !c.stamped) return 'rest';
    return null;
  }

  step(dt: number) {
    this.time += dt;
    U.uTime.value = this.time;
    const live = this.mode !== 'photo' && !this.hold;
    if (live) {
      this.drive(dt);
      this.crossing.update(dt, this.car.s);
      this.traffic.update(dt, this.car.s, this.car.u, this.crossing.phase !== 'idle' && this.crossing.shut > 0.3 ? this.crossing.s : null);
    }
    this.place(live ? dt : 0);
    this.applyLight();
    this.fireworks.update(dt, this.car.s, this.wish ? 1 : look('fireworks'));
    this.cranes.update(dt, this.time, this.car.s, this.car.u, live && this.car.v > 1.5, this.pos, this.yaw);
    this.frameCamera(dt);
    this.weather.update(this.camera, roadY(this.car.s), this.vel);
    this.world.update(this.car.s, 1, 2.6 / Math.max(0.0016, look('fogD')));
    this.water.position.set(this.camera.position.x, 0, this.camera.position.z);

    const w = this.wash;
    if (w.v !== w.to) {
      w.v = clamp(w.v + Math.sign(w.to - w.v) * dt * w.speed);
      if (w.v === 1 && w.then) {
        const f = w.then;
        w.then = null;
        f();
        w.to = 0;
        w.speed = 0.75;
      }
    }
    this.post.uniforms.uWash.value = w.v;

    this.listen(dt);
    this.hudClock -= dt;
    const k = stationOf(this.car.s);
    if (this.mode === 'drive' && k !== this.lastStation) {
      this.lastStation = k;
      this.car.stamped = false;
      this.on.station(k);
    }
    if (this.hudClock <= 0) {
      this.hudClock = 0.12;
      const d = stopAt(legIndex(this.car.s)) - this.car.s;
      this.on.hud({
        speed: Math.round(this.car.v * 3.6), station: k, progress: mod(this.car.s, TRIP) / TRIP,
        toStop: d > 0 ? d : null, prompt: this.mode === 'drive' ? this.prompt() : null, parked: this.car.state === 'parked',
      });
    }
  }

  private drive(dt: number) {
    const c = this.car;
    const i = this.input;
    const active = this.mode === 'drive' && !this.wash.then;
    if (active) {
      if (i.up) {
        if (c.state === 'parked') this.depart();
        c.target = Math.min(VMAX, c.target + 4.6 * dt);
      }
      if (i.down) c.target = Math.max(0, Math.min(c.target, c.v + 0.5) - 7.5 * dt);
    }

    const brakeTo = (d: number) => Math.sqrt(2 * 2.0 * Math.max(0, d));
    let want = c.state === 'parked' ? 0 : c.target;
    let firm = active && i.down;
    const hold = this.crossing.hold(c.s);
    if (hold !== null) {
      const b = brakeTo(hold - c.s - 0.2);
      if (b < want) {
        want = b;
        firm = true;
      }
    }
    const stop = stopAt(c.stopLeg);
    if (c.state === 'parking') {
      const d = stop - c.s;
      want = Math.min(Math.max(want, 6), brakeTo(d - 0.05));
      firm = true;
      if (d < 0.25 && c.v < 0.7) {
        c.v = 0;
        this.arrive();
      }
    }
    // the car settles onto its lay-by even if the driver simply stops there
    if (c.state === 'driving' && c.v < 0.15 && c.target < 0.1 && Math.abs(stopAt(legIndex(c.s)) - c.s) < 20) this.arrive();

    const v0 = c.v;
    const rate = want > c.v ? 2.3 * (1.1 - c.v / 26) : firm ? 6.5 : 2.6;
    c.v += clamp(want - c.v, -rate * dt, rate * dt);
    if (c.v < 0.02 && want < 0.05) c.v = 0;
    c.acc = damp(c.acc, (c.v - v0) / Math.max(dt, 1e-3), 6, dt);

    // steering: the wheel sets an angle to the road, and a light hand guides the car back to its lane
    const st = active ? clamp((i.right ? 1 : 0) - (i.left ? 1 : 0) + i.axis, -1, 1) : 0;
    c.steerIn = damp(c.steerIn, st, 6.5, dt);
    c.free = Math.abs(st) > 0.05 ? 0 : c.free + dt;
    const near = c.state !== 'driving' && Math.abs(stop - c.s) < 34;
    const lane = near ? -(leftEdge(c.s) - 1.45) : LANE;
    const help = c.state === 'parking' ? 1 : smooth(0.35, 2, c.free);
    let psi = c.steerIn * 0.235 + help * clamp((lane - c.u) * (near ? 0.16 : 0.085), -0.17, 0.17);
    const lo = -(leftEdge(c.s) - 0.92);
    const hi = EDGE - 0.92;
    const ahead = c.u + Math.sin(c.psi) * c.v * 0.5;
    if (ahead > hi) psi = Math.min(psi, (hi - c.u) * 0.22);
    if (ahead < lo) psi = Math.max(psi, (lo - c.u) * 0.22);
    const dpsi = (psi - c.psi) * (1 - Math.exp(-3.8 * clamp(c.v / 5) * dt));
    c.psi += dpsi;

    const k = curvature(c.s);
    const ds = (c.v * Math.cos(c.psi) * dt) / (1 + k * c.u);
    c.s += ds;
    c.u = clamp(c.u + c.v * Math.sin(c.psi) * dt, lo - 0.05, hi + 0.05);
    const yawRate = (-dpsi + k * ds) / Math.max(dt, 1e-3);
    c.steer = damp(c.steer, clamp(Math.atan((yawRate * 1.88) / Math.max(c.v, 2.5)) * 1.8 - st * 0.05, -0.55, 0.55), 7, dt);

    // springs: lean out of bends, squat and dive with the pedals
    const lat = c.v * yawRate;
    const spring = (x: number, xv: number, to: number, kS: number, cS: number): [number, number] => {
      const a = (to - x) * kS - xv * cS;
      const nv = xv + a * dt;
      return [x + nv * dt, nv];
    };
    [c.roll, c.rollV] = spring(c.roll, c.rollV, clamp(-lat * 0.013, -0.06, 0.06), 70, 9);
    [c.pitch, c.pitchV] = spring(c.pitch, c.pitchV, clamp(c.acc * 0.011, -0.045, 0.03), 80, 9);
    [c.charm, c.charmV] = spring(c.charm, c.charmV, clamp(lat * 0.09 + (noise1(c.s * 0.6) - 0.5) * 0.12 * clamp(c.v / 8), -0.7, 0.7), 42, 1.5);
  }

  private arrive() {
    const c = this.car;
    c.state = 'parked';
    c.target = 0;
    this.cut();
    this.view.restT = 0;
    if (!c.stamped) {
      c.stamped = true;
      this.on.stamp(stationOf(c.s));
    }
  }

  private p: Pose = { x: 0, y: 0, z: 0, h: 0 };
  private place(dt: number) {
    const c = this.car;
    const p = roadPoint(c.s, c.u, this.p);
    const y = roadY(c.s);
    const px = this.pos.x;
    const pz = this.pos.z;
    this.pos.set(p.x, y, p.z);
    if (dt > 0) this.vel.set((p.x - px) / dt, 0, (p.z - pz) / dt);
    else this.vel.set(0, 0, 0);
    if (this.vel.length() > 60) this.vel.set(0, 0, 0);
    this.yaw = p.h - c.psi;
    const slope = Math.atan((roadY(c.s + 1.2) - roadY(c.s - 1.2)) / 2.4);
    this.carRoot.position.copy(this.pos);
    this.carRoot.rotation.set(slope, this.yaw, 0, 'YXZ');
    const bump = (noise1(c.s * 0.55) - 0.5) * 0.028 * clamp(c.v / 12) + Math.sin(this.time * 34) * 0.0012;
    this.rig.body.position.y = bump;
    this.rig.body.rotation.set(c.pitch, 0, c.roll);
    for (const w of this.rig.wheels) w.rotation.x -= (c.v * dt) / 0.268;
    for (const s of this.rig.steer) s.rotation.y = c.steer;
    if (this.rig.brake) this.rig.brake.visible = c.acc < -0.7 || (c.v < 0.1 && this.mode !== 'title');
    const k = this.cockpit;
    k.group.position.y = bump * 0.6;
    k.group.rotation.set(c.pitch * 0.4, 0, c.roll * 0.4);
    k.wheel.rotation.z = c.steer * 4.2;
    k.needle.rotation.z = 2.25 - clamp((c.v * 3.6) / 80) * 4.5;
    k.charm.rotation.z = c.charm;
    k.charm.rotation.x = c.pitch * 5;
    U.uCar.value.copy(this.pos);
    U.uCarF.value.set(-Math.sin(this.yaw), slope, -Math.cos(this.yaw)).normalize();
    U.uCarSpeed.value = c.v;
    U.uTravel.value = c.s;
  }

  private applyLight() {
    const m = mixAt(this.car.s + 40, 165);
    applyLook(STATIONS[m.a].look, STATIONS[m.b].look, m.f);
    const dir = (az: number, el: number, out: THREE.Vector3) =>
      out.set(Math.sin(az * DEG) * Math.cos(el * DEG), Math.sin(el * DEG), -Math.cos(az * DEG) * Math.cos(el * DEG));
    dir(look('lightAz'), look('lightEl'), U.uLightDir.value);
    dir(look('sunAz'), look('sunEl'), U.uSunVis.value);
    U.uHead.value = smooth(0.25, 0.8, look('night')) * 0.95;
  }

  private listen(dt: number) {
    const m = mixAt(this.car.s, 150);
    const a = STATIONS[m.a].amb;
    const b = STATIONS[m.b].amb;
    const amb = {} as Ambience;
    for (const k of Object.keys(a) as (keyof Ambience)[]) amb[k] = lerp(a[k], b[k], m.f);
    const gap = this.crossing.s - this.car.s;
    const x = this.crossing.trainX;
    this.sound.place(stationOf(this.car.s));
    this.sound.update({
      dt, speed: this.mode === 'photo' || this.hold ? 0 : this.car.v, load: clamp(this.car.acc / 2), amb, inside: this.cam === 'seat' && this.mode === 'drive',
      bell: this.crossing.ringing ? clamp(1 - Math.abs(gap) / 190) : 0,
      train: x === null ? 0 : clamp(1 - Math.hypot(Math.min(Math.abs(x), Math.abs(x - 17)), gap) / 170),
      pan: x === null ? 0 : clamp(x / 60, -0.8, 0.8),
    });
  }

  // --- cameras --------------------------------------------------------------------------------------------

  /** Starts an eased move from the current view to whatever the next frame wants. */
  private cut() {
    const v = this.view;
    v.fromPos.copy(this.camera.position);
    v.fromQ.copy(this.camera.quaternion);
    v.fromFov = this.camera.fov;
    v.blend = 0;
  }

  /** Jumps straight to the resting view. */
  private snap() {
    this.place(0);
    this.view.yaw = this.yaw;
    this.view.blend = 1;
    this.view.road.s = -1;
    this.frameCamera(0);
  }

  private frameCamera(dt: number) {
    const v = this.view;
    const c = this.car;
    const cam = this.camera;
    v.idle += dt;
    const parked = c.state === 'parked' && this.mode === 'drive';
    if (this.mode !== 'photo' && this.drag.id < 0 && v.idle > 1.6) {
      v.orbit = damp(v.orbit, 0, 1.6, dt);
      v.tilt = damp(v.tilt, 0, 1.6, dt);
      v.zoom = damp(v.zoom, 1, 1, dt);
    }
    v.orbit = wrapAngle(v.orbit);
    const P = v.pos;
    const T = v.look;
    let fov = 46;
    let cutaway = 0;
    let near = 0.3;
    const fwd = (a: number): [number, number] => [-Math.sin(a), -Math.cos(a)];
    // tall screens need a wider lens and a step back
    const tall = clamp((1.25 - cam.aspect) / 0.75);
    const seat = this.cam === 'seat' && this.mode === 'drive' && !parked;

    if (this.mode === 'title') {
      const t = Math.sin(this.time * 0.09) * 0.5 + 0.5;
      const a = roadPoint(c.s - 10.4 + t * 0.8, lerp(-0.2, 1.1, t) - tall * 2.6, this.p);
      P.set(a.x, roadY(c.s) + 1.45 + t * 0.3, a.z);
      const b = roadPoint(c.s + 9, -4.1 + tall * 0.4, this.p);
      T.set(b.x, roadY(c.s) + 2.05, b.z);
      fov = lerp(41, 58, tall);
    } else if (this.mode === 'photo') {
      const r = 7.2 * v.zoom * lerp(1, 1.35, tall);
      const a = this.yaw + v.orbit;
      const el = clamp(0.24 + v.tilt, 0.02, 1.3);
      P.set(this.pos.x + Math.sin(a) * r * Math.cos(el), this.pos.y + 0.7 + r * Math.sin(el), this.pos.z + Math.cos(a) * r * Math.cos(el));
      T.set(this.pos.x, this.pos.y + 1.05 + 0.1 * r, this.pos.z);
      fov = 40;
    } else if (parked) {
      v.restT += dt;
      const sway = Math.sin(v.restT * 0.075) * 0.34;
      const a = heading(c.s) + 0.62 + sway + v.orbit;
      const r = 8.6 * v.zoom * lerp(1, 1.3, tall);
      const el = 0.2 + v.tilt * 0.8;
      const [fx, fz] = fwd(a);
      P.set(this.pos.x - fx * r * Math.cos(el), this.pos.y + 0.8 + Math.sin(el) * r, this.pos.z - fz * r * Math.cos(el));
      T.set(this.pos.x + fx * 3, this.pos.y + 1.75, this.pos.z + fz * 3);
      fov = lerp(44, 56, tall);
    } else if (seat) {
      const q = this.carRoot;
      q.updateMatrixWorld();
      const e = v.orbit;
      P.set(0.27, 1.2, 0.2).applyMatrix4(this.cockpit.group.matrixWorld);
      const bend = clamp(wrapAngle(heading(c.s + 16) - this.yaw) * 0.5, -0.3, 0.3);
      T.set(0.27 - Math.sin(e + bend) * 4, 1.16 - v.tilt * 3, 0.2 - Math.cos(e + bend) * 4).applyMatrix4(this.cockpit.group.matrixWorld);
      fov = lerp(56, 74, tall);
      near = 0.08;
    } else if (this.cam === 'scroll') {
      // stand further off where the ground is level, closer in under a hillside
      const ry = roadY(c.s);
      let far = 21;
      while (far > 9.5 && groundY(c.s + 2, far) - ry > 1.1) far -= 1.5;
      v.stand = dt > 0 ? damp(v.stand, far, 0.8, dt) : far;
      const u = v.stand * v.zoom;
      const a = roadPoint(c.s + 2, u, this.p);
      P.set(a.x, Math.max(ry + 2.3, groundY(c.s + 2, u) + 1.5), a.z);
      const b = roadPoint(c.s + 2.6, c.u * 0.5, this.p);
      T.set(b.x, ry + 2.35, b.z);
      fov = lerp(2 * Math.atan(5.6 / (u + 1.6)) / DEG, 60, tall * 0.6);
      cutaway = P.distanceTo(this.pos) - 3.2;
    } else if (this.cam === 'high') {
      const want = heading(c.s + 26);
      v.yaw += wrapAngle(want - v.yaw) * (1 - Math.exp(-0.9 * dt));
      const a = v.yaw + v.orbit;
      const [fx, fz] = fwd(a);
      const r = 25 * v.zoom;
      P.set(this.pos.x - fx * r, this.pos.y + (17 + v.tilt * 14) * v.zoom, this.pos.z - fz * r);
      T.set(this.pos.x + fx * 13, this.pos.y + 1, this.pos.z + fz * 13);
      fov = lerp(42, 54, tall);
      cutaway = 14;
    } else if (this.cam === 'roadside') {
      const r = v.road;
      const gap = c.s - r.s;
      if (r.s < 0 || gap > 34 || gap < -96) {
        const n = Math.floor(this.time * 10) % 7;
        r.s = c.s + (c.v > 1 ? 52 : 14);
        const spots = [[4.9, 1.5], [-5.0, 1.2], [6.4, 3.2], [4.7, 0.7], [-4.8, 2.6], [5.6, 5.4], [-5.2, 0.8]];
        r.u = spots[n][0];
        r.y = Math.max(roadY(r.s), groundY(r.s, r.u)) + spots[n][1];
        v.blend = 1;
      }
      const a = roadPoint(r.s, r.u, this.p);
      P.set(a.x, r.y, a.z);
      T.set(this.pos.x, this.pos.y + 1.2, this.pos.z);
      const d = P.distanceTo(this.pos);
      fov = clamp(lerp(46, 13, smooth(6, 52, d)) * lerp(1, 1.4, tall), 13, 62);
      cutaway = Math.min(d - 3, 5);
    } else {
      const want = this.yaw + wrapAngle(heading(c.s + 15) - this.yaw) * 0.62;
      if (dt > 0) v.yaw += wrapAngle(want - v.yaw) * (1 - Math.exp(-2.6 * dt));
      const a = v.yaw + v.orbit;
      const [fx, fz] = fwd(a);
      const r = (7.6 + c.v * 0.045) * v.zoom * lerp(1, 1.18, tall);
      const el = 0.27 + v.tilt;
      P.set(this.pos.x - fx * r * Math.cos(el), this.pos.y + 0.75 + r * Math.sin(el), this.pos.z - fz * r * Math.cos(el));
      T.set(this.pos.x + fx * 5, this.pos.y + 1.2, this.pos.z + fz * 5);
      fov = lerp(46 + c.v * 0.12, 60, tall);
    }

    // keep the lens out of the hillside
    if (this.mode !== 'title' && !seat) {
      const q = project(P.x, P.z, c.s);
      P.y = Math.max(P.y, groundY(q.s, q.u) + 0.45, 0.4);
    }
    cam.position.copy(P);
    cam.up.set(0, 1, 0);
    cam.lookAt(T);
    if (seat) cam.rotateZ(c.roll * 0.5);
    cam.fov = fov;
    if (v.blend < 1) {
      v.blend = Math.min(1, v.blend + dt / 1.5);
      const f = v.blend * v.blend * (3 - 2 * v.blend);
      const q = cam.quaternion.clone();
      cam.position.lerpVectors(v.fromPos, P, f);
      cam.quaternion.slerpQuaternions(v.fromQ, q, f);
      cam.fov = lerp(v.fromFov, fov, f);
      if (f < 0.6 && seat) near = 0.3;
    }
    const inside = seat && v.blend > 0.72;
    this.rig.group.visible = !inside;
    this.cockpit.group.visible = inside;
    U.uCut.value = damp(U.uCut.value, cutaway, 5, dt || 1);
    cam.near = inside ? near : 0.3;
    cam.updateProjectionMatrix();
    const shift = (this.margins.b - this.margins.t) / this.size.h;
    U.uShift.value = shift;
    cam.projectionMatrix.elements[9] = -shift;
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    cam.updateMatrixWorld();
  }

  // --- drawing ----------------------------------------------------------------------------------------------

  private bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  private plane = new THREE.Plane();
  private v4 = new THREE.Vector4();
  private q4 = new THREE.Vector4();

  private castShadows() {
    const [fx, fz] = [-Math.sin(this.view.yaw), -Math.cos(this.view.yaw)];
    const reach = this.mode === 'title' ? 14 : 22;
    const d = U.uLightDir.value;
    const s = this.sunCam;
    const cx = this.pos.x + fx * reach;
    const cz = this.pos.z + fz * reach;
    s.position.set(cx + d.x * 120, this.pos.y + d.y * 120, cz + d.z * 120);
    s.lookAt(cx, this.pos.y, cz);
    s.updateMatrixWorld();
    // snap to whole texels so edges do not crawl
    const e = s.matrixWorld.elements;
    const t = (SPAN * 2) / SHADOW;
    const px = s.position.x * e[0] + s.position.y * e[1] + s.position.z * e[2];
    const py = s.position.x * e[4] + s.position.y * e[5] + s.position.z * e[6];
    const dx = Math.round(px / t) * t - px;
    const dy = Math.round(py / t) * t - py;
    s.position.x += e[0] * dx + e[4] * dy;
    s.position.y += e[1] * dx + e[5] * dy;
    s.position.z += e[2] * dx + e[6] * dy;
    s.updateMatrixWorld();
    s.updateProjectionMatrix();
    U.uShadowMat.value.copy(this.bias).multiply(s.projectionMatrix).multiply(s.matrixWorldInverse);
    const r = this.renderer;
    this.scene.overrideMaterial = this.shadeMat;
    r.setRenderTarget(this.shade);
    r.clear();
    r.render(this.scene, s);
    this.scene.overrideMaterial = null;
  }

  private reflect() {
    const c = this.camera;
    const m = this.mirrorCam;
    const e = c.matrixWorld.elements;
    m.position.set(c.position.x, -c.position.y, c.position.z);
    m.up.set(e[4], -e[5], e[6]);
    m.lookAt(c.position.x - e[8], -(c.position.y - e[9]), c.position.z - e[10]);
    m.near = c.near;
    m.far = c.far;
    m.fov = c.fov;
    m.aspect = c.aspect;
    m.updateMatrixWorld();
    m.projectionMatrix.copy(c.projectionMatrix);
    U.uReflMat.value.copy(this.bias).multiply(m.projectionMatrix).multiply(m.matrixWorldInverse);
    // clip everything under the surface with an oblique near plane
    this.plane.set(new THREE.Vector3(0, 1, 0), 0.02).applyMatrix4(m.matrixWorldInverse);
    const n = this.v4.set(this.plane.normal.x, this.plane.normal.y, this.plane.normal.z, this.plane.constant);
    const p = m.projectionMatrix.elements;
    const q = this.q4.set((Math.sign(n.x) + p[8]) / p[0], (Math.sign(n.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
    n.multiplyScalar(2 / n.dot(q));
    p[2] = n.x;
    p[6] = n.y;
    p[10] = n.z + 1;
    p[14] = n.w;
    m.projectionMatrixInverse.copy(m.projectionMatrix).invert();
    this.water.visible = false;
    this.weather.group.visible = false;
    this.renderer.setRenderTarget(this.refl);
    this.renderer.clear();
    this.renderer.render(this.scene, m);
    this.water.visible = true;
    this.weather.group.visible = true;
  }

  render() {
    const r = this.renderer;
    const { pr, h } = this.size;
    const c = this.camera;
    const tan = Math.tan((c.fov * DEG) / 2);
    U.uPxAngle.value = (2 * tan) / (h * pr * this.scale);
    if (look('shadow') > 0.02) this.castShadows();
    const wet = look('reflect');
    U.uReflOn.value = smooth(0, 0.35, wet);
    if (wet > 0.01) this.reflect();
    r.setRenderTarget(this.main);
    r.clear();
    r.render(this.scene, c);
    const u = this.post.uniforms;
    u.uNear.value = c.near;
    u.uFar.value = c.far;
    u.uTanH.value = tan;
    r.setRenderTarget(null);
    r.render(this.postScene, this.postCam);
  }

  /** Draws one clean frame without the page margin and returns it. */
  capture(): HTMLCanvasElement {
    const u = this.post.uniforms.uMargin.value;
    const keep = u.clone();
    u.set(-20, -20, -20, -20);
    this.render();
    const o = document.createElement('canvas');
    const m = this.margins;
    const { w, h, pr } = this.size;
    o.width = Math.round((w - m.l - m.r) * pr);
    o.height = Math.round((h - m.t - m.b) * pr);
    o.getContext('2d')!.drawImage(this.canvas, m.l * pr, m.t * pr, o.width, o.height, 0, 0, o.width, o.height);
    u.copy(keep);
    this.render();
    return o;
  }

  /** Current station's palette, for tinting interface details. */
  get station() {
    return stationOf(this.car.s);
  }

  /** Test hook: put the car somewhere and settle the scene. */
  debugPlace(s: number, o: { cam?: CamMode; v?: number; u?: number; parked?: boolean; settle?: number } = {}) {
    this.mode = 'drive';
    this.wash = { v: 0, to: 0, speed: 1, then: null };
    this.jump(s);
    const c = this.car;
    c.state = o.parked ? 'parked' : 'driving';
    c.stopLeg = legIndex(s);
    c.v = c.target = o.v ?? 0;
    c.u = o.u ?? (o.parked ? -(leftEdge(s) - 1.45) : LANE);
    c.psi = 0;
    this.cam = o.cam ?? 'chase';
    this.snap();
    for (let i = 0; i < (o.settle ?? 20); i++) this.step(1 / 30);
    this.view.blend = 1;
  }
}
