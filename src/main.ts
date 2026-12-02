import { App as NativeApp } from '@capacitor/app';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { Application, Container, Sprite } from 'pixi.js';
import { updateMusic } from './audio/music';
import { playSounds, unlockAudio } from './audio/sfx';
import GAME from './data/game.json';
import { type CharacterId, ENEMY_IDS, Game, type Input, type MapId, SFX, STEP } from './game/Game';
import type { Choice } from './game/levelup';
import { allowedWeapons, applyRun, runStats } from './game/meta';
import { EVOLUTIONS, GEAR_IDS, isEvolution } from './game/stats';
import { ACT_BACK, ACT_BAN, ACT_DOWN, ACT_FULL, ACT_LEFT, ACT_OK, ACT_PAUSE, ACT_REROLL, ACT_RIGHT, ACT_UP, Pad } from './input/Gamepad';
import { TouchControls } from './input/TouchControls';
import { Hud } from './render/Hud';
import { buildAtlas, RIG, RIG_SCALE } from './render/atlas';
import { Scene } from './render/Scene';
import { QUALITY, settings } from './settings';
import { connectHub, hubScore } from './storage/hub';
import { loadSave, meta, syncHub, writeSave } from './storage/save';
import { Menu, toggleFullscreen } from './ui/Menu';

const app = new Application();
await app.init({ preference: 'webgl', resizeTo: window, background: '#f2e6cc', antialias: true, resolution: 1, autoDensity: true });
document.body.appendChild(app.canvas);

await loadSave(); // applique les réglages sauvegardés sur l'appareil
await connectHub(); // VPS : connexion obligatoire, réglages du compte
await syncHub(); // méta du compte fusionnée avec celle de l'appareil

// Mode stress (spec §12, CLAUDE.md) : ?stress=500 maintient 500 ennemis, joueur invulnérable, compteurs affichés.
const STRESS = Math.min(GAME.enemyMax, Math.max(0, Number(new URLSearchParams(location.search).get('stress')) || 0));

const pad = new Pad();
const controls = new TouchControls(app.canvas, pad);
const scene = new Scene(app, await buildAtlas(app));
const hud = new Hud(app, scene.tex);
const input: Input = { moveX: 0, moveY: 0 };
let game = new Game();
let choices: Choice[] = [];
let character: CharacterId = 'marin';
let mapId: MapId = 'port';
let runOpen = false; // run en cours dont le bilan n'est pas encore versé à la méta

// Sprites de l'atlas en images pour les menus (Book, choix du perso), extraits à la demande puis gardés.
const icons = new Map<string, string>();
function icon(key: string) {
  if (!icons.has(key)) {
    // « char:<perso> » : le pantin complet, contours puis pièces ; sinon un sprite de l'atlas.
    let target: Container | null = scene.tex[key] ? new Sprite(scene.tex[key]) : null;
    if (key.startsWith('char:')) {
      target = new Container();
      for (const suffix of ['_o', '']) for (const [part, jx, jy] of RIG) {
        const sp = new Sprite(scene.tex[`${key.slice(5)}_${part}${suffix}`]);
        sp.anchor.set(jx / 100, jy / 100);
        sp.position.set((jx - 50) * RIG_SCALE, (jy - 50) * RIG_SCALE);
        target.addChild(sp);
      }
    }
    icons.set(key, target ? (app.renderer.extract.canvas({ target, resolution: 2 }) as HTMLCanvasElement).toDataURL() : '');
    target?.destroy({ children: true });
  }
  return icons.get(key)!;
}

// menu : écrans titre / réglages / aide. levelup et over : le run est figé, un écran attend le joueur.
type State = 'menu' | 'playing' | 'paused' | 'levelup' | 'chest' | 'over';
let state: State = 'menu';

const menu = new Menu(
  {
    start(c, m) {
      character = c as CharacterId;
      mapId = m as MapId;
      startRun();
    },
    pause,
    resume,
    restart() {
      endRun();
      startRun();
    },
    quit() {
      endRun();
      toTitle();
    },
    settingsChanged: writeSave,
    metaChanged: writeSave,
    choose,
    chestDone,
    reroll,
    banish,
    skip,
  },
  pad,
  icon,
);
showRun(false);
menu.show('title');

function showRun(v: boolean) {
  scene.visible = hud.visible = v;
}

function startRun() {
  game = new Game(mapId, character, Math.random, { stats: runStats(meta, character), weapons: allowedWeapons(meta) });
  runOpen = true;
  game.stress = STRESS;
  scene.snap(game);
  controls.reset();
  showRun(true);
  state = 'playing';
  menu.hide();
  menu.inGame = true;
}

function pause() {
  if (state !== 'playing') return;
  state = 'paused';
  menu.inGame = false;
  menu.show('pause');
}

function resume() {
  if (state !== 'paused' && state !== 'levelup' && state !== 'chest') return;
  state = 'playing';
  controls.reset(); // un doigt posé pour choisir ne doit pas devenir un joystick
  menu.hide();
  menu.inGame = true;
}

