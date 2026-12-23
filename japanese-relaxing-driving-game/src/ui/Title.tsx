import { STATIONS } from '../game/stations';
import { PAINTS, type PaintId } from '../game/vehicles';

interface Props {
  ready: boolean;
  paint: PaintId;
  last: number;
  small: boolean;
  short: boolean;
  onPaint: (id: PaintId) => void;
  onStart: (k: number) => void;
}

/** The title slip pasted over the sky, as on the prints. */
export function TitleSlip({ small, short }: { small: boolean; short: boolean }) {
  const size = short ? 58 : small ? 68 : 104;
  return (
    <div className="absolute flex items-start" style={{ top: 'calc(var(--mt) + 3.2vh)', right: 'calc(var(--mr) + max(16px, 2.6vw))' }} lang="ja" aria-hidden="true">
      <div className="slip appear -mr-px bg-shu font-bold text-slip" style={{ background: 'var(--color-shu)', padding: short ? '9px 5px' : '14px 8px', animationDelay: '0.25s' }}>
        <span className="tate block leading-none" style={{ fontSize: short ? 12 : small ? 14 : 18, letterSpacing: '0.16em' }}>
          東海道
        </span>
      </div>
      <div
        className="slip appear"
        style={{ padding: `${size * 0.16}px ${size * 0.13}px ${size * 0.1}px`, background: 'linear-gradient(#e6b562 -8%, #faf3e4 46%)' }}
      >
        <span className="tate font-brush block leading-none" style={{ fontSize: size }}>
          道草
        </span>
      </div>
    </div>
  );
}

export function TitlePanel({ ready, paint, last, small, short, onPaint, onStart }: Props) {
  const chosen = PAINTS.find((p) => p.id === paint) ?? PAINTS[0];
  const resume = last > 0;
  return (
    <section
      className={`pointer-events-auto absolute bottom-0 flex ${small ? 'flex-col justify-center gap-5 px-4 pb-3 text-center' : 'items-center justify-between gap-8 px-3'}`}
      style={{ left: 'var(--ml)', right: 'var(--mr)', height: 'var(--mb)' }}
    >
      <div className={small ? '' : 'min-w-0 max-w-[25rem]'}>
        <h1 className={`font-bold leading-none ${short ? 'text-[30px]' : 'text-[42px]'}`}>Michikusa</h1>
        <p className={`mt-2.5 leading-snug text-soft ${small ? 'mx-auto max-w-[19rem] text-[15px]' : 'text-[16px]'}`}>
          Roadside grass. Also: to dawdle on your way somewhere.
          {!small && !short && <> A slow drive down the old Tōkaidō road, from Edo to Kyoto.</>}
        </p>
      </div>

      <fieldset className={small ? 'mx-auto' : 'shrink-0'}>
        <legend className={`mb-2.5 text-[15px] ${small ? 'mx-auto' : ''}`}>
          Paint: {chosen.name} <span lang="ja">{chosen.ja}</span>
        </legend>
        <div className="flex gap-3">
          {PAINTS.map((p) => (
            <label key={p.id} className="relative block h-9 w-9 cursor-pointer" title={p.name}>
              <input type="radio" name="paint" value={p.id} checked={p.id === paint} onChange={() => onPaint(p.id)} className="peer absolute inset-0 cursor-pointer opacity-0" aria-label={p.name} />
              <span
                className="block h-full w-full rounded-full border-[1.5px] border-ink transition-transform peer-checked:scale-[0.78] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-ink"
                style={{ background: p.hex }}
              />
              <span className="pointer-events-none absolute inset-[-3px] rounded-full border-[1.5px] border-ink opacity-0 peer-checked:opacity-100" />
            </label>
          ))}
        </div>
      </fieldset>

      <div className={`shrink-0 ${small ? 'flex flex-col items-center gap-2' : 'flex flex-col items-end gap-2'}`}>
        <button
          type="button"
          disabled={!ready}
          onClick={() => onStart(resume ? last : 0)}
          className={`bg-shu font-bold text-slip transition-colors hover:bg-shu-deep disabled:opacity-60 ${short ? 'px-6 py-2.5 text-[17px]' : 'px-9 py-4 text-[20px]'}`}
        >
          {resume ? `Carry on from ${STATIONS[last].name}` : 'Start driving'}
        </button>
        {resume && (
          <button type="button" disabled={!ready} onClick={() => onStart(0)} className="px-2 py-1 text-[15px] underline decoration-rule decoration-[1.5px] underline-offset-4 hover:decoration-ink">
            Start again from Edo
          </button>
        )}
      </div>
    </section>
  );
}
