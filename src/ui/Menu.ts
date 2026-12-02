import { Capacitor } from '@capacitor/core';
import { codeLabel, type Pad } from '../input/Gamepad';
import GAME from '../data/game.json';
import type { Choice } from '../game/levelup';
import { completesEvolution } from '../game/evolutions';
import type { PlayerStats } from '../game/stats';
import { statRows, upgradeLines } from './describe';
import { t, type TextKey } from '../i18n';
import { clonePad, DEFAULT_PAD, JOYSTICKS, type PadBindings, QUALITIES, RANGES, type Settings, settings } from '../settings';
import { account } from '../storage/hub';
import { nearest } from './spatial';
import './ui.css';

export type Screen = 'title' | 'help' | 'settings' | 'pause' | 'levelup' | 'chest' | 'over';

export interface RunSummary {
  time: number; // s
  level: number;
  kills: number;
  victory: boolean; // a tenu jusqu'à la Faucheuse
  reaperKills: number;
}

// Ce que l'écran de level up montre : les choix, et l'état du joueur pour le panneau et les cartes.
export interface LevelUpData {
  choices: Choice[];
  stats: PlayerStats;
  player: { maxHp: number; magnet: number };
  owned: { id: string; level: number }[]; // armes et passifs possédés
}

export interface MenuActions {
  play(): void;
  pause(): void;
  resume(): void;
  restart(): void;
  quit(): void; // retour au titre
  settingsChanged(): void;
  choose(i: number): void; // level up : carte choisie
  chestDone(): void; // coffre : on reprend le run
}

// Edge sur Xbox démarre en mode « navigation » (la manette pilote un curseur) : on rappelle comment passer en mode jeu.
const XBOX_HINT = /Xbox/.test(navigator.userAgent) ? `<p class="muted">${t('xboxHint')}</p>` : '';

// Écrans en HTML/CSS par-dessus le canvas : boutons natifs (accessibles), une seule délégation d'événements.
// Repris de NeonRift : sélection tenue par le menu (classe .sel), navigation spatiale, onglets LB/RB, affectation manette.
export class Menu {
  screen: Screen | null = null;
  private sel: HTMLElement | null = null; // contrôle sélectionné à la manette
  private readonly root: HTMLElement;
  private readonly pauseBtn: HTMLButtonElement;
  private binding: HTMLElement | null = null; // bouton de réglage manette en attente d'un appui
  private readonly tabs: Partial<Record<Screen, number>> = {}; // onglet ouvert par écran, retrouvé à la visite suivante

  constructor(private readonly actions: MenuActions, private readonly pad: Pad) {
    this.root = document.body.appendChild(document.createElement('div'));
    this.root.id = 'ui';
    this.pauseBtn = document.body.appendChild(document.createElement('button'));
    this.pauseBtn.id = 'pause-btn';
    this.pauseBtn.textContent = 'II';
    this.pauseBtn.setAttribute('aria-label', t('pause'));
    this.pauseBtn.addEventListener('click', () => actions.pause());

    this.root.addEventListener('click', (e) => {
      const target = (e.target as HTMLElement).closest<HTMLElement>('[data-go]');
      const action = target?.dataset.go;
      if (!action) return;
      if (action === 'play') actions.play();
      else if (action === 'resume') actions.resume();
      else if (action === 'restart') actions.restart();
      else if (action === 'quit') actions.quit();
      else if (action === 'fullscreen') toggleFullscreen();
      else if (action === 'tab') this.openTab(Number(target.dataset.tab));
      else if (action === 'choose') actions.choose(Number(target.dataset.i));
      else if (action === 'chestOk') actions.chestDone();
      else if (action === 'bind') this.bind(target);
      else if (action === 'padreset') {
        settings.pad = clonePad(DEFAULT_PAD);
        this.actions.settingsChanged();
        for (const el of this.root.querySelectorAll<HTMLElement>('[data-key]')) el.textContent = padLabel(el.dataset.key as keyof PadBindings, this.pad.standard);
      } else this.show(action as Screen);
    });
    this.root.addEventListener('input', (e) => this.onSetting(e.target as HTMLInputElement));
    // Manette branchée ou débranchée : l'écran qui la montre (ou pas) est redessiné.
    const padChanged = () => {
      if (this.screen === 'title' || this.screen === 'help' || this.screen === 'settings') this.show(this.screen);
    };
    window.addEventListener('gamepadconnected', padChanged);
    window.addEventListener('gamepaddisconnected', padChanged);
    // Level up au clavier : 1 / 2 / 3 (spec §3).
    window.addEventListener('keydown', (e) => {
      const i = Number(e.key) - 1;
      if (this.screen === 'levelup' && i >= 0 && i < this.root.querySelectorAll('.card').length) actions.choose(i);
    });
  }

