import { Application, Graphics, Text } from 'pixi.js';
import { t } from './i18n';
import { ACT_BACK, ACT_DOWN, ACT_FULL, ACT_LEFT, ACT_OK, ACT_PAUSE, ACT_RIGHT, ACT_UP, Pad } from './input/Gamepad';
import { QUALITY, settings } from './settings';
import { connectHub } from './storage/hub';
import { loadSave, writeSave } from './storage/save';
import { Menu, toggleFullscreen } from './ui/Menu';

const STEP = 1 / 60; // pas fixe de la logique : même vitesse de jeu à 30, 60 ou 120 Hz

const app = new Application();
await app.init({ preference: 'webgl', resizeTo: window, background: '#f2e6cc', antialias: true, resolution: 1, autoDensity: true });
document.body.appendChild(app.canvas);

await loadSave(); // applique les réglages sauvegardés sur l'appareil
await connectHub(); // VPS : connexion obligatoire, réglages du compte

// Papier de flash : pointillés d'encre. shortcut: un dessin simple en attendant l'atlas (phase 8).
const paper = new Graphics();
app.stage.addChild(paper);
const drawPaper = () => {
  paper.clear();
  for (let y = 0; y < app.screen.height; y += 28) for (let x = (y / 28) % 2 ? 14 : 0; x < app.screen.width; x += 28) paper.circle(x, y, 1.6);
  paper.fill({ color: 0x141414, alpha: 0.12 });
};
app.renderer.on('resize', drawPaper);
drawPaper();

// Chrono du run : compté en pas de jeu, jamais en temps réel (il s'arrête avec la pause et l'arrière-plan).
const clock = new Text({ text: '', style: { fontFamily: 'Georgia, serif', fontWeight: '700', fontSize: 48, fill: 0x141414 } });
clock.anchor.set(0.5, 0);
app.stage.addChild(clock);
const note = new Text({ text: t('runSoon'), style: { fontFamily: 'Georgia, serif', fontWeight: '700', fontSize: 22, fill: 0xc8102e } });
note.anchor.set(0.5);
app.stage.addChild(note);

type State = 'menu' | 'playing' | 'paused';
let state: State = 'menu';
let runSteps = 0;

const pad = new Pad();
const menu = new Menu(
  {
    play: startRun,
    pause,
    resume,
    restart: startRun,
    quit: toTitle,
    settingsChanged: writeSave,
  },
  pad,
);
menu.show('title');

function startRun() {
  runSteps = 0;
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
  if (state !== 'paused') return;
  state = 'playing';
  menu.hide();
  menu.inGame = true;
}

function toTitle() {
  state = 'menu';
  menu.inGame = false;
  menu.show('title');
}

// Retour (B de la manette, Échap) : pause en jeu, reprise en pause, retour au titre ailleurs.
function back() {
  if (state === 'playing') pause();
  else if (state === 'paused') resume();
  else if (menu.screen !== 'title') toTitle();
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
  acc += Math.min(tk.deltaMS / 1000, 0.25); // borne : pas de rafale de rattrapage après un gel
  const res = Math.min(window.devicePixelRatio || 1, QUALITY[settings.quality].resolution);
  if (app.renderer.resolution !== res) app.renderer.resize(app.screen.width, app.screen.height, res);

  // Manette : Start = pause / reprise ; dans les menus, croix ou stick + A pour valider, B pour revenir, LB/RB onglets.
  pad.poll();
  if (pad.hit(ACT_FULL)) toggleFullscreen();
  if (pad.hit(ACT_PAUSE)) state === 'playing' ? pause() : resume();
  else if (state !== 'playing' && pad.shoulder) menu.tab(pad.shoulder);
  else if (state !== 'playing' && pad.pressed) {
    if (pad.hit(ACT_BACK)) back();
    else menu.nav(+pad.hit(ACT_DOWN) - +pad.hit(ACT_UP), +pad.hit(ACT_RIGHT) - +pad.hit(ACT_LEFT), pad.hit(ACT_OK));
  }
  document.body.classList.toggle('pad', pad.active); // cadre de sélection des menus

  while (acc >= STEP) {
    acc -= STEP;
    if (state === 'playing') runSteps++;
  }
  if (state !== 'playing') acc = 0;

  const inRun = state !== 'menu';
  clock.visible = note.visible = inRun;
  if (inRun) {
    const s = Math.floor(runSteps * STEP);
    clock.text = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    clock.position.set(app.screen.width / 2, 16);
    note.position.set(app.screen.width / 2, app.screen.height / 2);
  }
});

// Arrière-plan : pause du run, boucle arrêtée. Retour : le menu pause attend le joueur.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    pause();
    app.ticker.stop();
  } else {
    acc = 0;
    app.ticker.start();
  }
});
