import { Preferences } from '@capacitor/preferences';
import { settings } from '../settings';
import { hubSaveSettings } from './hub';
import { parseSave, SAVE_VERSION } from './schema';

const KEY = 'flashfury.save';

// Seul accès au stockage du jeu. Toujours en local d'abord (Preferences : localStorage sur le web, stockage natif
// sur l'APK), puis le hub si le joueur est connecté. Ne jette jamais : valeurs par défaut sinon.
export async function loadSave(): Promise<void> {
  let raw: string | null = null;
  try {
    raw = (await Preferences.get({ key: KEY })).value;
  } catch {
    // stockage indisponible : on joue quand même, sans sauvegarde
  }
  Object.assign(settings, parseSave(raw).settings);
}

export function writeSave() {
  Preferences.set({ key: KEY, value: JSON.stringify({ version: SAVE_VERSION, settings }) }).catch(() => {});
  hubSaveSettings();
}