  // Navigation à la manette : la croix va au contrôle voisin dans cette direction (sinon au suivant / précédent
  // dans l'ordre de la page), gauche/droite règle un curseur, ok active. Premier appui sans rien de sélectionné : sélectionne le premier contrôle.
  // La sélection est une classe tenue par le menu, pas le focus du navigateur : Edge sur Xbox reprend le focus
  // (bouton Menu ≡, plein écran) et le cadre disparaissait.
  nav(dy: number, dx: number, ok: boolean) {
    const els = [...this.root.querySelectorAll<HTMLElement>('button:not(:disabled), input')].filter((e) => e.offsetParent !== null);
    if (!els.length || (!dy && !dx && !ok)) return;
    const i = els.indexOf(this.sel as HTMLElement);
    const el = els[i];
    if (!el) this.select(els[0]);
    else if (ok) el.click();
    else if (dx && el instanceof HTMLInputElement && el.type === 'range') {
      if (dx > 0) el.stepUp();
      else el.stepDown();
      el.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      // Case à cocher, curseur : on mesure toute la ligne (libellé compris), pas le petit contrôle au bout.
      const j = nearest(els.map((e) => (e.closest('label.row') ?? e).getBoundingClientRect()), i, dx, dy);
      this.select(els[j >= 0 ? j : (i + (dy || dx) + els.length) % els.length]);
    }
  }

