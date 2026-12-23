import type { Ambience } from './stations';
import { clamp, mod, pick, range, rngFrom, smooth, type RNG } from './util';

/**
 * Everything you hear is synthesised. Three radio programmes share one harmony,
 * and each station on the road sets the key they play in.
 */

export const RADIO = [
  { id: 'koto', name: 'Koto and slow beats', short: 'Koto', ja: '箏' },
  { id: 'shaku', name: 'Shakuhachi, no drums', short: 'Shakuhachi', ja: '尺八' },
  { id: 'night', name: 'Night drive', short: 'Night drive', ja: '夜' },
  { id: 'off', name: 'Radio off', short: 'Off', ja: '切' },
] as const;
export type RadioId = (typeof RADIO)[number]['id'];

type Chord = [bass: number, ...pad: number[]];
interface Mood {
  /** Melody: midi root and semitone steps of a five-note scale. */
  root: number;
  scale: number[];
  chords: Chord[];
}

const YO = [0, 2, 4, 7, 9];
const MINYO = [0, 3, 5, 7, 10];
/** The falling, twilight-coloured scale of koto music. */
const HIRA = [0, 2, 3, 7, 8];

const MOODS: Mood[] = [
  { root: 55, scale: YO, chords: [[43, 59, 62, 66, 69], [42, 57, 62, 64, 69], [40, 55, 59, 62, 66], [48, 59, 62, 64, 67]] },
  { root: 59, scale: MINYO, chords: [[47, 57, 61, 62, 66], [43, 59, 62, 66, 69], [38, 57, 62, 64, 66], [45, 59, 62, 64, 67]] },
  { root: 57, scale: HIRA, chords: [[45, 57, 60, 64, 71], [41, 57, 60, 64, 71], [38, 57, 60, 64, 65], [40, 57, 59, 64, 69]] },
  { root: 60, scale: YO, chords: [[48, 59, 62, 64, 67], [47, 55, 59, 62, 69], [45, 55, 60, 64, 67], [41, 57, 60, 64, 67]] },
  { root: 55, scale: HIRA, chords: [[43, 58, 62, 65, 69], [39, 55, 58, 62, 67], [48, 55, 58, 62, 63], [38, 57, 62, 67, 69]] },
  { root: 53, scale: YO, chords: [[46, 57, 60, 62, 65], [48, 55, 58, 62, 64], [45, 55, 60, 64, 67], [50, 57, 60, 64, 65]] },
  { root: 62, scale: YO, chords: [[50, 57, 61, 64, 66], [49, 57, 59, 64, 69], [47, 57, 62, 66, 69], [43, 59, 62, 66, 69]] },
  { root: 57, scale: MINYO, chords: [[45, 55, 60, 64, 67], [41, 57, 60, 64, 67], [48, 55, 59, 64, 67], [43, 55, 59, 62, 64]] },
  { root: 52, scale: HIRA, chords: [[40, 55, 59, 62, 66], [48, 55, 59, 64, 66], [45, 55, 59, 60, 64], [47, 57, 59, 64, 66]] },
  { root: 60, scale: HIRA, chords: [[48, 55, 58, 62, 63], [44, 55, 60, 63, 67], [41, 56, 60, 63, 67], [43, 55, 60, 62, 67]] },
];

const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);

interface Note {
  at: number;
  deg: number;
  v: number;
  len: number;
}

export interface Frame {
  dt: number;
  speed: number;
  load: number;
  amb: Ambience;
  inside: boolean;
  bell: number;
  train: number;
  pan: number;
}

