import ACH from '../data/achievements.json';
import ENEMIES from '../data/enemies.json';
import MAPS from '../data/maps.json';
import PASSIVES from '../data/passives.json';
import SHOP from '../data/shop.json';
import { type AchievementId, emptyMeta, type Meta, type ShopId } from '../game/meta';
import { GEAR_IDS } from '../game/stats';
import { clonePad, DEFAULT_PAD, DEFAULT_SETTINGS, JOYSTICKS, type PadBindings, QUALITIES, RANGES, type Settings } from '../settings';

export const SAVE_VERSION = 2; // 2 : méta-progression (phase 7)

export interface SaveData {
  version: number;
  settings: Settings;
  meta: Meta;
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
  // Migration : la v1 n'avait que les réglages, la méta part de zéro. Version inconnue (plus récente) : défauts.
  const v = isObject(data) && (data.version === 1 || data.version === SAVE_VERSION) ? data : null;
  return { version: SAVE_VERSION, settings: parseSettings(v?.settings), meta: parseMeta(v?.meta) };
}

const BOOK = new Set([...GEAR_IDS.map((id) => `w:${id}`), ...Object.keys(PASSIVES).map((id) => `p:${id}`), ...Object.keys(ENEMIES).map((id) => `e:${id}`)]);
const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
// Liste de chaînes connues, sans doublon (le reste est ignoré).
const ids = <T extends string>(v: unknown, known: (x: string) => boolean): T[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is T => typeof x === 'string' && known(x)))] : []);

// Méta : chaque champ invalide retombe sur sa valeur par défaut, les ids inconnus sont ignorés.
export function parseMeta(m: unknown): Meta {
  const out = emptyMeta();
  if (!isObject(m)) return out;
  out.doublons = Math.floor(count(m.doublons));
  out.updatedAt = count(m.updatedAt);
  if (isObject(m.shop)) for (const id of Object.keys(SHOP) as ShopId[]) {
    const r = Math.floor(count(m.shop[id]));
    if (r) out.shop[id] = Math.min(r, SHOP[id].ranks);
  }
  out.achievements = ids<AchievementId>(m.achievements, (x) => x in ACH);
  out.book = ids(m.book, (x) => BOOK.has(x));
  if (isObject(m.best)) for (const id of Object.keys(MAPS)) if (count(m.best[id])) out.best[id] = count(m.best[id]);
  if (isObject(m.stats)) {
    const s = m.stats;
    Object.assign(out.stats, { kills: count(s.kills), runs: count(s.runs), time: count(s.time), maxLevel: count(s.maxLevel) });
    out.stats.evolutions = ids(s.evolutions, (x) => GEAR_IDS.includes(x as never));
    out.stats.bosses = ids(s.bosses, (x) => x in ENEMIES);
  }
  return out;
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

export function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