  private select(el: HTMLElement | null) {
    this.sel?.classList.remove('sel');
    this.sel = el;
    if (!el) return;
    el.classList.add('sel');
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: 'nearest' }); // réglages : le panneau défile jusqu'à la sélection
  }

  // Gâchettes : onglet précédent (d = -1) ou suivant (d = 1), en boucle.
  tab(d: number) {
    const on = this.root.querySelector<HTMLElement>('.tab.on');
    if (on) this.openTab(Number(on.dataset.tab) + d + this.root.querySelectorAll('.tab').length);
  }

  private openTab(i: number) {
    const tabs = this.root.querySelectorAll<HTMLElement>('.tab');
    const panes = this.root.querySelectorAll<HTMLElement>('.pane');
    i %= tabs.length;
    tabs.forEach((tb, k) => tb.classList.toggle('on', k === i));
    panes.forEach((p, k) => p.classList.toggle('on', k === i));
    this.tabs[this.screen!] = i;
    this.select(panes[i].querySelector<HTMLElement>('button, input') ?? tabs[i]);
  }

  // Bouton pause visible seulement pendant la partie.
  set inGame(v: boolean) {
    this.pauseBtn.classList.toggle('show', v);
  }

  hide() {
    this.screen = null;
    this.root.className = '';
    this.root.innerHTML = '';
  }

  show(screen: Screen, data?: { levelUp?: LevelUpData; chest?: Choice[]; summary?: RunSummary }) {
    this.screen = screen;
    let html = '';
    switch (screen) {
      case 'title':
        html = `<h1 class="banner">${t('title')}</h1>
          <div class="muted">${account.pseudo ? t('connectedAs') + esc(account.pseudo) : t('guest')}</div>
          <div class="buttons">${btn('play', t('play'))}${btn('settings', t('settings'))}${btn('help', t('help'))}</div>
          ${hasPad() ? '' : `<p class="muted">${t('pressPad')}</p>`}${XBOX_HINT}`;
        break;
      case 'help':
        html = `<h2 class="banner">${t('help')}</h2><p>${t('helpText')}</p>
          <p class="muted">${hasPad() ? t('helpPad') : `${t('helpKeys')}<br>${t('helpTouch')}`}</p>
          <div class="buttons">${btn('title', t('back'))}</div>`;
        break;
      case 'pause':
        html = `<h2 class="banner">${t('pause')}</h2><div class="buttons">${btn('resume', t('resume'))}${btn('restart', t('restart'))}${btn('quit', t('quit'))}${FULLSCREEN}</div>`;
        break;
      case 'levelup': {
        const l = data!.levelUp!;
        const rows = statRows(l.stats, l.player).map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('');
        html = `<h2 class="banner">${t('levelUp')}</h2>
          <div class="levelup"><table class="stats"><caption>${t('statsTitle')}</caption>${rows}</table>
          <div class="cards">${l.choices.map((c, i) => card(c, i, l.owned)).join('')}</div></div>
          <div class="muted">${l.choices.map((_, i) => i + 1).join(' · ')}</div>`;
        break;
      }
      case 'chest':
        // Les gains apparaissent l'un après l'autre (spec §4 ; la roulette d'aiguilles viendra avec le juice, phase 8).
        html = `<h2 class="banner">${t('chest')}</h2>
          <div class="cards">${data!.chest!.map((c, i) => `<div class="card reward${c.kind === 'passive' ? ' passive' : c.kind === 'evolution' ? ' evo' : ''}" style="animation-delay:${0.25 + i * 0.35}s">${cardBody(c, c.kind === 'passive' ? [{ id: c.id, level: c.level - 1 }] : [])}</div>`).join('')}</div>
          <div class="buttons">${btn('chestOk', t('chestOk'))}</div>`;
        break;
      case 'over': {
        const r = data!.summary!;
        html = `<h2 class="banner">${t(r.victory ? 'victory' : 'over')}</h2>
          <table><tr><td>${t('overTime')}</td><td>${clock(r.time)}</td></tr><tr><td>${t('overLevel')}</td><td>${r.level}</td></tr><tr><td>${t('overKills')}</td><td>${r.kills}</td></tr>${r.reaperKills ? `<tr><td>${t('overReapers')}</td><td>${r.reaperKills}</td></tr>` : ''}</table>
          <div class="buttons">${btn('restart', t('replay'))}${btn('quit', t('toTitle'))}</div>`;
        break;
      }
      case 'settings':
        html = `<h2 class="banner">${t('settings')}</h2>${tabbed([t('tabControls'), t('tabAudio'), t('tabGraphics'), ...(hasPad() ? [t('tabPad')] : [])], [
          `${check('haptics', t('haptics'))}
          ${seg('joystick', t('joystick'), JOYSTICKS, (j) => (j === 'floating' ? t('joystickFloating') : t('joystickFixed')))}
          ${range('deadZone', t('deadZone'))}`,
          `${range('sfxVolume', t('sfxVolume'))}
          ${range('musicVolume', t('musicVolume'))}`,
          `${seg('quality', t('quality'), QUALITIES, (q) => t(QUALITY_KEY[q]))}
          ${check('shake', t('shake'))}
          ${check('damageNumbers', t('damageNumbers'))}
          ${check('showFps', t('showFps'))}
          ${FULLSCREEN && `<div class="row"><span>${t('fullscreen')}</span><button type="button" class="bind" data-go="fullscreen">${t('fullscreenToggle')}</button></div>`}`,
          `<p class="hint">${t('padHint')}</p>
          ${PAD_ROWS.map(([key, label]) => `<div class="row"><span>${t(label)}</span><button type="button" class="bind" data-go="bind" data-key="${key}">${padLabel(key, this.pad.standard)}</button></div>`).join('')}
          <div class="row"><span></span><button type="button" class="bind" data-go="padreset">${t('padDefault')}</button></div>`,
        ].map((p) => `<div class="settings">${p}</div>`), this.tabs.settings)}<div class="buttons">${btn('title', t('back'))}</div>`;
        break;
    }
    this.root.className = `open${screen === 'pause' || screen === 'levelup' || screen === 'over' ? ' dim' : ''}`;
    this.root.innerHTML = `<div class="panel${screen === 'settings' ? ' scroll' : ''}">${html}</div>`;
    this.select(this.root.querySelector<HTMLElement>('.pane.on :is(button, input), button.card') ?? this.root.querySelector<HTMLElement>('.buttons button'));
  }

  // Affectation : le bouton affiche l'attente, la manette capte le prochain appui (ou axe), puis on sauvegarde.
  private bind(el: HTMLElement) {
    const key = el.dataset.key as keyof PadBindings;
    const axis = !Array.isArray(DEFAULT_PAD[key]);
    if (this.binding) this.binding.textContent = padLabel(this.binding.dataset.key as keyof PadBindings, this.pad.standard);
    this.binding = el;
    el.textContent = axis ? t('padPush') : t('padPress');
    this.pad.listen(axis, (code) => {
      if (this.binding !== el) return;
      this.binding = null;
      if (code !== null) {
        (settings.pad[key] as number | number[]) = axis ? code : [code];
        this.actions.settingsChanged();
      }
      el.textContent = padLabel(key, this.pad.standard);
    });
  }

  private onSetting(el: HTMLInputElement) {
    const key = el.dataset.setting as keyof Settings | undefined;
    if (!key) return;
    const target = settings as Record<string, unknown>;
    if (el.type === 'checkbox') target[key] = el.checked;
    else if (el.type === 'range') {
      target[key] = Number(el.value);
      const out = el.parentElement?.querySelector('output');
      if (out) out.textContent = pct(Number(el.value));
    } else target[key] = el.value;
    this.actions.settingsChanged();
  }
}

