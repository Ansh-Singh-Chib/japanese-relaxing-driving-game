import { useId, type ReactNode } from 'react';
import { STATIONS } from '../game/stations';

/** Filter that wears the seal like real stamp ink. Mounted once. */
export const InkDefs = () => (
  <svg width="0" height="0" className="absolute" aria-hidden="true">
    <defs>
      <filter id="stamp-ink" x="-6%" y="-6%" width="112%" height="112%">
        <feTurbulence type="fractalNoise" baseFrequency="0.04 0.055" numOctaves="2" seed="3" result="warp" />
        <feDisplacementMap in="SourceGraphic" in2="warp" scale="2.4" result="rough" />
        <feTurbulence type="fractalNoise" baseFrequency="0.62" numOctaves="3" seed="8" result="grain" />
        <feColorMatrix in="grain" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -8 5.3" result="holes" />
        <feComposite in="rough" in2="holes" operator="in" />
      </filter>
    </defs>
  </svg>
);

const waves = (y: number, x0 = 18, n = 8, w = 8) => `M${x0} ${y}${` q${w / 4} -${w / 3} ${w / 2} 0 t${w / 2} 0`.repeat(n)}`;

const plum = (() => {
  const pts = Array.from({ length: 5 }, (_, i) => {
    const a = ((i * 72 - 90 + 36) * Math.PI) / 180;
    return [50 + Math.cos(a) * 42.6, 50 + Math.sin(a) * 42.6];
  });
  const f = (p: number[]) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
  return `M${f(pts[4])}${pts.map((p) => ` A26 26 0 0 1 ${f(p)}`).join('')}Z`;
})();

const ring = (
  <>
    <circle cx="50" cy="50" r="46.5" strokeWidth="3" />
    <circle cx="50" cy="50" r="42" strokeWidth="1" />
  </>
);