function toTitle() {
  state = 'menu';
  showRun(false);
  menu.inGame = false;
  menu.show('title');
}

// Level up : le run attend ; plusieurs niveaux d'un coup = plusieurs écrans à la suite.
function levelUp() {
  state = 'levelup';
  menu.inGame = false;
  choices = game.choices();
  menu.show('levelup', { levelUp: { choices, stats: game.stats, player: game.player, owned: [...game.weapons, ...game.passives], rerolls: game.rerolls, banishes: game.banishes, skips: game.skips } });
}

// Réserves du level up (boutique) : relancer, bannir une carte, passer.
function reroll() {
  if (state === 'levelup' && game.useReroll()) levelUp();
}
function banish(i: number) {
  if (state === 'levelup' && choices[i] && game.banish(choices[i])) levelUp();
}
function skip() {
  if (state !== 'levelup' || !game.skip()) return;
  if (game.pendingLevels) levelUp();
  else resume();
}

function choose(i: number) {
  if (state !== 'levelup' || !choices[i]) return;
  game.choose(choices[i]);
  if (game.pendingLevels) levelUp();
  else resume();
}

// Coffre ouvert : le run attend qu'on ait vu les gains ; un level up en attente passe ensuite.
function chest() {
  state = 'chest';
  menu.inGame = false;
  menu.show('chest', { chest: game.chestRewards! });
}

function chestDone() {
  if (state !== 'chest') return;
  game.chestRewards = null;
  if (game.pendingLevels) levelUp();
  else resume();
}

// Bilan versé à la méta une seule fois par run (mort, abandon ou relance) puis sauvegardé.
function endRun() {
  if (!runOpen) return { doublons: 0, unlocked: [] as string[] };
  runOpen = false;
  const r = applyRun(meta, game.record());
  Object.assign(meta, r.meta);
  writeSave();
  hubScore(game.time);
  return r;
}

function gameOver() {
  state = 'over';
  menu.inGame = false;
  const r = endRun();
  menu.show('over', { summary: { time: game.time, level: game.level, kills: game.kills, victory: game.victory, reaperKills: game.reaperKills, doublons: r.doublons, unlocked: r.unlocked, weapons: weaponDamage() } });
}

// Dégâts par arme pour l'écran de fin ; une évolution compte aussi ce qu'a fait son arme avant d'évoluer.
function weaponDamage() {
  const d = game.damageBy;
  return game.weapons.map((w) => ({ id: w.id as string, damage: d[w.wi] + (isEvolution(w.id) ? d[GEAR_IDS.indexOf(EVOLUTIONS[w.id].weapon)] : 0) })).sort((a, b) => b.damage - a.damage);
}

// Retour (B de la manette, Échap) : pause en jeu, reprise en pause, retour au titre ailleurs. Rien pendant un level up.
function back() {
  if (state === 'playing') pause();
  else if (state === 'paused') resume();
  else if (state === 'over' || (state === 'menu' && menu.screen !== 'title')) toTitle();
}

window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape') back();
});
// Toucher l'écran ou cliquer : on repasse en mode tactile/souris (cadre de sélection manette masqué).
window.addEventListener('pointerdown', () => {
  pad.active = false;
  unlockAudio();
});
window.addEventListener('keydown', unlockAudio);
// Manette débranchée en plein run : pause (spec §3).
window.addEventListener('gamepaddisconnected', pause);

