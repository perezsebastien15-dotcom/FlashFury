import QUALITY from './data/quality.json';

export type Quality = keyof typeof QUALITY;
export const QUALITIES = Object.keys(QUALITY) as Quality[];
export { QUALITY };

// Manette : actions réglables (cf. input/Gamepad).
export type PadButtonAction = 'ok' | 'back' | 'pause' | 'full' | 'reroll' | 'ban' | 'up' | 'down' | 'left' | 'right';
export type PadAxisAction = 'moveX' | 'moveY';
// Code d'un bouton : 0..31 = index du bouton ; 100 + 2·axe (+1 si vers le négatif) = axe poussé à fond
// (gâchettes ou croix vues comme des axes sur certaines manettes).
// Axes des sticks : index d'axe + 1, signé (négatif = axe inversé).
// Valeurs par défaut : disposition standard (Xbox, PlayStation…), cf. spec §3.
export const DEFAULT_PAD: Record<PadButtonAction, number[]> & Record<PadAxisAction, number> = {
  ok: [0], // A / Croix
  back: [1], // B / Rond
  reroll: [2], // X / Carré
  ban: [3], // Y / Triangle
  pause: [9], // Start / Menu ≡
  full: [8], // Select / Affichage ⧉
  up: [12],
  down: [13],
  left: [14],
  right: [15],
  moveX: 1,
  moveY: 2,
};
export type PadBindings = typeof DEFAULT_PAD;

export const JOYSTICKS = ['floating', 'fixed'] as const;
export type Joystick = (typeof JOYSTICKS)[number];

export const DEFAULT_SETTINGS = {
  quality: 'medium' as Quality,
  shake: true,
  haptics: true, // téléphone et manette
  sfxVolume: 0.7,
  musicVolume: 0.5,
  joystick: 'floating' as Joystick,
  damageNumbers: true,
  deadZone: 0.15, // stick de la manette
  showFps: false, // overlay debug
  pad: DEFAULT_PAD as PadBindings, // copié à chaque usage (clonePad) : jamais muté
};
export type Settings = typeof DEFAULT_SETTINGS;

// Bornes des réglages numériques : sliders de l'écran Réglages et validation de la sauvegarde.
export const RANGES: Record<'sfxVolume' | 'musicVolume' | 'deadZone', [number, number, number]> = {
  sfxVolume: [0, 1, 0.05], // min, max, pas
  musicVolume: [0, 1, 0.05],
  deadZone: [0.05, 0.35, 0.01],
};

// Réglages courants (mutés par l'écran Réglages, chargés depuis la sauvegarde au démarrage).
export const settings: Settings = { ...DEFAULT_SETTINGS, pad: clonePad(DEFAULT_PAD) };

export function clonePad(p: PadBindings): PadBindings {
  return JSON.parse(JSON.stringify(p));
}
