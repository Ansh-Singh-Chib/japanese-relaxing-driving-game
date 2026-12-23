import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { CAMERAS, Game, type CamMode, type Hud, type Margins } from './game/game';
import { RADIO, type RadioId } from './game/sound';
import { STATIONS } from './game/stations';
import { PAINTS, type PaintId } from './game/vehicles';
import { Cartouche, Footer, PoemCard, PromptBar, TouchPad } from './ui/Drive';
import { PrintSheet, StampBook } from './ui/Panels';
import { composePrint } from './ui/print';
import { loadSave, writeSave, type Save } from './ui/save';
import { InkDefs } from './ui/Stamp';
import { TitlePanel, TitleSlip } from './ui/Title';

const VIEWS: Record<CamMode, string> = {
  chase: 'Behind the car',
  seat: 'Driver’s seat',
  scroll: 'Picture scroll',
  high: 'Bird’s eye',
  roadside: 'From the roadside',
};
const paintHex = (id: PaintId) => (PAINTS.find((p) => p.id === id) ?? PAINTS[0]).hex;

function marginsFor(w: number, h: number, title: boolean): Margins {
  const small = w < 760;
  const short = h < 500;
  const side = small ? 8 : short ? 12 : 18;
  const b = title ? (small ? Math.min(h * 0.46, 300) : short ? 104 : h < 700 ? 150 : 172) : small ? 102 : short ? 58 : 74;
  return { l: side, t: side, r: side, b: Math.round(b) };
}

const HINTS_KEYS: ReactNode[] = [
  'Hold the up arrow to go faster, the down arrow to slow down. Let go and the car keeps its pace.',
  'Left and right drift across the road. Try steering through a line of paper cranes.',
  'C changes the view, R changes the radio, H sounds the horn.',
];
const HINTS_TOUCH: ReactNode[] = [
  'The right-hand arrows set your speed. Let go and the car keeps its pace.',
  'The left-hand arrows drift across the road. Try steering through a line of paper cranes.',
];

