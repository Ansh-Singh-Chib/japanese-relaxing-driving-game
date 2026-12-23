import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Game, Hud } from '../game/game';
import { LEG, TRIP } from '../game/road';
import { RADIO, type RadioId } from '../game/sound';
import { STATIONS } from '../game/stations';
import { Arrow, BookIcon, CameraIcon, CraneIcon, HelpIcon, MutedIcon, RadioIcon, ViewIcon } from './icons';
import { Stamp } from './Stamp';

const Key = ({ children }: { children: ReactNode }) => (
  <kbd className="ml-3 inline-flex h-6 min-w-6 items-center justify-center rounded-[3px] border border-current px-1.5 font-mincho text-[13px] leading-none opacity-75">{children}</kbd>
);
const Up = () => (
  <svg viewBox="0 0 12 12" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="1.6" aria-label="Up arrow">
    <path d="M6 11V1.5M2 5.5l4-4 4 4" />
  </svg>
);

/** Station title in the corner of the picture, as Hiroshige's publisher set it. */
export function Cartouche({ k, small }: { k: number; small: boolean }) {
  const s = STATIONS[k];
  const big = small ? 22 : 31;
  return (
    <div key={k} className="unroll absolute flex items-start" lang="ja" aria-hidden="true" style={{ top: `calc(var(--mt) + ${small ? 12 : 22}px)`, right: `calc(var(--mr) + ${small ? 12 : 24}px)` }}>
      <span className="slip tate -mr-[1.5px] leading-none" style={{ fontSize: big * 0.48, padding: `${big * 0.34}px ${big * 0.2}px`, letterSpacing: '0.12em' }}>
        {s.print}
      </span>
      <span className="slip tate font-brush leading-none text-slip" style={{ background: 'var(--color-shu)', fontSize: big, padding: `${big * 0.36}px ${big * 0.24}px`, letterSpacing: '0.08em' }}>
        {s.kanji}
      </span>
    </div>
  );
}

/** Poem card handed over at each rest stop, with the station's seal pressed on it. */
export function PoemCard({ k, small }: { k: number; small: boolean }) {
  const { haiku, name } = STATIONS[k];
  return (
    <aside
      key={k}
      aria-label={`Poem and stamp from ${name}`}
      className={`tanzaku slip unroll absolute ${small ? 'w-[186px] px-4 pb-4 pt-4' : 'w-[238px] px-6 pb-5 pt-6'}`}
      style={{ left: `calc(var(--ml) + ${small ? 12 : 26}px)`, top: `calc(var(--mt) + ${small ? 12 : 26}px)` }}
    >
      <div lang="ja" className={`font-brush flex flex-row-reverse justify-center leading-none ${small ? 'h-[158px] gap-3 text-[19px]' : 'h-[222px] gap-4 text-[26px]'}`}>
        {haiku.ja.map((line, i) => (
          <span key={line} className="tate" style={{ paddingTop: `${i * 0.9}em`, letterSpacing: '0.06em' }}>
            {line}
          </span>
        ))}
      </div>
      <blockquote className={`leading-[1.42] ${small ? 'mt-3 text-[14px]' : 'mt-4 pr-6 text-[16px]'}`}>
        {haiku.en.map((line) => (
          <span key={line} className="block">
            {line}
          </span>
        ))}
        <cite className="mt-1.5 block not-italic text-soft">{haiku.poet}</cite>
      </blockquote>
      <div className={`press absolute ${small ? '-bottom-8 -right-5 w-[78px]' : '-bottom-10 -right-9 w-[112px]'}`} style={{ '--wait': '0.95s' } as React.CSSProperties}>
        <Stamp k={k} className="block w-full" />
      </div>
    </aside>
  );
}

export function PromptBar({ hud, touch, hint, onAction }: { hud: Hud; touch: boolean; hint: ReactNode; onAction: () => void }) {
  const s = STATIONS[hud.station];
  const btn = 'slip appear pointer-events-auto flex items-center px-6 py-3 text-[18px] font-bold hover:bg-white';
  return (
    <div className="absolute flex flex-col items-center gap-3" style={{ bottom: `calc(var(--mb) + ${touch ? 104 : 24}px)`, left: 'var(--ml)', right: 'var(--mr)' }}>
      {hint && <p className="slip appear max-w-[min(34rem,86vw)] px-4 py-2 text-center text-[15px] leading-snug">{hint}</p>}
      {hud.prompt === 'rest' && (
        <button type="button" className={btn} onClick={onAction}>
          Rest at {s.name}
          {!touch && <Key>Space</Key>}
        </button>
      )}
      {hud.prompt === 'go' && (
        <button type="button" className={btn} onClick={onAction}>
          Set off
          {!touch && (
            <Key>
              <Up />
            </Key>
          )}
        </button>
      )}
      {hud.prompt === 'wait' && <p className="slip appear px-5 py-2.5 text-[17px]">There’s a train coming</p>}
    </div>
  );
}

