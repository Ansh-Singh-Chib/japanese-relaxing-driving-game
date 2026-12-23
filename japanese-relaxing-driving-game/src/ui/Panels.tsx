import { useEffect, useRef, useState, type ReactNode } from 'react';
import { STATIONS } from '../game/stations';
import { CloseIcon, CraneIcon } from './icons';
import { Stamp } from './Stamp';

/** Modal sheet that keeps focus inside and hands it back afterwards. */
function Sheet({ label, onClose, children, className = '' }: { label: string; onClose: () => void; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    return () => before?.focus?.();
  }, []);
  return (
    <div className="pointer-events-auto fixed inset-0 z-20 flex items-center justify-center bg-ink/45 p-3 sm:p-6" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className={`slip appear relative max-h-full overflow-y-auto outline-none ${className}`}
        onKeyDown={(e) => {
          if (e.key !== 'Tab') return;
          const f = [...e.currentTarget.querySelectorAll<HTMLElement>('button, a[href], input')].filter((x) => x.offsetParent);
          if (!f.length) return;
          const first = f[0];
          const last = f[f.length - 1];
          if (e.shiftKey && (document.activeElement === first || document.activeElement === e.currentTarget)) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }}
      >
        <button type="button" onClick={onClose} aria-label="Close" className="absolute right-3 top-3 z-10 flex h-11 w-11 items-center justify-center hover:bg-ink/8">
          <CloseIcon />
        </button>
        {children}
      </div>
    </div>
  );
}

interface BookProps {
  stamps: number[];
  cranes: number;
  here: number;
  onClose: () => void;
  onTravel: (k: number) => void;
}

/** Folding stamp book: one page per station. */
export function StampBook({ stamps, cranes, here, onClose, onTravel }: BookProps) {
  const [open, setOpen] = useState(here);
  const s = STATIONS[open];
  const got = stamps.length;
  return (
    <Sheet label="Stamp book" onClose={onClose} className="w-full max-w-[1000px]">
      <header className="px-5 pb-4 pr-16 pt-5 sm:px-8 sm:pt-7">
        <h2 className="text-[28px] font-bold leading-none">Stamp book</h2>
        <p className="mt-2 text-[16px] text-soft">
          {got === STATIONS.length ? 'Every station from Edo to Kyoto.' : got === 0 ? 'Pull in at a rest stop to collect its stamp.' : `${got} of ${STATIONS.length} stations.`}
        </p>
      </header>

      <div className="grid grid-cols-2 border-y-[1.5px] border-ink sm:grid-cols-5" role="group" aria-label="Stations">
        {STATIONS.map((x, i) => {
          const has = stamps.includes(i);
          return (
            <button
              key={x.id}
              type="button"
              aria-pressed={i === open}
              onClick={() => setOpen(i)}
              className="relative border-rule px-3 pb-3 pt-4 text-center -outline-offset-4 aria-pressed:bg-white [&:not(:last-child)]:border-r max-sm:[&:nth-child(n+3)]:border-t sm:[&:nth-child(n+6)]:border-t"
              style={{ backgroundImage: i % 2 ? 'linear-gradient(90deg, rgb(35 36 58 / 0.07), transparent 22%)' : 'linear-gradient(270deg, rgb(35 36 58 / 0.07), transparent 22%)' }}
            >
              <Stamp k={i} ghost={!has} className="mx-auto block w-[74%] max-w-[118px]" />
              <span className="mt-1 block text-[16px] font-bold leading-tight">{x.name}</span>
              {i === here && <span className="block text-[14px] leading-tight text-shu">You are here</span>}
            </button>
          );
        })}
      </div>

      <div className="flex flex-col gap-5 px-5 py-5 sm:flex-row sm:items-center sm:gap-8 sm:px-8 sm:py-6">
        <div className="min-w-0 flex-1">
          <h3 className="text-[19px] font-bold leading-tight">
            {s.name} <span lang="ja">{s.kanji}</span>
          </h3>
          <p className="text-[15px] text-soft">{s.post}</p>
          <p lang="ja" className="font-brush mt-3 text-[20px] leading-snug">
            {s.haiku.ja.join('　')}
          </p>
          <p className="mt-1 text-[16px] leading-snug">
            {s.haiku.en.join(' ')} <span className="whitespace-nowrap text-soft">{s.haiku.poet}</span>
          </p>
        </div>
        <button type="button" onClick={() => onTravel(open)} className="shrink-0 bg-shu px-7 py-3.5 text-[18px] font-bold text-slip hover:bg-shu-deep">
          Drive to {s.name}
        </button>
      </div>

      <div className="flex items-center gap-3 border-t border-rule px-5 py-4 text-[15px] sm:px-8">
        <CraneIcon size={26} />
        <p className="min-w-0 flex-1 leading-snug">
          {cranes >= 1000 ? (
            <>{cranes.toLocaleString('en')} paper cranes. Your wish is owed to you.</>
          ) : (
            <>
              {cranes} of 1,000 paper cranes. Fold a thousand, they say, and you are granted a wish.
            </>
          )}
        </p>
      </div>
    </Sheet>
  );
}

/** The finished print, ready to keep. */
export function PrintSheet({ url, name, onClose }: { url: string; name: string; onClose: () => void }) {
  return (
    <Sheet label="Your print" onClose={onClose} className="max-w-[min(1080px,96vw)]">
      <div className="p-4 pt-16 sm:p-8 sm:pt-16">
        <img src={url} alt={`Print of your drive through ${name}`} className="mx-auto block max-h-[66vh] w-auto max-w-full shadow-[0_2px_18px_rgb(35_36_58/0.28)]" />
        <div className="mt-6 flex flex-wrap items-center justify-center gap-4">
          <a href={url} download={`michikusa-${name.toLowerCase().normalize('NFD').replace(/[^a-z]/g, '')}.png`} className="bg-shu px-8 py-3.5 text-[18px] font-bold text-slip hover:bg-shu-deep">
            Save print
          </a>
          <button type="button" onClick={onClose} className="px-3 py-3 text-[17px] underline decoration-rule decoration-[1.5px] underline-offset-4 hover:decoration-ink">
            Take another
          </button>
        </div>
      </div>
    </Sheet>
  );
}