// Carte de level up : nom en banderole, badge NOUVEAU ou NIV. X, description courte, détail du niveau (spec §11).
function cardBody(c: Choice, owned: LevelUpData['owned']) {
  const [name, desc, badge] =
    c.kind === 'weapon' || c.kind === 'passive'
      ? [t(`${c.kind[0]}_${c.id}` as TextKey), t(`${c.kind[0]}_${c.id}_desc` as TextKey), c.level === 1 ? t('badgeNew') : `${t('badgeLevel')} ${c.level}`]
      : c.kind === 'evolution'
        ? [t(`evo_${c.id}` as TextKey), t(`evo_${c.id}_desc` as TextKey), t('badgeEvo')]
        : c.kind === 'heal'
          ? [t('c_heal'), t('c_heal_desc').replace('{n}', String(GAME.levelUp.heal)), '']
          : [t('c_gold'), t('c_gold_desc').replace('{n}', String(GAME.levelUp.gold)), ''];
  const lines = upgradeLines(c, owned);
  const detail = lines.length ? `<span class="card-up">${lines.join('<br>')}</span>` : '';
  return `<span class="card-name">${name}</span>${badge ? `<span class="badge">${badge}</span>` : ''}<span class="card-desc">${desc}</span>${detail}`;
}

function card(c: Choice, i: number, owned: LevelUpData['owned']) {
  const evo = completesEvolution(c, owned) ? `<span class="card-evo">${t('evoHint')}</span>` : '';
  return `<button type="button" class="card${c.kind === 'passive' ? ' passive' : ''}" data-go="choose" data-i="${i}"><span class="key">${i + 1}</span>${cardBody(c, owned)}${evo}</button>`;
}

const clock = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s) % 60).padStart(2, '0')}`;

const QUALITY_KEY: Record<string, TextKey> = { low: 'qualityLow', medium: 'qualityMedium', high: 'qualityHigh' };

// Réglages manette : un bouton par action ; pour le stick, on pousse vers la droite (X) ou vers le bas (Y).
const PAD_ROWS: [keyof PadBindings, TextKey][] = [
  ['ok', 'padOk'],
  ['back', 'padBack'],
  ['pause', 'padPause'],
  ['reroll', 'padReroll'],
  ['ban', 'padBan'],
  ['full', 'padFull'],
  ['moveX', 'padMoveX'],
  ['moveY', 'padMoveY'],
];
function padLabel(key: keyof PadBindings, standard: boolean) {
  const v = settings.pad[key];
  return Array.isArray(v) ? v.map((c) => codeLabel(c, false, standard)).join(' · ') : codeLabel(v, true, standard);
}

// Onglets : un bouton par onglet (LB / RB à la manette), seul le volet de l'onglet ouvert est affiché.
function tabbed(names: string[], panes: string[], open = 0) {
  const on = Math.min(open, names.length - 1);
  const key = (k: string) => (hasPad() ? `<span class="tabkey">${k}</span>` : '');
  return `<div class="tabs">${key('LB')}${names.map((n, i) => `<button type="button" class="tab${i === on ? ' on' : ''}" data-go="tab" data-tab="${i}">${n}</button>`).join('')}${key('RB')}</div>
    ${panes.map((p, i) => `<div class="pane${i === on ? ' on' : ''}">${p}</div>`).join('')}`;
}

const btn = (go: string, label: string) => `<button type="button" data-go="${go}">${label}</button>`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`); // pseudo venu du hub
// Navigateur (PC, Xbox) : bouton plein écran. Absent de l'appli Android, déjà en immersif.
const FULLSCREEN = document.fullscreenEnabled && !Capacitor.isNativePlatform() ? btn('fullscreen', t('fullscreen')) : '';
// Le navigateur ne signale une manette qu'après un premier appui sur l'un de ses boutons.
const hasPad = () => [...(navigator.getGamepads?.() ?? [])].some((g) => g?.connected);

// Le navigateur n'accepte le plein écran que sur un vrai clic ou une vraie touche (refus silencieux sinon).
export function toggleFullscreen() {
  const done = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
  done.catch(() => {});
}
const pct = (v: number) => `${Math.round(v * 100)}%`;

function check(key: keyof Settings, label: string) {
  return `<label class="row"><span>${label}</span><input type="checkbox" data-setting="${key}" ${settings[key] ? 'checked' : ''}></label>`;
}

function range(key: keyof typeof RANGES, label: string) {
  const [min, max, step] = RANGES[key];
  const v = settings[key];
  return `<label class="row"><span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${v}" data-setting="${key}"><output>${pct(v)}</output></label>`;
}

// Choix exclusif (boutons radio stylés en segments).
function seg(key: 'quality' | 'joystick', label: string, values: readonly string[], name: (v: string) => string) {
  return `<div class="row"><span id="${key}-label">${label}</span><div class="seg" role="radiogroup" aria-labelledby="${key}-label">${values
    .map((v) => `<label><input type="radio" name="${key}" data-setting="${key}" value="${v}" ${settings[key] === v ? 'checked' : ''}><span>${name(v)}</span></label>`)
    .join('')}</div></div>`;
}
