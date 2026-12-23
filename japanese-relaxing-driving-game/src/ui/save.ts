import type { CamMode } from '../game/game';
import type { RadioId } from '../game/sound';
import type { PaintId } from '../game/vehicles';

export interface Save {
  stamps: number[];
  cranes: number;
  paint: PaintId;
  radio: RadioId;
  volume: number;
  muted: boolean;
  /** Last station driven through, to carry on from. */
  last: number;
  cam: CamMode;
  taught: boolean;
}

const KEY = 'michikusa';
const fresh: Save = { stamps: [], cranes: 0, paint: 'shu', radio: 'koto', volume: 0.8, muted: false, last: 0, cam: 'chase', taught: false };

export function loadSave(): Save {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...fresh, ...(JSON.parse(raw) as Partial<Save>) } : { ...fresh };
  } catch {
    return { ...fresh };
  }
}

export function writeSave(s: Save) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // private windows and sandboxed frames: the trip just isn't remembered
  }
}
