import { Preferences } from '@capacitor/preferences';
import { settings } from '../settings';
import { emptyMeta, type Meta } from '../game/meta';
import { account, hubGet, hubPut, login } from './hub';
import { mergeMeta } from './merge';
import { isObject, parseMeta, parseSave, SAVE_VERSION } from './schema';

const KEY = 'flashfury.save';

// Méta-progression du joueur (doublons, boutique, succès, Book…), chargée au démarrage.
export const meta: Meta = emptyMeta();

// Seul accès au stockage du jeu. Toujours en local d'abord (Preferences : localStorage sur le web, stockage natif
// sur l'APK), puis le hub si le joueur est connecté. Ne jette jamais : valeurs par défaut sinon.
export async function loadSave(): Promise<void> {
  let raw: string | null = null;
  try {
    raw = (await Preferences.get({ key: KEY })).value;
  } catch {
    // stockage indisponible : on joue quand même, sans sauvegarde
  }
  const save = parseSave(raw);
  Object.assign(settings, save.settings);
  Object.assign(meta, save.meta);
}

const writeLocal = () => Preferences.set({ key: KEY, value: JSON.stringify({ version: SAVE_VERSION, settings, meta }) }).catch(() => {});

// Hub : envois regroupés (au plus un toutes les 1,5 s). On refusionne avant chaque envoi : un autre appareil a pu
// écrire entre-temps, et un envoi brut effacerait ses succès. Un envoi raté est rattrapé par le suivant ou au retour du réseau.
let timer = 0;
function push() {
  if (!account.pseudo) return;
  clearTimeout(timer);
  timer = window.setTimeout(syncHub, 1500);
}

export function writeSave() {
  writeLocal();
  push();
}

// Connexion ou retour du réseau : méta du hub fusionnée avec la locale (merge.ts), puis la fusion repart des deux côtés.
export async function syncHub(): Promise<void> {
  if (!account.pseudo) return;
  try {
    const remote = await hubGet();
    if (isObject(remote) && remote.meta !== undefined) Object.assign(meta, mergeMeta(meta, parseMeta(remote.meta)));
    writeLocal();
    await hubPut({ settings, meta });
  } catch {
    // hub injoignable : la locale fait foi, renvoyée au retour du réseau
  }
}

window.addEventListener('online', async () => {
  if (!account.hub) return; // invité
  if (!account.pseudo) await login();
  await syncHub();
});