function Route({ progress, stamps }: { progress: number; stamps: number[] }) {
  return (
    <div className="relative h-10 min-w-0 flex-1" role="img" aria-label={`${Math.round(progress * 100)}% of the way from Edo to Kyoto`}>
      <div className="absolute inset-x-0 top-[25px] h-[1.5px] bg-ink" />
      {STATIONS.map((s, i) => (
        <span
          key={s.id}
          title={s.name}
          className={`absolute top-[20.5px] h-[11px] w-[11px] -translate-x-1/2 rounded-full border-[1.5px] ${stamps.includes(i) ? 'border-shu bg-shu' : 'border-ink bg-paper'}`}
          style={{ left: `${((i * LEG + s.stop) / TRIP) * 100}%` }}
        />
      ))}
      <svg viewBox="0 0 30 16" width="30" height="16" className="absolute top-[3px] -translate-x-1/2" style={{ left: `${progress * 100}%` }} aria-hidden="true">
        <path d="M2 11.5V8.4q0-1.6 2-2l3.4-.5L10.2 2q.6-.9 1.8-.9h7q1.300 0 2 .9l2.600 3.700 3 .7q1.600.4 1.600 2v3.100z" fill="var(--color-shu)" stroke="var(--color-ink)" strokeWidth="1" />
        <path d="M9 5.600l2-2.900q.3-.4.800-.4h2.700v3.300zM16 2.300h2.700q.7 0 1.100.5l2 2.800H16z" fill="#faf3e4" />
        <circle cx="8" cy="12" r="2.800" fill="#23243a" />
        <circle cx="22.500" cy="12" r="2.800" fill="#23243a" />
      </svg>
    </div>
  );
}

export interface FooterProps {
  hud: Hud;
  stamps: number[];
  cranes: number;
  radio: RadioId;
  volume: number;
  muted: boolean;
  small: boolean;
  touch: boolean;
  onRadio: (id: RadioId) => void;
  onVolume: (v: number, muted: boolean) => void;
  onView: () => void;
  onPhoto: () => void;
  onBook: () => void;
}

