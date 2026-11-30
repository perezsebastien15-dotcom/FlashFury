import { clonePad, DEFAULT_PAD, DEFAULT_SETTINGS, JOYSTICKS, type PadBindings, QUALITIES, RANGES, type Settings } from '../settings';

export const SAVE_VERSION = 1;

export interface SaveData {
  version: number;
  settings: Settings;
}

// Lecture défensive : la sauvegarde vient du disque ou du hub, elle peut être absente, corrompue ou d'une autre
// version. Tout champ invalide retombe sur sa valeur par défaut, sans jamais jeter.
export function parseSave(raw: string | null): SaveData {
  let data: unknown;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = null;
  }
  // shortcut: pas de migration tant qu'il n'y a qu'une version ; à écrire avec la méta (phase 7).
  return { version: SAVE_VERSION, settings: parseSettings(isObject(data) && data.version === SAVE_VERSION ? data.settings : null) };
}

export function parseSettings(s: unknown): Settings {
  const out: Settings = { ...DEFAULT_SETTINGS, pad: clonePad(DEFAULT_PAD) };
  if (!isObject(s)) return out;
  const target = out as Record<string, unknown>;
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof Settings)[]) {
    const v = s[key];
    if (typeof v !== typeof DEFAULT_SETTINGS[key]) continue;
    if (key === 'quality' && !QUALITIES.includes(v as never)) continue;
    if (key === 'joystick' && !JOYSTICKS.includes(v as never)) continue;
    if (key === 'pad') {
      out.pad = parsePad(v);
      continue;
    }
    if (key in RANGES) {
      const [min, max] = RANGES[key as keyof typeof RANGES];
      if (!Number.isFinite(v)) continue;
      target[key] = Math.min(max, Math.max(min, v as number));
    } else target[key] = v;
  }
  return out;
}

// Affectations de la manette : chaque entrée invalide garde sa valeur par défaut.
function parsePad(v: unknown): PadBindings {
  const out = clonePad(DEFAULT_PAD);
  if (!isObject(v)) return out;
  const button = (c: unknown) => Number.isInteger(c) && (((c as number) >= 0 && (c as number) < 32) || ((c as number) >= 100 && (c as number) < 164));
  for (const key of Object.keys(DEFAULT_PAD) as (keyof PadBindings)[]) {
    const x = v[key];
    if (Array.isArray(DEFAULT_PAD[key])) {
      if (Array.isArray(x) && x.length > 0 && x.length <= 8 && x.every(button)) (out[key] as number[]) = x;
    } else if (Number.isInteger(x) && x !== 0 && Math.abs(x as number) <= 32) (out[key] as number) = x as number;
  }
  return out;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