let acc = 0;
app.ticker.add((tk) => {
  const dt = Math.min(tk.deltaMS / 1000, 0.25); // borne : pas de rafale de rattrapage après un gel
  acc += dt;
  const res = Math.min(window.devicePixelRatio || 1, QUALITY[settings.quality].resolution);
  if (app.renderer.resolution !== res) app.renderer.resize(app.screen.width, app.screen.height, res);

  // Manette : Start = pause / reprise ; hors jeu, croix ou stick + A pour valider, B pour revenir, LB/RB onglets.
  pad.poll();
  if (pad.pressed) unlockAudio();
  if (pad.hit(ACT_FULL)) toggleFullscreen();
  if (pad.hit(ACT_PAUSE) && (state === 'playing' || state === 'paused')) state === 'playing' ? pause() : resume();
  else if (state !== 'playing' && pad.shoulder) menu.tab(pad.shoulder);
  else if (state !== 'playing' && pad.pressed) {
    if (pad.hit(ACT_BACK)) back();
    else if (state === 'levelup' && pad.hit(ACT_REROLL)) reroll();
    else if (state === 'levelup' && pad.hit(ACT_BAN)) menu.toggleBan();
    else menu.nav(+pad.hit(ACT_DOWN) - +pad.hit(ACT_UP), +pad.hit(ACT_RIGHT) - +pad.hit(ACT_LEFT), pad.hit(ACT_OK));
  }
  document.body.classList.toggle('pad', pad.active); // cadre de sélection des menus

  // Zone visible en unités monde : hauteur fixe (game.json), largeur selon l'écran.
  scene.scale = app.screen.height / GAME.viewHeight;
  game.setView(app.screen.width / scene.scale, GAME.viewHeight);

  // Hit-stop (mort d'un boss) : le jeu se fige quelques centièmes de seconde.
  if (game.hitStop > 0 && state === 'playing') {
    game.hitStop -= dt;
    acc = 0;
  }
  while (acc >= STEP && state === 'playing') {
    acc -= STEP;
    controls.read(input);
    game.update(input);
    if (game.over) gameOver();
    else if (game.chestRewards) chest();
    else if (game.pendingLevels) levelUp();
  }
  if (state !== 'playing') acc = 0;
  feel(game.sounds);
  playSounds(game.sounds);
  // Musique : thème au menu, piste de la map en run, piste de boss tant qu'un boss est là ; figée en pause.
  updateMusic(state === 'menu' || state === 'over' ? 'title' : game.bossIndex() >= 0 ? 'boss' : mapId, state !== 'paused');
  autoQuality(tk.FPS, dt);

  if (state !== 'menu') {
    scene.render(game, state === 'playing' ? acc / STEP : 1, state === 'playing' ? dt : 0);
    const fps = `${Math.round(tk.FPS)} fps`;
    const g = game;
    const debug = debugOn
      ? `${fps} · qualité ${settings.quality}\nennemis ${g.enemies.count}/${g.enemies.max} · tirs ${g.projectiles.count}/${g.projectiles.max}\ngouttes ${g.gems.count}/${g.gems.max} · dangers ${g.hazards.count}/${g.hazards.max}\nobjets ${g.pickups.count} · effets ${g.fx.count} · chiffres ${g.numbers.count}`
      : settings.showFps || STRESS ? `${fps} · ennemis ${g.enemies.count} · tirs ${g.projectiles.count} · gouttes ${g.gems.count}` : null;
    hud.render(game, controls, debug);
  }
});

// Qualité auto (spec §12) : sous 45 fps pendant 3 s de jeu, on passe en qualité basse pour la session (sans l'écrire
// dans la sauvegarde : un ralentissement passager ne doit pas coller au profil). Pas en mode stress, qui mesure.
let slow = 0;
function autoQuality(fps: number, dt: number) {
  if (state !== 'playing' || STRESS || settings.quality === 'low') return;
  slow = fps < GAME.autoQuality.fps ? slow + dt : 0;
  if (slow >= GAME.autoQuality.seconds) settings.quality = 'low';
}

// Overlay debug (spec §12) : F3, ou trois appuis rapides dans le coin haut gauche.
let debugOn = false;
let taps: number[] = [];
window.addEventListener('keydown', (e) => {
  if (e.code === 'F3') {
    e.preventDefault();
    debugOn = !debugOn;
  }
});
window.addEventListener('pointerdown', (e) => {
  if (e.clientX > 70 || e.clientY > 70) return;
  taps = [...taps.filter((t) => e.timeStamp - t < 600), e.timeStamp];
  if (taps.length >= 3) {
    debugOn = !debugOn;
    taps = [];
  }
});

// Retour haptique (spec §3) : level up, dégât subi, coffre ; téléphone (Haptics) et manette. Désactivable.
const [S_HURT, S_LEVELUP, S_CHEST] = [SFX.indexOf('hurt'), SFX.indexOf('levelup'), SFX.indexOf('chest')];
function feel(sounds: Uint8Array) {
  if (!settings.haptics) return;
  const style = sounds[S_HURT] ? ImpactStyle.Heavy : sounds[S_CHEST] ? ImpactStyle.Medium : sounds[S_LEVELUP] ? ImpactStyle.Light : null;
  if (!style) return;
  Haptics.impact({ style }).catch(() => {}); // web sans vibreur : rien
  if (pad.active) pad.rumble(style === ImpactStyle.Heavy ? 180 : 90, style === ImpactStyle.Heavy ? 0.8 : 0.4);
}

// APK : bouton retour d'Android = Retour du jeu (pause en run) ; appli mise de côté = pause.
NativeApp.addListener('backButton', () => (state === 'menu' && menu.screen === 'title' ? NativeApp.exitApp() : back())).catch(() => {});
NativeApp.addListener('appStateChange', ({ isActive }) => !isActive && pause()).catch(() => {});

// Arrière-plan : pause du run, boucle arrêtée. Retour : le menu pause attend le joueur.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    pause();
    controls.reset();
    app.ticker.stop();
  } else {
    acc = 0;
    app.ticker.start();
  }
});

// Debug (dev seulement, retiré du build) : accès au run depuis la console.
// ff.boss('calavera') : fait venir un boss tout de suite ; ff.meta.doublons = 5000 : de quoi tester la boutique.
if (import.meta.env.DEV) Object.assign(window, { ff: { get game() { return game; }, meta, menu, startRun, boss: (id: string) => game.spawnBoss(ENEMY_IDS.indexOf(id as (typeof ENEMY_IDS)[number])) } });