export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private music!: GainNode;
  private tone!: BiquadFilterNode;
  private wet!: GainNode;
  private fx!: GainNode;
  private ambBus!: GainNode;
  private kotoBus!: GainNode;
  private trem!: StereoPannerNode;
  private crackle!: GainNode;
  private noise!: AudioBuffer;
  private strings = new Map<number, { buf: AudioBuffer; rate: number }>();
  private loops: Partial<Record<'rain' | 'waves' | 'wind' | 'stream' | 'road' | 'train', { g: GainNode; f: BiquadFilterNode }>> = {};
  private engine: { a: OscillatorNode; b: OscillatorNode; g: GainNode; f: BiquadFilterNode } | null = null;

  private volume = 0.8;
  private quiet = false;
  private radio: RadioId = 'koto';
  private mood = 0;
  private nextMood = 0;
  private r: RNG = rngFrom(Date.now() % 100000);

  private timer = 0;
  private step = 0;
  private at = 0;
  private motif: Note[] = [];
  private answer: Note[] = [];
  private t = 0;
  private wait = { bird: 3, frog: 1, cricket: 1, bell: 0, joint: 0, chime: 7 };

  /** Must be called from a user gesture. */
  async start() {
    if (this.ctx) {
      await this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx({ latencyHint: 'playback' });
    this.ctx = ctx;
    this.build(ctx);
    await ctx.resume().catch(() => undefined);
    this.at = ctx.currentTime + 0.25;
    this.timer = window.setInterval(() => this.schedule(), 60);
  }

  private build(ctx: BaseAudioContext) {
    const gain = (v: number, to?: AudioNode) => {
      const g = ctx.createGain();
      g.gain.value = v;
      if (to) g.connect(to);
      return g;
    };
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 3;
    comp.attack.value = 0.01;
    comp.release.value = 0.25;
    comp.connect(ctx.destination);
    this.master = gain(this.quiet ? 0 : this.volume, comp);

    const conv = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 2.8);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const x = i / len;
        // darker as it decays, like a wooden hall
        const k = 0.75 - 0.62 * x;
        lp += ((this.r() * 2 - 1) - lp) * k;
        d[i] = lp * (1 - x) ** 3.1 * Math.min(1, i / 300);
      }
    }
    conv.buffer = ir;
    conv.connect(gain(0.55, this.master));
    this.wet = gain(1, conv);

    this.tone = ctx.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.frequency.value = 9500;
    this.tone.connect(this.master);
    this.music = gain(0.72, this.tone);
    this.fx = gain(0.8, this.master);
    this.ambBus = gain(0.75, this.master);

    // the koto's paulownia body
    const body = ctx.createBiquadFilter();
    body.type = 'peaking';
    body.frequency.value = 420;
    body.gain.value = 4;
    body.Q.value = 0.9;
    const air = ctx.createBiquadFilter();
    air.type = 'highshelf';
    air.frequency.value = 3600;
    air.gain.value = -5;
    this.kotoBus = gain(1, body);
    body.connect(air);
    air.connect(this.music);
    air.connect(gain(0.42, this.wet));

    this.trem = ctx.createStereoPanner();
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 3.4;
    lfo.connect(gain(0.32, this.trem.pan as unknown as AudioNode));
    lfo.start();
    this.trem.connect(this.music);
    this.trem.connect(gain(0.3, this.wet));

    const n = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const nd = n.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = this.r() * 2 - 1;
    this.noise = n;

    // dust on the record
    const dust = ctx.createBuffer(1, ctx.sampleRate * 5, ctx.sampleRate);
    const dd = dust.getChannelData(0);
    for (let k = 0; k < 90; k++) {
      const i = Math.floor(this.r() * (dd.length - 60));
      const a = this.r() ** 3 * 0.5;
      for (let j = 0; j < 40; j++) dd[i + j] += (this.r() * 2 - 1) * a * Math.exp(-j / 6);
    }
    const ds = ctx.createBufferSource();
    ds.buffer = dust;
    ds.loop = true;
    this.crackle = gain(0, this.music);
    ds.connect(this.crackle);
    ds.start();

    const loop = (type: BiquadFilterType, freq: number, q: number, rate = 1) => {
      const s = ctx.createBufferSource();
      s.buffer = n;
      s.loop = true;
      s.playbackRate.value = rate;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = gain(0, this.ambBus);
      s.connect(f);
      f.connect(g);
      s.start(0, this.r() * 3);
      return { g, f };
    };
    this.loops = {
      rain: loop('highpass', 1500, 0.4, 0.9),
      waves: loop('lowpass', 620, 0.3, 0.7),
      wind: loop('bandpass', 380, 0.8, 0.6),
      stream: loop('bandpass', 1500, 0.7, 0.8),
      road: loop('lowpass', 420, 0.4, 0.55),
      train: loop('lowpass', 170, 0.7, 0.5),
    };

    const a = ctx.createOscillator();
    const b = ctx.createOscillator();
    a.type = 'sawtooth';
    b.type = 'triangle';
    const ef = ctx.createBiquadFilter();
    ef.type = 'lowpass';
    ef.frequency.value = 170;
    const eg = gain(0, this.master);
    a.connect(gain(0.5, ef));
    b.connect(ef);
    ef.connect(eg);
    a.start();
    b.start();
    this.engine = { a, b, g: eg, f: ef };
  }

  // --- settings -------------------------------------------------------------------

  setVolume(v: number, muted: boolean) {
    this.volume = v;
    this.quiet = muted;
    if (this.ctx) this.master.gain.setTargetAtTime(muted ? 0 : v, this.ctx.currentTime, 0.05);
  }

  setRadio(id: RadioId) {
    const old = this.radio;
    this.radio = id;
    const c = this.ctx;
    if (!c || old === id) return;
    // a breath of static between stations
    const t = c.currentTime;
    this.music.gain.cancelScheduledValues(t);
    this.music.gain.setTargetAtTime(0, t, 0.03);
    this.music.gain.setTargetAtTime(0.72, t + 0.42, 0.12);
    this.hiss(t, 0.4, 'bandpass', 1200, 0.05, this.fx, 4, 3200);
    this.step = 0;
    this.motif = [];
    this.at = t + 0.5;
    this.crackle.gain.setTargetAtTime(id === 'koto' ? 0.16 : 0, t, 0.2);
  }

  /** Sets the key from the current station. Takes effect at the next phrase. */
  place(k: number) {
    this.nextMood = k;
  }

  // --- instruments ---------------------------------------------------------------------

  private env(t: number, a: number, peak: number, d: number, to: AudioNode, c = this.ctx!) {
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    g.connect(to);
    return g;
  }

  private osc(type: OscillatorType, f: number, t: number, dur: number, to: AudioNode) {
    const o = this.ctx!.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    o.connect(to);
    o.start(t);
    o.stop(t + dur);
    return o;
  }

  private hiss(t: number, dur: number, type: BiquadFilterType, freq: number, peak: number, to: AudioNode, q = 0.8, sweep = 0, a = 0.004) {
    const c = this.ctx!;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const f = c.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(freq, t);
    if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, t + dur);
    s.connect(f);
    f.connect(this.env(t, a, peak, dur, to));
    s.start(t, this.r() * 3);
    s.stop(t + dur + a + 0.05);
  }

  /** Plucked string (Karplus-Strong), rendered once per pitch. */
  private string(m: number) {
    const hit = this.strings.get(m);
    if (hit) return hit;
    const c = this.ctx!;
    const sr = c.sampleRate;
    const f = hz(m);
    const n = Math.max(8, Math.round(sr / f - 0.5));
    const len = Math.floor(sr * clamp(3.4 - (m - 48) * 0.035, 1.2, 3.4));
    const buf = c.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    const line = new Float32Array(n);
    let lp = 0;
    for (let i = 0; i < n; i++) {
      lp += ((this.r() * 2 - 1) - lp) * 0.62;
      line[i] = lp;
    }
    // plucked near the bridge: a comb that thins the tone
    const pk = Math.max(1, Math.round(n * 0.14));
    const ex = line.slice();
    for (let i = 0; i < n; i++) line[i] = ex[i] - 0.75 * ex[mod(i - pk, n)];
    const loss = Math.exp(-3.2 / (f * clamp(2.9 - (m - 50) * 0.03, 0.9, 3)));
    let p = 0;
    for (let i = 0; i < len; i++) {
      const q = p + 1 === n ? 0 : p + 1;
      const y = line[p];
      line[p] = (y * 0.52 + line[q] * 0.48) * loss;
      d[i] = y * Math.min(1, (len - i) / 2400);
      p = q;
    }
    let peak = 0;
    for (let i = 0; i < 4000 && i < len; i++) peak = Math.max(peak, Math.abs(d[i]));
    for (let i = 0; i < len; i++) d[i] /= peak || 1;
    const s = { buf, rate: (f * (n + 0.5)) / sr };
    this.strings.set(m, s);
    return s;
  }

  private koto(m: number, t: number, v: number, o: { bend?: boolean; pan?: number; to?: AudioNode } = {}) {
    const c = this.ctx!;
    const { buf, rate } = this.string(m);
    const s = c.createBufferSource();
    s.buffer = buf;
    if (o.bend) {
      // press the string behind the bridge, then let it settle
      s.playbackRate.setValueAtTime(rate * 0.945, t);
      s.playbackRate.setTargetAtTime(rate, t + 0.05, 0.045);
    } else {
      s.playbackRate.setValueAtTime(rate * 1.004, t);
      s.playbackRate.setTargetAtTime(rate, t, 0.05);
    }
    const g = c.createGain();
    g.gain.value = v * 0.34;
    const p = c.createStereoPanner();
    p.pan.value = o.pan ?? clamp((m - 67) / 40, -0.4, 0.4);
    s.connect(g);
    g.connect(p);
    p.connect(o.to ?? this.kotoBus);
    s.start(t);
  }

  private shakuhachi(m: number, t: number, dur: number, v: number) {
    const c = this.ctx!;
    const f = hz(m);
    const out = c.createGain();
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2600;
    out.connect(lp);
    lp.connect(this.music);
    const send = c.createGain();
    send.gain.value = 0.75;
    lp.connect(send);
    send.connect(this.wet);
    out.gain.setValueAtTime(0.0001, t);
    out.gain.linearRampToValueAtTime(v * 0.17, t + 0.16);
    out.gain.setTargetAtTime(v * 0.13, t + 0.2, 0.3);
    out.gain.setTargetAtTime(0.0001, t + dur - 0.1, 0.13);
    const end = t + dur + 0.7;
    const vib = c.createOscillator();
    vib.frequency.setValueAtTime(3.8, t);
    vib.frequency.linearRampToValueAtTime(5.2, t + dur);
    const depth = c.createGain();
    depth.gain.setValueAtTime(0, t);
    depth.gain.setValueAtTime(0, t + 0.35);
    depth.gain.linearRampToValueAtTime(f * 0.011, t + Math.max(0.6, dur * 0.8));
    vib.connect(depth);
    vib.start(t);
    vib.stop(end);
    for (const [type, k, a] of [['sine', 1, 1], ['triangle', 1, 0.32], ['sine', 2, 0.13], ['sine', 3, 0.05]] as const) {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(f * k * 0.952, t);
      o.frequency.setTargetAtTime(f * k, t + 0.04, 0.05);
      depth.connect(o.frequency);
      const g = c.createGain();
      g.gain.value = a;
      o.connect(g);
      g.connect(out);
      o.start(t);
      o.stop(end);
    }
    const s = c.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = f * 2.02;
    bp.Q.value = 2.4;
    const ng = c.createGain();
    ng.gain.setValueAtTime(0.9, t);
    ng.gain.setTargetAtTime(0.26, t + 0.06, 0.12);
    s.connect(bp);
    bp.connect(ng);
    ng.connect(out);
    s.start(t, this.r() * 3);
    s.stop(end);
  }

  private keys(ms: number[], t: number, dur: number, v: number) {
    const c = this.ctx!;
    ms.forEach((m, i) => {
      const f = hz(m);
      const tt = t + i * 0.011;
      const g = this.env(tt, 0.005, v * 0.085, dur + 0.9, this.trem);
      const car = c.createOscillator();
      car.frequency.value = f;
      const mod1 = c.createOscillator();
      mod1.frequency.value = f;
      const idx = c.createGain();
      idx.gain.setValueAtTime(f * 1.5 * v, tt);
      idx.gain.exponentialRampToValueAtTime(f * 0.16, tt + 0.7);
      mod1.connect(idx);
      idx.connect(car.frequency);
      car.connect(g);
      const tine = this.env(tt, 0.002, v * 0.012, 0.22, this.trem);
      const end = tt + dur + 1;
      this.osc('sine', f * 14, tt, 0.3, tine);
      for (const o of [car, mod1]) {
        o.start(tt);
        o.stop(end);
      }
    });
  }

  private pad(ms: number[], t: number, dur: number, v: number) {
    const c = this.ctx!;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(420, t);
    f.frequency.linearRampToValueAtTime(880, t + dur * 0.5);
    f.frequency.linearRampToValueAtTime(460, t + dur + 1);
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v * 0.055, t + Math.min(1.6, dur * 0.5));
    g.gain.setValueAtTime(v * 0.055, t + dur);
    g.gain.linearRampToValueAtTime(0, t + dur + 1.7);
    f.connect(g);
    g.connect(this.music);
    const send = c.createGain();
    send.gain.value = 0.6;
    g.connect(send);
    send.connect(this.wet);
    for (const m of ms) {
      for (const cents of [-7, 6]) {
        const o = this.osc('sawtooth', hz(m), t, dur + 1.8, f);
        o.detune.value = cents;
      }
    }
  }

  private bass(m: number, t: number, dur: number, v: number) {
    const g = this.env(t, 0.012, v * 0.3, dur, this.music);
    this.osc('sine', hz(m), t, dur + 0.1, g);
    const h = this.env(t, 0.008, v * 0.05, dur * 0.6, this.music);
    this.osc('triangle', hz(m) * 2, t, dur + 0.1, h);
  }

  private kick(t: number, v: number) {
    const o = this.osc('sine', 120, t, 0.32, this.env(t, 0.003, v * 0.42, 0.26, this.music));
    o.frequency.exponentialRampToValueAtTime(46, t + 0.09);
  }
  private rim(t: number, v: number) {
    this.hiss(t, 0.11, 'bandpass', 1700, v * 0.16, this.music, 1.1);
    this.osc('triangle', 210, t, 0.08, this.env(t, 0.002, v * 0.09, 0.06, this.music));
  }
  private hat(t: number, v: number, open = false) {
    this.hiss(t, open ? 0.14 : 0.035, 'highpass', 7200, v * 0.05, this.music, 0.7);
  }

  /** Glass wind bell. */
  private furin(t: number, m: number, v: number, pan = 0) {
    const c = this.ctx!;
    const p = c.createStereoPanner();
    p.pan.value = pan;
    p.connect(this.fx);
    const send = c.createGain();
    send.gain.value = 0.7;
    p.connect(send);
    send.connect(this.wet);
    const f = hz(m);
    for (const [k, a, d] of [[1, 1, 1.7], [2.74, 0.42, 0.9], [5.38, 0.16, 0.4]] as const) this.osc('sine', f * k, t, d + 0.1, this.env(t, 0.002, v * a * 0.1, d, p));
  }

  // --- composition --------------------------------------------------------------------------

  private pitch(deg: number, lift = 0) {
    const m = MOODS[this.mood];
    const i = Math.round(deg);
    return m.root + lift + m.scale[mod(i, 5)] + 12 * Math.floor(i / 5);
  }

  /** Two bars of melody, sung mostly by step with a leap or two. */
  private phrase(from: number): Note[] {
    const r = this.r;
    const rhythm = pick(r, [
      [0, 6, 8, 12, 20], [0, 3, 6, 12, 16, 22], [0, 8, 10, 12, 16, 24], [4, 6, 8, 14, 16, 24], [0, 4, 6, 8, 16, 20, 22, 24], [2, 4, 8, 16, 18, 22], [0, 12, 14, 16, 24],
    ]);
    let d = from;
    return rhythm.map((at, i) => {
      if (i) d += pick(r, [-2, -1, -1, 1, 1, 2, -1, 1, 0]);
      d = clamp(d, 3, 12);
      if (i === rhythm.length - 1) d = pick(r, [5, 5, 8, 7]);
      return { at, deg: d, v: range(r, 0.62, 0.95) * (at % 8 === 0 ? 1.08 : 0.9), len: (rhythm[i + 1] ?? 30) - at };
    });
  }

  private schedule() {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    if (this.at < c.currentTime - 0.5) this.at = c.currentTime + 0.1; // tab was asleep
    while (this.at < c.currentTime + 0.32) {
      if (this.radio !== 'off') this.play(this.step, this.at);
      const bpm = this.radio === 'night' ? 92 : this.radio === 'shaku' ? 58 : 74;
      const six = 60 / bpm / 4;
      const swing = this.radio === 'koto' ? 0.16 : this.radio === 'night' ? 0.06 : 0;
      this.at += six * (this.step % 2 === 0 ? 1 + swing : 1 - swing);
      this.step++;
    }
  }

  private play(step: number, t: number) {
    const r = this.r;
    const q = step % 32; // place within a two-bar phrase
    const bar = Math.floor(step / 16);
    const part = Math.floor(step / 32) % 8;
    if (q === 0 && part % 2 === 0) this.mood = this.nextMood;
    const M = MOODS[this.mood];
    const per = this.radio === 'night' ? 1 : 2;
    const ch = M.chords[Math.floor(bar / per) % 4];
    const [root, ...tones] = ch;

    if (q === 0) {
      if (part === 0 || !this.motif.length) {
        this.motif = this.phrase(pick(r, [5, 6, 7, 8]));
        this.answer = this.phrase(pick(r, [7, 8, 9]));
      }
    }
    const verse = Math.floor(step / 256) % 3; // thin the texture out now and then

    if (this.radio === 'koto') {
      if (q === 0) this.pad(tones, t, 60 / 74 * 8 - 0.6, 0.85);
      const line = part % 4 === 2 ? this.answer : this.motif;
      if (part !== 3 && part !== 7) {
        for (const n of line) {
          if (n.at !== q) continue;
          const last = n.at === line[line.length - 1].at;
          const deg = last && part % 4 === 1 ? n.deg - 1 : n.deg;
          const m = this.pitch(deg, 0);
          if (!last && r() < 0.13) this.koto(this.pitch(deg + 1), t - 0.07 > 0 ? Math.max(this.ctx!.currentTime, t - 0.07) : t, n.v * 0.5);
          this.koto(m, t, n.v, { bend: r() < 0.2 });
          if (r() < 0.14) this.koto(m - 12, t + 0.012, n.v * 0.6);
        }
      } else if (q === 0 && r() < 0.6) {
        // sararin: a falling sweep across the strings
        for (let i = 0; i < 11; i++) this.koto(this.pitch(12 - i), t + i * 0.052 + i * i * 0.0014, 0.52 - i * 0.026);
      } else if (q >= 16 && q % 4 === 0) {
        this.koto(tones[(q / 4) % tones.length] + 12, t, 0.42);
      }
      if (verse !== 2) {
        const b = step % 16;
        if (b === 0 || b === 10) this.kick(t, b ? 0.55 : 0.8);
        if (b === 4 || b === 12) this.rim(t, 0.75);
        if (b % 2 === 0) this.hat(t, b % 4 === 2 ? 0.95 : 0.55);
        if (b === 15 && r() < 0.3) this.hat(t, 0.4);
      }
      const b = step % 16;
      if (b === 0) this.bass(root, t, 1.25, 0.95);
      if (b === 7 && r() < 0.7) this.bass(root, t, 0.3, 0.55);
      if (b === 10) this.bass(root + (r() < 0.4 ? 7 : 0), t, 0.7, 0.75);
    } else if (this.radio === 'shaku') {
      if (q === 0) {
        this.pad(tones, t, (60 / 58) * 8 - 0.4, 1.15);
        this.bass(root, t, 5, 0.6);
      }
      if (part % 2 === 0 || part === 5) {
        const line = part % 4 === 2 ? this.answer : this.motif;
        for (let i = 0; i < line.length; i += 2) {
          const n = line[i];
          if (n.at === q) this.shakuhachi(this.pitch(n.deg), t, clamp(((line[i + 2]?.at ?? 31) - n.at) * (60 / 58 / 4) * 0.94, 0.7, 4.2), n.v);
        }
      } else if (q % 8 === 4 && r() < 0.6) {
        this.koto(pick(r, tones) + 12, t, 0.44, { pan: range(r, -0.5, 0.5) });
      }
      if (q === 20 && r() < 0.22) this.furin(t, this.pitch(15), 0.32, range(r, -0.6, 0.6));
    } else if (this.radio === 'night') {
      const b = step % 16;
      if (b === 0) this.keys(tones, t, 0.75, 0.95);
      if (b === 6 || (b === 11 && r() < 0.7)) this.keys(tones, t, 0.28, 0.6);
      if (q === 0) this.pad(tones, t, (60 / 92) * 4, 0.5);
      if (b === 0 || b === 6 || b === 8 || b === 14) this.bass(b === 14 ? root + 12 : b === 6 ? root + 7 : root, t, b === 0 ? 0.55 : 0.26, b === 0 ? 1 : 0.7);
      if (b === 0 || b === 7 || b === 10) this.kick(t, b === 7 ? 0.5 : 0.85);
      if (b === 4 || b === 12) this.rim(t, 1);
      this.hat(t, b % 4 === 2 ? 1 : 0.42, b === 14 && r() < 0.4);
      if (verse !== 1 && part % 4 !== 3) {
        const line = part % 4 === 2 ? this.answer : this.motif;
        for (const n of line) if (n.at === q) this.koto(this.pitch(n.deg), t, n.v * 0.72, { bend: r() < 0.25 });
      }
    }
  }

  // --- events ------------------------------------------------------------------------------------

  /** A paper crane rings a note from the scale the music is in. */
  crane(n: number, pan: number) {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime + 0.005;
    const m = this.pitch(n + 5, 0);
    this.furin(t, m + 12, 0.62, pan * 0.6);
    this.koto(m, t, 0.72, { pan: pan * 0.5, to: this.fx });
  }

  /** Wooden seal on paper, then a far-off temple bell. */
  stamp() {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime + 0.01;
    this.hiss(t, 0.07, 'lowpass', 900, 0.5, this.fx, 0.5);
    const o = this.osc('sine', 170, t, 0.2, this.env(t, 0.002, 0.55, 0.13, this.fx));
    o.frequency.exponentialRampToValueAtTime(72, t + 0.08);
    const b = t + 0.55;
    const send = c.createGain();
    send.gain.value = 0.8;
    send.connect(this.wet);
    send.connect(this.fx);
    const f = hz(this.pitch(0) - 12);
    for (const [k, a, d] of [[1, 1, 7], [1.006, 0.7, 6.4], [1.51, 0.34, 4.2], [2.03, 0.42, 3.4], [2.76, 0.2, 2], [3.9, 0.1, 1]] as const) {
      this.osc('sine', f * k, b, d + 0.2, this.env(b, 0.02, a * 0.12, d, send));
    }
  }

  private beep(f: number, v: number, pan: number, at: number) {
    const c = this.ctx!;
    const p = c.createStereoPanner();
    p.pan.value = pan;
    p.connect(this.fx);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1900;
    lp.connect(p);
    for (const d of [0, 0.19]) {
      const g = c.createGain();
      const t = at + d;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(v, t + 0.012);
      g.gain.setValueAtTime(v, t + 0.1);
      g.gain.linearRampToValueAtTime(0, t + 0.135);
      g.connect(lp);
      this.osc('square', f, t, 0.15, g);
      this.osc('square', f * 1.26, t, 0.15, g);
    }
  }
  horn() {
    if (this.ctx) this.beep(415, 0.055, 0, this.ctx.currentTime);
  }
  reply() {
    if (this.ctx) this.beep(330, 0.03, 0.35, this.ctx.currentTime);
  }

  boom(dist: number, pan: number) {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime + dist / 340;
    const v = clamp(110 / dist, 0.25, 0.9);
    const p = c.createStereoPanner();
    p.pan.value = pan;
    p.connect(this.fx);
    const send = c.createGain();
    send.gain.value = 0.9;
    p.connect(send);
    send.connect(this.wet);
    const o = this.osc('sine', 92, t, 0.8, this.env(t, 0.004, v * 0.5, 0.55, p));
    o.frequency.exponentialRampToValueAtTime(34, t + 0.35);
    this.hiss(t, 0.6, 'lowpass', 460, v * 0.34, p, 0.4, 90);
    for (let i = 0; i < 9; i++) this.hiss(t + 0.35 + this.r() * 0.9, 0.025, 'highpass', 3200, v * 0.035, p, 0.6);
  }

  // --- the world around the car --------------------------------------------------------------------

  private uguisu(t: number, v: number, pan: number) {
    // the bush warbler's hoo... hokekyo
    const c = this.ctx!;
    const p = c.createStereoPanner();
    p.pan.value = pan;
    p.connect(this.ambBus);
    const send = c.createGain();
    send.gain.value = 0.8;
    p.connect(send);
    send.connect(this.wet);
    const f0 = range(this.r, 1750, 2000);
    const g = c.createGain();
    g.connect(p);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v * 0.05, t + 0.75);
    g.gain.linearRampToValueAtTime(0, t + 0.92);
    const o = this.osc('sine', f0, t, 1.75, g);
    const k = t + 1.02;
    for (const [d, f, a] of [[0, f0 * 1.36, 0.7], [0.09, f0 * 1.95, 1], [0.17, f0 * 1.2, 0.85], [0.3, f0 * 1.62, 0.8], [0.46, f0 * 1.16, 0]] as const) {
      o.frequency.linearRampToValueAtTime(f, k + d);
      g.gain.linearRampToValueAtTime(v * 0.075 * a, k + d + 0.01);
    }
    o.frequency.setValueAtTime(f0, t + 0.9);
  }

  private chirp(t: number, v: number, pan: number) {
    const p = this.ctx!.createStereoPanner();
    p.pan.value = pan;
    p.connect(this.ambBus);
    const n = 2 + Math.floor(this.r() * 3);
    for (let i = 0; i < n; i++) {
      const s = t + i * range(this.r, 0.1, 0.17);
      const o = this.osc('sine', range(this.r, 4300, 5400), s, 0.08, this.env(s, 0.008, v * 0.026, 0.05, p));
      o.frequency.exponentialRampToValueAtTime(3300, s + 0.06);
    }
  }

  private frog(t: number, v: number, pan: number) {
    const c = this.ctx!;
    const p = c.createStereoPanner();
    p.pan.value = pan;
    p.connect(this.ambBus);
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = range(this.r, 950, 1750);
    bp.Q.value = 5;
    bp.connect(p);
    const n = 4 + Math.floor(this.r() * 8);
    const gap = range(this.r, 0.085, 0.13);
    const f = range(this.r, 70, 120);
    for (let i = 0; i < n; i++) {
      const s = t + i * gap;
      this.osc('sawtooth', f, s, 0.07, this.env(s, 0.012, v * 0.1, 0.045, bp));
    }
  }

  private suzumushi(t: number, v: number, pan: number) {
    const c = this.ctx!;
    const p = c.createStereoPanner();
    p.pan.value = pan;
    p.connect(this.ambBus);
    const f = range(this.r, 3900, 4500);
    for (let k = 0; k < 2 + Math.floor(this.r() * 2); k++) {
      const s = t + k * 0.95;
      const g = c.createGain();
      g.gain.setValueAtTime(0, s);
      g.gain.linearRampToValueAtTime(v * 0.013, s + 0.45);
      g.gain.linearRampToValueAtTime(0, s + 0.85);
      g.connect(p);
      const am = c.createGain();
      am.gain.value = 0.5;
      am.connect(g);
      this.osc('sine', 24, s, 0.9, am.gain as unknown as AudioNode);
      this.osc('sine', f, s, 0.9, am);
    }
  }

  update(o: Frame) {
    const c = this.ctx;
    if (!c || c.state !== 'running' || !this.engine) return;
    const t = c.currentTime;
    this.t += o.dt;
    const set = (p: AudioParam, v: number, k = 0.12) => p.setTargetAtTime(v, t, k);
    const { amb } = o;
    const T = this.t;
    const L = this.loops as Required<typeof this.loops>;
    const muffle = o.inside ? 0.62 : 1;
    set(L.rain.g.gain, amb.rain * 0.085 * muffle);
    set(L.rain.f.frequency, o.inside ? 700 : 1500);
    // long swells, with the hiss of shingle as each one draws back
    const swell = Math.max(0, Math.sin(T * 0.72)) ** 2 * 0.7 + Math.max(0, Math.sin(T * 0.47 + 1.7)) ** 3 * 0.6;
    set(L.waves.g.gain, amb.waves * (0.05 + 0.24 * swell) * muffle, 0.25);
    set(L.waves.f.frequency, 380 + 900 * swell, 0.25);
    const gust = 0.5 + 0.5 * Math.sin(T * 0.31) * Math.sin(T * 0.113 + 2);
    set(L.wind.g.gain, amb.wind * (0.025 + 0.09 * gust) * muffle, 0.4);
    set(L.wind.f.frequency, 260 + 320 * gust, 0.4);
    set(L.stream.g.gain, amb.stream * 0.022 * muffle);
    set(L.stream.f.frequency, 1300 + 500 * Math.sin(T * 5.1) * Math.sin(T * 3.3));
    set(L.road.g.gain, smooth(0, 16, o.speed) * 0.16);
    set(L.road.f.frequency, (260 + o.speed * 22) * (o.inside ? 0.7 : 1));
    set(L.train.g.gain, o.train ** 1.6 * 0.95);

    // a small two-cylinder engine with four gears
    const kmh = o.speed * 3.6;
    const gear = kmh < 13 ? 0 : kmh < 28 ? 1 : kmh < 46 ? 2 : 3;
    const lo = [0, 13, 28, 46][gear];
    const hi = [15, 31, 50, 74][gear];
    const rev = 0.24 + 0.62 * clamp((kmh - lo) / (hi - lo) + (gear ? 0.18 : 0));
    const f = o.speed < 0.2 ? 27 : 24 + rev * 48;
    set(this.engine.a.frequency, f, 0.09);
    set(this.engine.b.frequency, f * 2.01, 0.09);
    set(this.engine.f.frequency, 120 + rev * 210 + o.load * 120, 0.1);
    set(this.engine.g.gain, 0.034 + 0.03 * smooth(0, 6, o.speed) + 0.035 * o.load, 0.15);

    const w = this.wait;
    const r = this.r;
    const at = t + 0.05;
    const tick = (k: keyof typeof w, amount: number, a: number, b: number, fn: () => void) => {
      if (amount <= 0.02) return;
      w[k] -= o.dt * (0.35 + 0.65 * amount);
      if (w[k] > 0) return;
      w[k] = range(r, a, b);
      fn();
    };
    tick('bird', amb.birds, 2.4, 7, () => (r() < 0.45 ? this.uguisu(at, amb.birds, range(r, -0.8, 0.8)) : this.chirp(at, amb.birds, range(r, -0.9, 0.9))));
    tick('frog', amb.frogs, 0.25, 1.1, () => this.frog(at, amb.frogs * range(r, 0.3, 1), range(r, -0.9, 0.9)));
    tick('cricket', amb.crickets, 0.6, 1.9, () => this.suzumushi(at, amb.crickets * range(r, 0.4, 1), range(r, -0.9, 0.9)));
    tick('bell', o.bell, 0.42, 0.42, () => {
      for (const q of [688, 742]) {
        this.osc('triangle', q, at, 0.42, this.env(at, 0.002, 0.075 * o.bell ** 1.3, 0.36, this.fx));
        this.osc('sine', q * 2.4, at, 0.16, this.env(at, 0.001, 0.02 * o.bell, 0.12, this.fx));
      }
    });
    tick('joint', o.train, 0.62, 0.62, () => {
      for (const d of [0, 0.13]) {
        this.hiss(at + d, 0.07, 'bandpass', 230, 0.34 * o.train, this.fx, 1.2);
        this.osc('sine', 92, at + d, 0.12, this.env(at + d, 0.003, 0.16 * o.train, 0.09, this.fx));
      }
    });
  }

  /** Hush while the tab is in the background. */
  sleep(on: boolean) {
    if (!this.ctx) return;
    void (on ? this.ctx.suspend() : this.ctx.resume()).catch(() => undefined);
  }

  dispose() {
    window.clearInterval(this.timer);
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
  }

  /** Renders a few seconds offline, for checking levels. */
  static async measure(radio: RadioId, mood: number, seconds = 24) {
    const s = new Sound();
    const off = new OfflineAudioContext(2, 44100 * seconds, 44100);
    (s as unknown as { ctx: BaseAudioContext }).ctx = off;
    s.build(off);
    s.radio = radio;
    s.mood = s.nextMood = mood;
    s.at = 0.05;
    const six = 60 / (radio === 'night' ? 92 : radio === 'shaku' ? 58 : 74) / 4;
    if (radio !== 'off') for (let i = 0; s.at < seconds - 1; i++, s.at += six) s.play(i, s.at);
    const b = await off.startRendering();
    const x = b.getChannelData(0);
    let peak = 0;
    let sum = 0;
    let bad = 0;
    for (const v of x) {
      if (!Number.isFinite(v)) bad++;
      peak = Math.max(peak, Math.abs(v));
      sum += v * v;
    }
    return { radio, mood, peak: +peak.toFixed(3), rms: +Math.sqrt(sum / x.length).toFixed(4), bad };
  }
}