const art: ((cut: string) => ReactNode)[] = [
  // Nihonbashi: sunrise over the arched bridge
  () => (
    <>
      {ring}
      <circle cx="50" cy="27" r="10" fill="currentColor" stroke="none" />
      <path d="M13 60Q50 34 87 60" strokeWidth="2.6" />
      <path d="M12 68Q50 43 88 68" strokeWidth="4.6" />
      <path d="M21 55.5v8M31 50.5v8M41 47.6v8M50 47v8M59 47.6v8M69 50.5v8M79 55.5v8M32 62v13M50 57v18M68 62v13" strokeWidth="2.2" />
      <path d={waves(76)} strokeWidth="1.6" />
    </>
  ),
  // Hakone: the gate standing in the lake
  () => (
    <>
      <rect x="4" y="4" width="92" height="92" rx="12" strokeWidth="3" />
      <rect x="8.6" y="8.6" width="82.8" height="82.8" rx="8.5" strokeWidth="1" />
      <path d="M12 47L30 27l9 9 14-17 35 28" strokeWidth="2" />
      <path d="M46 26.6l7-7.6 9 7.4-4.4-.6-3.2 3-3.4-3.4z" fill="currentColor" stroke="none" />
      <path d="M27 40.5Q50 46.5 73 40.5" strokeWidth="4.6" />
      <path d="M32 50.5h36" strokeWidth="2.6" />
      <path d="M38.5 44.5L37 72M61.5 44.5L63 72" strokeWidth="3.6" />
      <path d="M50 44v6.5" strokeWidth="3" />
      <path d={waves(70, 14, 2)} strokeWidth="1.6" />
      <path d={waves(70, 68, 2)} strokeWidth="1.6" />
      <path d={waves(76, 16, 8, 8.5)} strokeWidth="1.6" />
    </>
  ),
  // Mishima: cedars dissolving in mist
  (cut) => (
    <>
      {ring}
      <mask id={cut}>
        <rect width="100" height="100" fill="#fff" />
        <path d="M4 41h52M34 49h62M6 59h44M52 66h44" stroke="#000" strokeWidth="4.4" strokeLinecap="round" />
      </mask>
      <g mask={`url(#${cut})`} fill="currentColor" stroke="none">
        <path d="M50 12l9 17h-4l8 14h-5l9 16h-6l9 14H30l9-14h-6l9-16h-5l8-14h-4z" />
        <path d="M24 28l7 14h-3l6 12h-4l6 19H12l6-19h-4l6-12h-3zM76 28l7 14h-3l6 12h-4l6 19H64l6-19h-4l6-12h-3z" />
      </g>
    </>
  ),
  // Hara: Fuji over the paddies
  (cut) => (
    <>
      {ring}
      <mask id={cut}>
        <rect width="100" height="100" fill="#fff" />
        <path d="M36 45L44 21h12l8 24-4.6-6-3.6 9-5-10-4.6 10.6-4.4-9.6z" fill="#000" />
      </mask>
      <path mask={`url(#${cut})`} d="M9.5 63Q34 54 44.4 22.5h11.2Q66 54 90.5 63z" fill="currentColor" stroke="none" />
      <path d="M36 45L44.4 22.5h11.2L64 45" strokeWidth="1.8" />
      <path d="M10 67h80M13.5 74h73M50 67L34 80M50 67l16 13M30 67L20 74M70 67l10 7" strokeWidth="1.8" />
    </>
  ),
  // Kambara: a thatched house under snow
  () => (
    <>
      <path d="M31 4h38l27 27v38L69 96H31L4 69V31z" strokeWidth="3" />
      <path d="M33 9h34l24 24v34L67 91H33L9 67V33z" strokeWidth="1" />
      <path d="M18 55Q36 47 42 28h16q6 19 24 27-32 7-64 0z" fill="currentColor" stroke="none" />
      <path d="M27 59v15h46V59" strokeWidth="2.6" />
      <path d="M34 63h13v8H34zM40.5 63v8M34 67h13M57 74V63h9v11" strokeWidth="1.7" />
      <path d="M14 78q18-5 36-2t36 0" strokeWidth="2.2" />
      <g fill="currentColor" stroke="none">
        {[[24, 27], [33, 17], [50, 17], [67, 16], [77, 28], [19, 41], [82, 43], [30, 37], [71, 39], [59, 21], [41, 20]].map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r={i % 3 === 0 ? 2.1 : 1.4} />
        ))}
      </g>
    </>
  ),
  // Yui: a sail on patterned waves
  () => (
    <>
      {ring}
      <path d="M41 18h20q-4 13 0 27H41q4-14 0-27z" strokeWidth="2.4" />
      <path d="M47 18.5q3 13 0 26M54 18.5q-2.4 13 0 26" strokeWidth="1.2" />
      <path d="M31 48h39q-3 8-10 8H40q-7 0-9-8z" fill="currentColor" stroke="none" />
      {[0, 1].map((row) =>
        Array.from({ length: 5 - row }, (_, i) => {
          const x = 18 + row * 8 + i * 16;
          const y = 68 + row * 8;
          return <path key={`${row}${i}`} d={`M${x - 8} ${y}a8 8 0 0 1 16 0M${x - 5} ${y}a5 5 0 0 1 10 0M${x - 2} ${y}a2 2 0 0 1 4 0`} strokeWidth="1.6" />;
        }),
      )}
    </>
  ),
  // Mariko: a warm bowl inside a plum blossom
  () => (
    <>
      <path d={plum} strokeWidth="3" />
      <path d="M27 48h46q-1 20-16 24H43Q28 68 27 48z" fill="currentColor" stroke="none" />
      <path d="M41 74.5h18" strokeWidth="3" />
      <path d="M40 41q-5-5 0-9t0-9M50 41q-5-5 0-9t0-9M60 41q-5-5 0-9t0-9" strokeWidth="2.2" />
    </>
  ),
  // Miya: a firework above a festival lantern
  () => (
    <>
      {ring}
      {Array.from({ length: 16 }, (_, i) => {
        const a = (i / 16) * Math.PI * 2;
        const r0 = 6;
        const r1 = i % 2 ? 16 : 21;
        const c = Math.cos(a);
        const s = Math.sin(a);
        return (
          <g key={i}>
            <path d={`M${50 + c * r0} ${33 + s * r0}L${50 + c * (r1 - 3)} ${33 + s * (r1 - 3)}`} strokeWidth="1.7" />
            <circle cx={50 + c * r1} cy={33 + s * r1} r="1.5" fill="currentColor" stroke="none" />
          </g>
        );
      })}
      <circle cx="50" cy="33" r="2.4" fill="currentColor" stroke="none" />
      <path d="M42 60h16M42 82h16" strokeWidth="3" />
      <path d="M43 61q-9 10 0 20h14q9-10 0-20z" strokeWidth="2.2" />
      <path d="M39.6 67h20.8M39.2 71h21.6M39.6 75h20.8" strokeWidth="1.3" />
    </>
  ),
  // Shōno: an oiled-paper umbrella in slanting rain
  () => (
    <>
      {ring}
      <path d="M24 17l-7 17M37 12l-6 14M52 12l-4 10M67 14l-4 10M80 22l-5 12M88 38l-4 10M14 46l-4 10M20 58l-6 15M84 58l-6 15M31 66l-5 13M73 66l-5 13" strokeWidth="1.6" />
      <path d="M20 53Q26 27 50 27t30 26q-5-4-10 0-5-4-10 0-5-4-10 0-5-4-10 0-5-4-10 0-5-4-10 0z" fill="currentColor" stroke="none" />
      <path d="M50 22v5M50 53v24q0 6-6 5" strokeWidth="2.6" />
    </>
  ),
  // Kyoto: the pagoda and the moon
  () => (
    <>
      {ring}
      <circle cx="71" cy="29" r="9" strokeWidth="2" />
      <path d="M44 12v12M41 15.5h6M41.6 19h4.8" strokeWidth="1.7" />
      <g fill="currentColor" stroke="none">
        {[0, 1, 2, 3, 4].map((i) => {
          const y = 25 + i * 10.6;
          const w = 12 + i * 2.7;
          return (
            <g key={i}>
              <path d={`M${44 - w} ${y + 5.4}q${w * 0.6} -1 ${w * 0.8} -5.4h${w * 0.4}q${w * 0.2} 4.4 ${w * 0.8} 5.4z`} />
              <rect x={44 - w * 0.42} y={y + 6.6} width={w * 0.84} height="3" />
            </g>
          );
        })}
      </g>
      <path d="M14 80h72" strokeWidth="2.2" />
      <path d="M68 78V64M74 78v-9" strokeWidth="1.8" />
      <circle cx="69" cy="60" r="7" fill="currentColor" stroke="none" />
      <circle cx="77" cy="67" r="4.6" fill="currentColor" stroke="none" />
    </>
  ),
];

interface Props {
  k: number;
  className?: string;
  /** Pressed in ink, or only a faint outline waiting to be filled. */
  ghost?: boolean;
}

/** One station's commemorative seal. */
export function Stamp({ k, className = '', ghost = false }: Props) {
  const id = useId().replace(/:/g, '');
  const s = STATIONS[k];
  return (
    <svg
      viewBox="0 0 100 118"
      className={className}
      role="img"
      aria-label={ghost ? `${s.name}, not stamped yet` : `${s.name} stamp`}
      style={{ color: 'var(--shu)', filter: ghost ? undefined : 'url(#stamp-ink)', opacity: ghost ? 0.17 : 0.92 }}
    >
      <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
        {art[k](`m${id}`)}
      </g>
      <text x="50" y="113.5" textAnchor="middle" fill="currentColor" style={{ font: '400 14px var(--brush)', letterSpacing: '0.16em' }}>
        {s.kanji}
      </text>
    </svg>
  );
}
