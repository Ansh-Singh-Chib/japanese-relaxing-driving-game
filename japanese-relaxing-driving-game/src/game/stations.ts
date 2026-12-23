/**
 * Ten stations of the old Tōkaidō road. Each takes its weather, hour and
 * subtitle from Hiroshige's Hōeidō prints (c. 1833), and is paired with a haiku.
 */

export interface Look {
  skyTop: string;
  skyMid: string;
  skyLow: string;
  horizon: string;
  band: string;
  cloudLit: string;
  cloudShade: string;
  sun: string;
  light: string;
  shade: string;
  fog: string;
  ridgeFar: string;
  ridgeMid: string;
  ridgeNear: string;
  fujiTop: string;
  fujiFoot: string;
  fujiSnow: string;
  waterDeep: string;
  waterTint: string;
  bandAmt: number;
  cloudAmt: number;
  sunAz: number;
  sunEl: number;
  sunR: number;
  sunAmt: number;
  halo: number;
  stars: number;
  lightAz: number;
  lightEl: number;
  shadow: number;
  fogD: number;
  hillsL: number;
  hillsR: number;
  fujiAmt: number;
  fujiAz: number;
  fujiSize: number;
  fujiLine: number;
  reflect: number;
  night: number;
  wet: number;
  rain: number;
  snowfall: number;
  petals: number;
  leaves: number;
  fireworks: number;
  wind: number;
}

export interface Ambience {
  birds: number;
  frogs: number;
  crickets: number;
  waves: number;
  rain: number;
  wind: number;
  stream: number;
}

export interface Station {
  id: string;
  kanji: string;
  name: string;
  /** Post-town number counted from Edo. */
  post: string;
  print: string;
  printEn: string;
  haiku: { ja: string[]; en: string[]; poet: string };
  /** Metres into the leg where the lay-by sits. */
  stop: number;
  curve: number;
  look: Look;
  amb: Ambience;
}

const base: Look = {
  skyTop: '#4a7fa6',
  skyMid: '#a9c9c8',
  skyLow: '#f5dfc2',
  horizon: '#f5b597',
  band: '#1d3f6e',
  cloudLit: '#fbeadb',
  cloudShade: '#e3a99c',
  sun: '#e2553d',
  light: '#fff3e2',
  shade: '#b0abce',
  fog: '#f3cdb4',
  ridgeFar: '#9db0c0',
  ridgeMid: '#7c98a4',
  ridgeNear: '#6b8a86',
  fujiTop: '#7f9ab2',
  fujiFoot: '#b9c3c2',
  fujiSnow: '#fdf3e6',
  waterDeep: '#3f7390',
  waterTint: '#f2ddcf',
  bandAmt: 0.85,
  cloudAmt: 0.5,
  sunAz: -24,
  sunEl: 5.5,
  sunR: 2.6,
  sunAmt: 0,
  halo: 0.35,
  stars: 0,
  lightAz: -108,
  lightEl: 40,
  shadow: 0.9,
  fogD: 0.0021,
  hillsL: 0.35,
  hillsR: 0.55,
  fujiAmt: 0,
  fujiAz: 3,
  fujiSize: 0.85,
  fujiLine: 0.55,
  reflect: 0,
  night: 0,
  wet: 0,
  rain: 0,
  snowfall: 0,
  petals: 0,
  leaves: 0,
  fireworks: 0,
  wind: 0.5,
};
const look = (o: Partial<Look>): Look => ({ ...base, ...o });

const quiet: Ambience = { birds: 0, frogs: 0, crickets: 0, waves: 0, rain: 0, wind: 0.2, stream: 0 };
const amb = (o: Partial<Ambience>): Ambience => ({ ...quiet, ...o });