/** Instruments, set in the lower margin of the sheet. */
export function Footer(p: FooterProps) {
  const [open, setOpen] = useState<null | 'radio' | 'help'>(null);
  const box = useRef<HTMLDivElement>(null);
  const s = STATIONS[p.hud.station];

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(null);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(null);
    window.addEventListener('pointerdown', away);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('pointerdown', away);
      window.removeEventListener('keydown', esc);
    };
  }, [open]);

  const icon = 'flex h-11 items-center justify-center rounded-[3px] px-2.5 hover:bg-ink/8 aria-expanded:bg-ink/10';
  const programme = RADIO.find((r) => r.id === p.radio)!;

  const place = (
    <div className="flex min-w-0 items-center gap-3" aria-live="polite">
      <span lang="ja" className="shrink-0 text-[25px] font-bold leading-none">
        {s.kanji}
      </span>
      <span className="min-w-0 leading-tight">
        <span className="block text-[17px] font-bold">{s.name}</span>
        <span className="block truncate text-[14px] text-soft">{s.printEn}</span>
      </span>
    </div>
  );
  const dial = (
    <div className="flex shrink-0 items-baseline justify-end gap-1.5">
      <span className="w-[2ch] text-right text-[27px] font-bold leading-none">{p.hud.speed}</span>
      <span className="text-[14px] text-soft">km/h</span>
    </div>
  );
  const cranes = (
    <div className="flex shrink-0 items-center gap-1.5" title={`${p.cranes} paper cranes`}>
      <span key={p.cranes} className={p.cranes ? 'flap' : ''}>
        <CraneIcon />
      </span>
      <span className="min-w-[2ch] text-[18px]">{p.cranes}</span>
      <span className="sr-only">paper cranes</span>
    </div>
  );

  return (
    <footer
      ref={box}
      className={`pointer-events-auto absolute bottom-0 flex ${p.small ? 'flex-col justify-center gap-1 px-2' : 'items-center gap-7 px-2'}`}
      style={{ left: 'var(--ml)', right: 'var(--mr)', height: 'var(--mb)' }}
    >
      {p.small ? (
        <div className="flex items-center justify-between gap-4 px-1">
          {place}
          <div className="flex items-center gap-5">
            {cranes}
            {dial}
          </div>
        </div>
      ) : (
        <>
          <div className="w-[212px] shrink-0">{place}</div>
          <Route progress={p.hud.progress} stamps={p.stamps} />
          {cranes}
          {dial}
        </>
      )}

      <nav className={`relative flex shrink-0 items-center ${p.small ? 'justify-between' : 'gap-0.5'}`} aria-label="Controls">
        <button type="button" className={`${icon} gap-2`} aria-expanded={open === 'radio'} onClick={() => setOpen(open === 'radio' ? null : 'radio')} title="Radio (R)">
          {p.muted ? <MutedIcon /> : <RadioIcon />}
          <span className="text-[15px]">{p.muted ? 'Muted' : programme.short}</span>
        </button>
        <button type="button" className={icon} onClick={p.onView} aria-label="Change view" title="Change view (C)">
          <ViewIcon />
        </button>
        <button type="button" className={icon} onClick={p.onPhoto} aria-label="Take a picture" title="Take a picture (P)">
          <CameraIcon />
        </button>
        <button type="button" className={icon} onClick={p.onBook} aria-label="Stamp book" title="Stamp book (B)">
          <BookIcon />
        </button>
        {!p.touch && (
          <button type="button" className={icon} aria-expanded={open === 'help'} onClick={() => setOpen(open === 'help' ? null : 'help')} aria-label="Controls" title="Controls">
            <HelpIcon />
          </button>
        )}

        {open === 'radio' && (
          <div className="slip appear absolute bottom-[calc(100%+12px)] left-0 w-[270px] p-4 sm:left-auto sm:right-0">
            <fieldset>
              <legend className="mb-1 font-bold">Radio</legend>
              {RADIO.map((r) => (
                <label key={r.id} className="flex cursor-pointer items-center gap-3 py-2 text-[16px] has-focus-visible:outline-2 has-focus-visible:outline-ink">
                  <input type="radio" name="radio" className="peer sr-only" checked={r.id === p.radio} onChange={() => p.onRadio(r.id)} />
                  <span className="h-3 w-3 shrink-0 rounded-full border-[1.5px] border-ink peer-checked:border-shu peer-checked:bg-shu" />
                  {r.name}
                </label>
              ))}
            </fieldset>
            <label className="mt-2 flex items-center gap-3 border-t border-rule pt-3 text-[16px]">
              Volume
              <input type="range" min={0} max={1} step={0.01} value={p.muted ? 0 : p.volume} onChange={(e) => p.onVolume(+e.target.value, false)} className="min-w-0 flex-1" />
            </label>
          </div>
        )}
        {open === 'help' && (
          <div className="slip appear absolute bottom-[calc(100%+12px)] right-0 w-[318px] p-5">
            <h2 className="mb-2 font-bold">Controls</h2>
            <dl className="grid grid-cols-[7.2rem_1fr] gap-y-1.5 text-[15px] leading-snug">
              {[
                ['Up, W', 'Speed up'],
                ['Down, S', 'Slow down'],
                ['Left, Right', 'Drift across the road'],
                ['Space', 'Rest, or set off'],
                ['Drag', 'Look around'],
                ['C', 'Change view'],
                ['R, M', 'Radio, mute'],
                ['H', 'Horn'],
                ['P', 'Take a picture'],
                ['B', 'Stamp book'],
              ].map(([a, b]) => (
                <div key={a} className="contents">
                  <dt className="font-bold">{a}</dt>
                  <dd>{b}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
      </nav>
    </footer>
  );
}

/** Held buttons for thumbs. */
export function TouchPad({ game }: { game: React.RefObject<Game | null> }) {
  const hold = (key: 'left' | 'right' | 'up' | 'down', turn: number, label: string) => {
    const set = (v: boolean) => () => {
      if (game.current) game.current.input[key] = v;
    };
    return (
      <button
        type="button"
        aria-label={label}
        className="flex h-[62px] w-[62px] touch-none select-none items-center justify-center rounded-full border-[1.5px] border-ink bg-slip/85 active:bg-shu active:text-slip"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          set(true)();
        }}
        onPointerUp={set(false)}
        onPointerCancel={set(false)}
        onLostPointerCapture={set(false)}
        onContextMenu={(e) => e.preventDefault()}
      >
        <Arrow turn={turn} />
      </button>
    );
  };
  return (
    <div className="absolute flex justify-between px-4" style={{ left: 'var(--ml)', right: 'var(--mr)', bottom: 'calc(var(--mb) + 18px)' }}>
      <div className="pointer-events-auto flex gap-3">
        {hold('left', -90, 'Drift left')}
        {hold('right', 90, 'Drift right')}
      </div>
      <div className="pointer-events-auto flex gap-3">
        {hold('down', 180, 'Slow down')}
        {hold('up', 0, 'Speed up')}
      </div>
    </div>
  );
}
