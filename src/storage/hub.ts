import { settings } from '../settings';
import { parseSettings } from './schema';

// Hub des jeux (VPS) : compte du joueur, et sauvegarde qui le suit d'un appareil à l'autre.
// Le serveur du jeu donne l'adresse du hub (/api/hub). Sans serveur (npm run dev, APK) : on joue en invité.
export const account = { hub: '', pseudo: '' };
const GAME = 'flashfury'; // id du jeu côté hub (saves/<id>, scores/<id>)

const call = async (path: string, method = 'GET', body?: unknown) => {
  const res = await fetch(`${account.hub}/api/${path}`, { method, credentials: 'include', headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(5000) });
  if (res.status === 401) throw 401;
  if (!res.ok) throw new Error(`hub ${res.status}`);
  return res.json();
};

// Au démarrage : sur le VPS, il faut être connecté (sinon renvoi vers la page de connexion du hub, qui ramène ici).
// Réglages : ceux que le joueur a gardés pour ce jeu, sinon ses réglages par défaut du hub.
export async function connectHub(): Promise<void> {
  try {
    const r = await fetch('/api/hub', { signal: AbortSignal.timeout(3000) });
    const url = r.ok ? String((await r.json()).url ?? '') : '';
    if (!/^https?:\/\//.test(url)) return;
    account.hub = url.replace(/\/$/, '');
  } catch {
    return; // pas de serveur : mode invité
  }
  try {
    const me = await call('me');
    account.pseudo = String(me.pseudo);
    const save = await call(`saves/${GAME}`);
    if (save.data?.settings) Object.assign(settings, parseSettings(save.data.settings));
    else {
      const d = me.settings ?? {};
      const unit = (v: unknown, cur: number) => (typeof v === 'number' && v >= 0 && v <= 1 ? v : cur);
      settings.sfxVolume = unit(d.son, settings.sfxVolume);
      settings.musicVolume = unit(d.musique, settings.musicVolume);
      if (typeof d.vibrations === 'boolean') settings.haptics = d.vibrations;
    }
  } catch (e) {
    if (e !== 401) return; // hub en panne : on joue quand même, en local
    location.href = `${account.hub}/#/connexion?retour=${encodeURIComponent(location.href)}`;
    await new Promise(() => {}); // la page s'en va
  }
}

// Réglages modifiés : gardés sur le compte (regroupés, au plus un envoi par seconde et demie).
let timer = 0;
export function hubSaveSettings() {
  if (!account.pseudo) return;
  clearTimeout(timer);
  timer = window.setTimeout(() => call(`saves/${GAME}`, 'PUT', { data: { settings } }).catch(() => {}), 1500);
}