export const STATIONS: Station[] = [
  {
    id: 'nihonbashi',
    kanji: '日本橋',
    name: 'Nihonbashi',
    post: 'Edo, the start of the road',
    print: '朝之景',
    printEn: 'Morning view',
    haiku: {
      ja: ['さまざまの', '事おもひ出す', '桜かな'],
      en: ['How many, many things', 'they bring to mind,', 'these cherry blossoms'],
      poet: 'Bashō',
    },
    stop: 150,
    curve: 0.8,
    look: look({ sunAmt: 1, fujiAmt: 1, reflect: 1, petals: 1, wind: 0.6 }),
    amb: amb({ birds: 0.8, stream: 0.5 }),
  },
  {
    id: 'hakone',
    kanji: '箱根',
    name: 'Hakone',
    post: '10th post town',
    print: '湖水図',
    printEn: 'The lake',
    haiku: {
      ja: ['この道や', '行く人なしに', '秋の暮'],
      en: ['Along this road', 'goes no one,', 'this autumn evening'],
      poet: 'Bashō',
    },
    stop: 930,
    curve: 1.25,
    look: look({
      skyTop: '#2f6a86',
      skyMid: '#8fb7a9',
      skyLow: '#f2dfa8',
      horizon: '#f0b96c',
      band: '#173f57',
      cloudLit: '#fbf0cf',
      cloudShade: '#dba878',
      cloudAmt: 0.4,
      sun: '#fdeec0',
      sunAz: -40,
      sunEl: 13,
      sunR: 2.2,
      sunAmt: 0.9,
      halo: 0.5,
      light: '#fff1d2',
      shade: '#9d8fae',
      lightAz: -106,
      lightEl: 40,
      fog: '#ecd3a4',
      fogD: 0.0022,
      ridgeFar: '#8a9bb0',
      ridgeMid: '#947a80',
      ridgeNear: '#96604a',
      hillsL: 0.85,
      hillsR: 1.2,
      fujiTop: '#55789a',
      fujiFoot: '#9fb0b0',
      fujiSnow: '#fdf7ea',
      fujiAmt: 1,
      fujiAz: -9,
      fujiSize: 1.0,
      fujiLine: 0.5,
      waterDeep: '#1f5a70',
      waterTint: '#f3dcae',
      reflect: 1,
      leaves: 1,
      wind: 0.5,
    }),
    amb: amb({ crickets: 0.35, wind: 0.45, birds: 0.15, waves: 0.12 }),
  },
  {
    id: 'mishima',
    kanji: '三島',
    name: 'Mishima',
    post: '11th post town',
    print: '朝霧',
    printEn: 'Morning mist',
    haiku: {
      ja: ['霧しぐれ', '富士を見ぬ日ぞ', '面白き'],
      en: ['Mist and passing rain:', 'a day you can’t see Fuji', 'has its charm, too'],
      poet: 'Bashō',
    },
    stop: 930,
    curve: 1.05,
    look: look({
      skyTop: '#93aeac',
      skyMid: '#bccbc2',
      skyLow: '#dde0d2',
      horizon: '#e5e2d2',
      band: '#3f626c',
      bandAmt: 0.6,
      cloudAmt: 0,
      cloudLit: '#e8eadc',
      cloudShade: '#c4d0c6',
      sun: '#f9f5e2',
      sunAz: 14,
      sunEl: 17,
      sunR: 2.4,
      sunAmt: 0.6,
      halo: 0.6,
      light: '#f7f6e8',
      shade: '#a0b3ae',
      lightAz: 118,
      lightEl: 52,
      shadow: 0.35,
      fog: '#d9dfd1',
      fogD: 0.0118,
      ridgeFar: '#c3cec5',
      ridgeMid: '#b0c0b8',
      ridgeNear: '#9db1a9',
      hillsL: 1,
      hillsR: 1,
      waterDeep: '#6f8f8f',
      waterTint: '#dfe4d6',
      night: 0.4,
      wind: 0.3,
    }),
    amb: amb({ birds: 0.5, wind: 0.3, stream: 0.35 }),
  },
  {
    id: 'hara',
    kanji: '原',
    name: 'Hara',
    post: '13th post town',
    print: '朝之富士',
    printEn: 'Fuji in the morning',
    haiku: {
      ja: ['かたつぶり', 'そろそろ登れ', '富士の山'],
      en: ['O snail,', 'climb Mount Fuji,', 'but slowly, slowly'],
      poet: 'Issa',
    },
    stop: 1010,
    curve: 0.7,
    look: look({
      skyTop: '#2f74ab',
      skyMid: '#7fb9d2',
      skyLow: '#dcead8',
      horizon: '#f5e6bd',
      band: '#14406f',
      cloudLit: '#fbf8ee',
      cloudShade: '#cfe0e0',
      cloudAmt: 0.75,
      light: '#fffbea',
      shade: '#9db2c8',
      lightAz: -112,
      lightEl: 46,
      fog: '#e6ead0',
      fogD: 0.0019,
      ridgeFar: '#9fbccb',
      ridgeMid: '#7da7a6',
      ridgeNear: '#659a7b',
      hillsL: 0.35,
      hillsR: 0.5,
      fujiTop: '#b4513a',
      fujiFoot: '#7ea386',
      fujiSnow: '#fbf3e4',
      fujiAmt: 1,
      fujiAz: 8,
      fujiSize: 1.95,
      fujiLine: 0.8,
      waterDeep: '#4d8fa8',
      waterTint: '#eef2e2',
      reflect: 1,
      wind: 0.7,
    }),
    amb: amb({ frogs: 0.8, birds: 0.4, wind: 0.25 }),
  },
  {
    id: 'kambara',
    kanji: '蒲原',
    name: 'Kambara',
    post: '15th post town',
    print: '夜之雪',
    printEn: 'Night snow',
    haiku: {
      ja: ['いざ行かむ', '雪見にころぶ', '所まで'],
      en: ['Come, let’s go', 'snow-viewing, until', 'we tumble over'],
      poet: 'Bashō',
    },
    stop: 930,
    curve: 0.9,
    look: look({
      skyTop: '#1d2740',
      skyMid: '#3a4764',
      skyLow: '#626f88',
      horizon: '#848fa3',
      band: '#0c1326',
      bandAmt: 0.95,
      cloudLit: '#5a6680',
      cloudShade: '#3f4a64',
      cloudAmt: 0.3,
      sun: '#dfe6f2',
      sunAz: 20,
      sunEl: 24,
      light: '#cbd6ec',
      shade: '#6d7aa4',
      lightAz: 124,
      lightEl: 54,
      shadow: 0.35,
      fog: '#6b7690',
      fogD: 0.0056,
      ridgeFar: '#8e99b0',
      ridgeMid: '#727e98',
      ridgeNear: '#545f7c',
      hillsL: 0.8,
      hillsR: 1.2,
      waterDeep: '#2c3850',
      waterTint: '#9aa6bf',
      night: 1,
      snowfall: 1,
      wind: 0.25,
    }),
    amb: amb({ wind: 0.7 }),
  },
  {
    id: 'yui',
    kanji: '由井',
    name: 'Yui',
    post: '16th post town',
    print: '薩埵嶺',
    printEn: 'Satta Pass',
    haiku: {
      ja: ['春の海', '終日のたり', 'のたりかな'],
      en: ['The spring sea,', 'all day long rolling,', 'and rolling, and rolling'],
      poet: 'Buson',
    },
    stop: 930,
    curve: 1.15,
    look: look({
      skyTop: '#2a4577',
      skyMid: '#8f84a8',
      skyLow: '#f1a67e',
      horizon: '#fad487',
      band: '#15274f',
      cloudLit: '#f7c08f',
      cloudShade: '#b8718a',
      cloudAmt: 0.65,
      sun: '#e4422c',
      sunAz: -21,
      sunEl: 4.8,
      sunR: 3.4,
      sunAmt: 1,
      halo: 0.3,
      light: '#ffdcb2',
      shade: '#8d80b0',
      lightAz: -104,
      lightEl: 30,
      fog: '#edb08e',
      fogD: 0.002,
      ridgeFar: '#a48aa8',
      ridgeMid: '#7d6f98',
      ridgeNear: '#5a5a80',
      hillsL: 0,
      hillsR: 0.9,
      fujiTop: '#5d6396',
      fujiFoot: '#c08f9a',
      fujiSnow: '#f8ddcd',
      fujiAmt: 1,
      fujiAz: 10,
      fujiSize: 1.15,
      fujiLine: 0.5,
      waterDeep: '#28527e',
      waterTint: '#f7c79c',
      reflect: 1,
      wind: 0.8,
    }),
    amb: amb({ waves: 1, wind: 0.35 }),
  },
  {
    id: 'mariko',
    kanji: '鞠子',
    name: 'Mariko',
    post: '20th post town',
    print: '名物茶店',
    printEn: 'The famous tea house',
    haiku: {
      ja: ['梅若菜', '鞠子の宿の', 'とろろ汁'],
      en: ['Plum blossom, young greens,', 'and at the inn in Mariko', 'a bowl of yam soup'],
      poet: 'Bashō',
    },
    stop: 930,
    curve: 1.1,
    look: look({
      skyTop: '#4a94c2',
      skyMid: '#a5d5de',
      skyLow: '#e6f1de',
      horizon: '#f5f2d8',
      band: '#1f5c8f',
      bandAmt: 0.8,
      cloudLit: '#ffffff',
      cloudShade: '#cfe2e2',
      cloudAmt: 0.9,
      light: '#fffce9',
      shade: '#9cb7bb',
      lightAz: -112,
      lightEl: 54,
      fog: '#e2ecd7',
      fogD: 0.0024,
      ridgeFar: '#a9c8c8',
      ridgeMid: '#85b39f',
      ridgeNear: '#659f74',
      hillsL: 0.9,
      hillsR: 1,
      waterDeep: '#4b8a97',
      waterTint: '#e8f2e2',
      petals: 0.7,
      wind: 0.6,
    }),
    amb: amb({ birds: 1, wind: 0.25 }),
  },
  {
    id: 'miya',
    kanji: '宮',
    name: 'Miya',
    post: '41st post town',
    print: '熱田神事',
    printEn: 'Festival at Atsuta Shrine',
    haiku: {
      ja: ['人かへる', '花火のあとの', '暗さかな'],
      en: ['Everyone goes home;', 'after the fireworks', 'how dark it is'],
      poet: 'Shiki',
    },
    stop: 930,
    curve: 0.65,
    look: look({
      skyTop: '#0f1a3d',
      skyMid: '#212f62',
      skyLow: '#454a88',
      horizon: '#7d5f90',
      band: '#060b1f',
      bandAmt: 0.9,
      cloudLit: '#4b4f88',
      cloudShade: '#2c3468',
      cloudAmt: 0.35,
      sun: '#f6edcf',
      sunAz: -34,
      sunEl: 19,
      sunR: 1.9,
      sunAmt: 1,
      halo: 0.25,
      stars: 1,
      light: '#aebbe6',
      shade: '#565e94',
      lightAz: -98,
      lightEl: 46,
      shadow: 0.5,
      fog: '#454a82',
      fogD: 0.0027,
      ridgeFar: '#565a92',
      ridgeMid: '#41477c',
      ridgeNear: '#2e3566',
      hillsL: 0.25,
      hillsR: 0.5,
      waterDeep: '#101b40',
      waterTint: '#c9cdf0',
      reflect: 1,
      night: 1,
      fireworks: 1,
      wind: 0.3,
    }),
    amb: amb({ crickets: 0.7, waves: 0.25 }),
  },
  {
    id: 'shono',
    kanji: '庄野',
    name: 'Shōno',
    post: '45th post town',
    print: '白雨',
    printEn: 'Sudden shower',
    haiku: {
      ja: ['夕立や', '草葉をつかむ', 'むら雀'],
      en: ['A sudden shower:', 'clinging to the blades of grass,', 'a flock of sparrows'],
      poet: 'Buson',
    },
    stop: 930,
    curve: 1.1,
    look: look({
      skyTop: '#60747d',
      skyMid: '#8f9f9f',
      skyLow: '#b7c0b3',
      horizon: '#c5c9b8',
      band: '#2c3f4a',
      cloudLit: '#a9b4af',
      cloudShade: '#7b8b8e',
      cloudAmt: 0.8,
      light: '#e4eadd',
      shade: '#84999a',
      lightAz: 112,
      lightEl: 62,
      shadow: 0.25,
      fog: '#b3beb1',
      fogD: 0.0053,
      ridgeFar: '#a3b1a9',
      ridgeMid: '#8a9e95',
      ridgeNear: '#6f897f',
      hillsL: 1,
      hillsR: 1.1,
      waterDeep: '#59757a',
      waterTint: '#c9d2c6',
      rain: 1,
      wet: 1,
      wind: 1,
      night: 0.35,
    }),
    amb: amb({ rain: 1, frogs: 0.35, wind: 0.35 }),
  },
  {
    id: 'kyoto',
    kanji: '京師',
    name: 'Kyoto',
    post: 'The capital, the end of the road',
    print: '三條大橋',
    printEn: 'The great bridge at Sanjō',
    haiku: {
      ja: ['京にても', '京なつかしや', 'ほととぎす'],
      en: ['Even in Kyoto,', 'hearing the cuckoo call,', 'I long for Kyoto'],
      poet: 'Bashō',
    },
    stop: 900,
    curve: 0.6,
    look: look({
      skyTop: '#2e3d72',
      skyMid: '#8079ae',
      skyLow: '#e5a0ab',
      horizon: '#f8caa4',
      band: '#141d47',
      bandAmt: 0.9,
      cloudLit: '#f3b9b4',
      cloudShade: '#8f78a8',
      cloudAmt: 0.5,
      sun: '#fbf0d4',
      sunAz: 17,
      sunEl: 12.5,
      sunR: 2.7,
      sunAmt: 1,
      halo: 0.3,
      stars: 0.35,
      light: '#f5d3d4',
      shade: '#7470a4',
      lightAz: 110,
      lightEl: 42,
      shadow: 0.6,
      fog: '#dca3aa',
      fogD: 0.0026,
      ridgeFar: '#8a7fac',
      ridgeMid: '#67659a',
      ridgeNear: '#494f82',
      hillsL: 0.9,
      hillsR: 1,
      waterDeep: '#2d3a68',
      waterTint: '#f3c4b8',
      reflect: 1,
      night: 0.8,
      petals: 1,
      wind: 0.4,
    }),
    amb: amb({ crickets: 0.4, stream: 0.7, birds: 0.1 }),
  },
];

export const COUNT = STATIONS.length;

const sample = STATIONS[0].look;
export const COLOR_KEYS = (Object.keys(sample) as (keyof Look)[]).filter((k) => typeof sample[k] === 'string');
export const NUM_KEYS = (Object.keys(sample) as (keyof Look)[]).filter((k) => typeof sample[k] === 'number');