export default function App() {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const game = useRef<Game | null>(null);

  const [save, setSave] = useState(loadSave);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [phase, setPhase] = useState<'title' | 'drive'>('title');
  const [hud, setHud] = useState<Hud>({ speed: 0, station: 0, progress: 0, toStop: null, prompt: null, parked: true });
  const [rest, setRest] = useState<number | null>(null);
  const [book, setBook] = useState(false);
  const [photo, setPhoto] = useState(false);
  const [print, setPrint] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [lesson, setLesson] = useState(-1);
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  const [touch] = useState(() => window.matchMedia('(pointer: coarse)').matches);

  const small = size.w < 760;
  const short = size.h < 500;
  const first = useRef(save);

  const patch = useCallback((p: Partial<Save> | ((s: Save) => Partial<Save>)) => {
    setSave((s) => ({ ...s, ...(typeof p === 'function' ? p(s) : p) }));
  }, []);
  useEffect(() => writeSave(save), [save]);

  // --- the game itself ---------------------------------------------------------------

  useEffect(() => {
    let g: Game;
    try {
      g = new Game(canvas.current!, {
        hud: setHud,
        ready: () => setReady(true),
        station: (k) => patch({ last: k }),
        crane: () => patch((s) => ({ cranes: s.cranes + 1 })),
        stamp: (k) => {
          setRest(k);
          patch((s) => ({ stamps: s.stamps.includes(k) ? s.stamps : [...s.stamps, k].sort((a, b) => a - b) }));
          window.setTimeout(() => g.sound.stamp(), 1180);
        },
      });
    } catch {
      setFailed(true);
      return;
    }
    game.current = g;
    if (window.location.hash === '#debug' || window.location.hash === '#still') (window as unknown as { __g: Game }).__g = g;
    let gone = false;
    const s = first.current;
    g.sound.setVolume(s.volume, s.muted);
    g.sound.setRadio(s.radio);
    const { innerWidth: w, innerHeight: h, devicePixelRatio: d } = window;
    g.resize(w, h, d, marginsFor(w, h, true));

    // signs and seals are painted with these faces, so wait for them (but never for long)
    const faces = Promise.all([
      document.fonts.load('700 40px "Shippori Mincho B1"', '道草Aa'),
      document.fonts.load('500 40px "Shippori Mincho B1"', '道草Aa'),
      document.fonts.load('400 40px "Yuji Boku"', '道草'),
    ]).catch(() => undefined);
    void Promise.race([faces, new Promise((r) => setTimeout(r, 2500))])
      .then(() => (gone ? undefined : g.init(paintHex(s.paint))))
      .then(() => {
        if (!gone && window.location.hash !== '#still') g.start();
      });
    const sleep = () => g.sound.sleep(document.hidden);
    document.addEventListener('visibilitychange', sleep);
    return () => {
      gone = true;
      document.removeEventListener('visibilitychange', sleep);
      g.dispose();
      game.current = null;
    };
  }, [patch]);

  // --- paper margin ----------------------------------------------------------------------

  useEffect(() => {
    const fit = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

  const goal = useMemo(() => marginsFor(size.w, size.h, phase === 'title'), [size, phase]);
  const now = useRef<Margins>(goal);
  const sized = useRef(size);
  const vars = useCallback((m: Margins) => {
    now.current = m;
    const st = root.current?.style;
    for (const k of ['l', 't', 'r', 'b'] as const) st?.setProperty(`--m${k}`, `${m[k]}px`);
  }, []);
  useEffect(() => {
    const g = game.current;
    if (sized.current !== size) {
      sized.current = size;
      g?.resize(size.w, size.h, window.devicePixelRatio, goal);
      vars(goal);
      return;
    }
    const from = { ...now.current };
    const t0 = performance.now();
    let id = 0;
    const tick = (t: number) => {
      const f = Math.min(1, Math.max(0, (t - t0) / 1100));
      const e = 1 - (1 - f) ** 3;
      const m = { l: 0, t: 0, r: 0, b: 0 };
      for (const k of ['l', 't', 'r', 'b'] as const) m[k] = from[k] + (goal[k] - from[k]) * e;
      vars(m);
      game.current?.setMargins(m);
      if (f < 1) id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [goal, size, vars]);

  // --- small announcements -------------------------------------------------------------------

  const noteTimer = useRef(0);
  const say = useCallback((text: string, ms = 1900) => {
    setNote(text);
    window.clearTimeout(noteTimer.current);
    noteTimer.current = window.setTimeout(() => setNote(null), ms);
  }, []);

  const lessons = touch ? HINTS_TOUCH : HINTS_KEYS;
  useEffect(() => {
    if (phase !== 'drive' || save.taught || hud.parked) return;
    if (lesson < 0) {
      setLesson(0);
      return;
    }
    const id = window.setTimeout(() => {
      if (lesson + 1 < lessons.length) setLesson(lesson + 1);
      else patch({ taught: true });
    }, 7500);
    return () => window.clearTimeout(id);
  }, [phase, save.taught, hud.parked, lesson, lessons.length, patch]);

  useEffect(() => {
    if (game.current) game.current.wish = save.cranes >= 1000;
    if (save.cranes === 1000) say('A thousand cranes. Make a wish.', 7000);
  }, [save.cranes, say, ready]);

  // --- actions -----------------------------------------------------------------------------------

  const start = (k: number) => {
    const g = game.current;
    if (!g || !ready) return;
    void g.sound.start();
    setPhase('drive');
    if (k === 0) g.begin();
    else g.travel(k);
    g.setCamera(save.cam);
  };
  const setView = useCallback(
    (m: CamMode) => {
      game.current?.setCamera(m);
      patch({ cam: m });
      say(VIEWS[m]);
    },
    [patch, say],
  );
  const nextView = useCallback(() => {
    const at = CAMERAS.indexOf(game.current?.cam ?? 'chase');
    setView(CAMERAS[(at + 1) % CAMERAS.length]);
  }, [setView]);
  const setRadio = useCallback(
    (id: RadioId) => {
      game.current?.sound.setRadio(id);
      patch({ radio: id });
    },
    [patch],
  );
  const setVolume = useCallback(
    (volume: number, muted: boolean) => {
      game.current?.sound.setVolume(volume, muted);
      patch({ volume, muted });
    },
    [patch],
  );
  const openBook = useCallback((on: boolean) => {
    setBook(on);
    if (game.current) game.current.hold = on;
  }, []);
  const openPhoto = useCallback((on: boolean) => {
    setPhoto(on);
    game.current?.setPhoto(on);
  }, []);
  const shoot = useCallback(() => {
    const g = game.current;
    if (!g) return;
    composePrint(g.capture(), g.station).toBlob((b) => b && setPrint(URL.createObjectURL(b)), 'image/png');
  }, []);
  const closePrint = useCallback(() => {
    setPrint((u) => {
      if (u) URL.revokeObjectURL(u);
      return null;
    });
  }, []);

  // --- keyboard --------------------------------------------------------------------------------------

  const live = useRef({ phase, book, photo, print, save });
  live.current = { phase, book, photo, print, save };
  useEffect(() => {
    const held: Record<string, 'left' | 'right' | 'up' | 'down'> = {
      arrowleft: 'left', a: 'left', arrowright: 'right', d: 'right', arrowup: 'up', w: 'up', arrowdown: 'down', s: 'down',
    };
    const down = (e: KeyboardEvent) => {
      const g = game.current;
      const st = live.current;
      if (!g || st.phase !== 'drive' || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      const el = e.target as HTMLElement;
      if (st.print) {
        if (k === 'escape') closePrint();
        return;
      }
      if (st.book) {
        if (k === 'escape' || k === 'b') openBook(false);
        return;
      }
      if (st.photo) {
        if (k === 'escape' || k === 'p') openPhoto(false);
        else if (k === 'enter' && el.tagName !== 'BUTTON') shoot();
        return;
      }
      if (el.tagName === 'INPUT') return;
      if (held[k]) {
        g.input[held[k]] = true;
        e.preventDefault();
        return;
      }
      if (e.repeat) return;
      if (k === ' ') {
        if (el.tagName === 'BUTTON') return;
        e.preventDefault();
        g.action();
      } else if (k === 'c') nextView();
      else if (k === 'h') g.horn();
      else if (k === 'p') openPhoto(true);
      else if (k === 'b') openBook(true);
      else if (k === 'm') {
        setVolume(st.save.volume, !st.save.muted);
        say(st.save.muted ? 'Sound on' : 'Muted');
      } else if (k === 'r') {
        const next = RADIO[(RADIO.findIndex((x) => x.id === st.save.radio) + 1) % RADIO.length];
        setRadio(next.id);
        say(next.name);
      }
    };
    const up = (e: KeyboardEvent) => {
      const h = held[e.key.toLowerCase()];
      if (h && game.current) game.current.input[h] = false;
    };
    const drop = () => {
      const g = game.current;
      if (g) g.input.left = g.input.right = g.input.up = g.input.down = false;
    };
    // a mouse click should not leave a button swallowing the space bar
    const unfocus = (e: MouseEvent) => {
      const el = document.activeElement;
      if (e.detail > 0 && el instanceof HTMLButtonElement) el.blur();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', drop);
    window.addEventListener('click', unfocus);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', drop);
      window.removeEventListener('click', unfocus);
    };
  }, [closePrint, nextView, openBook, openPhoto, say, setRadio, setVolume, shoot]);

  const driving = phase === 'drive' && !photo;
  const hint = note ?? (!save.taught && lesson >= 0 && !hud.parked ? lessons[lesson] : null);

  return (
    <div ref={root} className="fixed inset-0 select-none">
      <InkDefs />
      <canvas ref={canvas} className="absolute inset-0 h-full w-full" aria-label="A small car on an old Japanese road, drawn as a woodblock print" />

      {failed && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-8 text-center">
          <h1 className="text-[42px] font-bold leading-none">Michikusa</h1>
          <p className="max-w-[26rem] text-[18px] leading-snug">This drive needs WebGL 2, and this browser has it switched off. It should run in an up-to-date Chrome, Firefox, Edge or Safari.</p>
        </div>
      )}

      {!failed && (
        <div className="pointer-events-none absolute inset-0">
          {phase === 'title' && (
            <>
              <TitleSlip small={small} short={short} />
              <TitlePanel
                ready={ready}
                paint={save.paint}
                last={save.last}
                small={small}
                short={short}
                onPaint={(id) => {
                  patch({ paint: id });
                  game.current?.setPaint(paintHex(id));
                }}
                onStart={start}
              />
            </>
          )}

          {driving && (
            <>
              <Cartouche k={hud.station} small={small || short} />
              {rest !== null && hud.parked && !book && <PoemCard k={rest} small={small || size.h < 640} />}
              <PromptBar hud={hud} touch={touch} hint={hint} onAction={() => game.current?.action()} />
              {touch && <TouchPad game={game} />}
              <Footer
                hud={hud}
                stamps={save.stamps}
                cranes={save.cranes}
                radio={save.radio}
                volume={save.volume}
                muted={save.muted}
                small={small}
                touch={touch}
                onRadio={setRadio}
                onVolume={setVolume}
                onView={nextView}
                onPhoto={() => openPhoto(true)}
                onBook={() => openBook(true)}
              />
            </>
          )}

          {photo && (
            <div
              className={`pointer-events-auto absolute bottom-0 flex items-center px-2 ${small ? 'flex-col justify-center gap-2' : 'justify-between gap-6'}`}
              style={{ left: 'var(--ml)', right: 'var(--mr)', height: 'var(--mb)' }}
            >
              <p className="text-[16px]">{touch ? 'Drag to walk around the car.' : 'Drag to walk around the car. Scroll to step closer or further away.'}</p>
              <div className="flex items-center gap-3">
                <button type="button" onClick={() => openPhoto(false)} className="px-3 py-2.5 text-[16px] underline decoration-rule decoration-[1.5px] underline-offset-4 hover:decoration-ink">
                  Back to the road
                </button>
                <button type="button" onClick={shoot} className="bg-shu px-7 py-2.5 text-[17px] font-bold text-slip hover:bg-shu-deep">
                  Make a print
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {book && (
        <StampBook
          stamps={save.stamps}
          cranes={save.cranes}
          here={hud.station}
          onClose={() => openBook(false)}
          onTravel={(k) => {
            openBook(false);
            setRest(null);
            game.current?.travel(k);
          }}
        />
      )}
      {print && <PrintSheet url={print} name={STATIONS[hud.station].name} onClose={closePrint} />}
    </div>
  );
}
