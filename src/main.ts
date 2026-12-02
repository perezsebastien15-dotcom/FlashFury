import { Application } from 'pixi.js';
import GAME from './data/game.json';
import { ENEMY_IDS, Game, type Input, STEP } from './game/Game';
import type { Choice } from './game/levelup';
import { ACT_BACK, ACT_DOWN, ACT_FULL, ACT_LEFT, ACT_OK, ACT_PAUSE, ACT_RIGHT, ACT_UP, Pad } from './input/Gamepad';
import { TouchControls } from './input/TouchControls';
import { Hud } from './render/Hud';
import { Scene } from './render/Scene';
import { QUALITY, settings } from './settings';
import { connectHub } from './storage/hub';
import { loadSave, writeSave } from './storage/save';
import { Menu, toggleFullscreen } from './ui/Menu';

const app = new Application();
await app.init({ preference: 'webgl', resizeTo: window, background: '#f2e6cc', antialias: true, resolution: 1, autoDensity: true });
document.body.appendChild(app.canvas);

await loadSave(); // applique les réglages sauvegardés sur l'appareil
await connectHub(); // VPS : connexion obligatoire, réglages du compte

// Mode stress (spec §12, CLAUDE.md) : ?stress=500 maintient 500 ennemis, joueur invulnérable, compteurs affichés.
const STRESS = Math.min(GAME.enemyMax, Math.max(0, Number(new URLSearchParams(location.search).get('stress')) || 0));

const pad = new Pad();
const controls = new TouchControls(app.canvas, pad);
const scene = new Scene(app);
const hud = new Hud(app, scene.tex);
const input: Input = { moveX: 0, moveY: 0 };
let game = new Game();
let choices: Choice[] = [];

// menu : écrans titre / réglages / aide. levelup et over : le run est figé, un écran attend le joueur.
type State = 'menu' | 'playing' | 'paused' | 'levelup' | 'chest' | 'over';
let state: State = 'menu';

const menu = new Menu(
  {
    play: startRun,
    pause,
    resume,
    restart: startRun,
    quit: toTitle,
    settingsChanged: writeSave,
    choose,
    chestDone,
  },
  pad,
);
showRun(false);
menu.show('title');

function showRun(v: boolean) {
  scene.world.visible = hud.visible = v;
}

function startRun() {
  game = new Game();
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
  menu.show('levelup', { levelUp: { choices, stats: game.stats, player: game.player, owned: [...game.weapons, ...game.passives] } });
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

function gameOver() {
  state = 'over';
  menu.inGame = false;
  menu.show('over', { summary: { time: game.time, level: game.level, kills: game.kills, victory: game.victory, reaperKills: game.reaperKills } });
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
window.addEventListener('pointerdown', () => (pad.active = false));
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
  if (pad.hit(ACT_FULL)) toggleFullscreen();
  if (pad.hit(ACT_PAUSE) && (state === 'playing' || state === 'paused')) state === 'playing' ? pause() : resume();
  else if (state !== 'playing' && pad.shoulder) menu.tab(pad.shoulder);
  else if (state !== 'playing' && pad.pressed) {
    if (pad.hit(ACT_BACK)) back();
    else menu.nav(+pad.hit(ACT_DOWN) - +pad.hit(ACT_UP), +pad.hit(ACT_RIGHT) - +pad.hit(ACT_LEFT), pad.hit(ACT_OK));
  }
  document.body.classList.toggle('pad', pad.active); // cadre de sélection des menus

  // Zone visible en unités monde : hauteur fixe (game.json), largeur selon l'écran.
  scene.scale = app.screen.height / GAME.viewHeight;
  game.setView(app.screen.width / scene.scale, GAME.viewHeight);

  while (acc >= STEP && state === 'playing') {
    acc -= STEP;
    controls.read(input);
    game.update(input);
    if (game.over) gameOver();
    else if (game.chestRewards) chest();
    else if (game.pendingLevels) levelUp();
  }
  if (state !== 'playing') acc = 0;

  if (state !== 'menu') {
    scene.render(game, state === 'playing' ? acc / STEP : 1, state === 'playing' ? dt : 0);
    const debug = settings.showFps || STRESS ? `${Math.round(tk.FPS)} fps · ennemis ${game.enemies.count} · tirs ${game.projectiles.count} · gouttes ${game.gems.count}` : null;
    hud.render(game, controls, debug);
  }
});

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
// ff.boss('calavera') : fait venir un boss tout de suite.
if (import.meta.env.DEV) Object.assign(window, { ff: { get game() { return game; }, startRun, boss: (id: string) => game.spawnBoss(ENEMY_IDS.indexOf(id as (typeof ENEMY_IDS)[number])) } });
