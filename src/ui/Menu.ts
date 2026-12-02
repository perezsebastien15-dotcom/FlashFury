import { Capacitor } from '@capacitor/core';
import { codeLabel, type Pad } from '../input/Gamepad';
import CHARACTERS from '../data/characters.json';
import ENEMIES from '../data/enemies.json';
import GAME from '../data/game.json';
import MAPS from '../data/maps.json';
import PASSIVES from '../data/passives.json';
import SHOP from '../data/shop.json';
import type { Choice } from '../game/levelup';
import { completesEvolution } from '../game/evolutions';
import { ACHIEVEMENT_IDS, ACHIEVEMENTS, buy, canBuy, isUnlocked, lockedBy, refund, SHOP_IDS, type ShopId, shopPrice } from '../game/meta';
import { EVOLUTION_IDS, EVOLUTIONS, gearSprite, isEvolution, type PlayerStats, WEAPON_IDS } from '../game/stats';
import { fmtStat, statRows, upgradeLines } from './describe';
import { t, type TextKey } from '../i18n';
import { clonePad, DEFAULT_PAD, JOYSTICKS, type PadBindings, QUALITIES, RANGES, type Settings, settings } from '../settings';
import { account } from '../storage/hub';
import { meta } from '../storage/save';
import { nearest } from './spatial';
import './ui.css';

export type Screen = 'title' | 'help' | 'settings' | 'pause' | 'levelup' | 'chest' | 'over' | 'characters' | 'maps' | 'shop' | 'achievements' | 'book';

export interface RunSummary {
  time: number; // s
  level: number;
  kills: number;
  victory: boolean; // a tenu jusqu'à la Faucheuse
  reaperKills: number;
  doublons: number; // gagnés pendant le run
  weapons: { id: string; damage: number }[]; // dégâts par arme, du plus fort au plus faible
  unlocked: string[]; // succès obtenus
}

// Ce que l'écran de level up montre : les choix, et l'état du joueur pour le panneau et les cartes.
export interface LevelUpData {
  choices: Choice[];
  stats: PlayerStats;
  player: { maxHp: number; magnet: number };
  owned: { id: string; level: number }[]; // armes et passifs possédés
  rerolls: number;
  banishes: number;
  skips: number;
}

export interface MenuActions {
  start(character: string, map: string): void;
  pause(): void;
  resume(): void;
  restart(): void;
  quit(): void; // retour au titre
  settingsChanged(): void;
  choose(i: number): void; // level up : carte choisie
  chestDone(): void; // coffre : on reprend le run
  reroll(): void; // level up : nouveaux choix
  banish(i: number): void; // level up : carte bannie du run
  skip(): void; // level up : passer
  metaChanged(): void; // achat ou remboursement à sauvegarder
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
  private character = 'marin'; // perso choisi, en attente de la map
  private banning = false; // level up : le prochain choix bannit au lieu de prendre

  // icon : image (data URL) d'un sprite de l'atlas, pour le Book et les choix de perso.
  constructor(private readonly actions: MenuActions, private readonly pad: Pad, private readonly icon: (key: string) => string = () => '') {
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
      if (action === 'play') this.show('characters');
      else if (action === 'pickChar') {
        this.character = target.dataset.id!;
        this.show('maps');
      } else if (action === 'pickMap') actions.start(this.character, target.dataset.id!);
      else if (action === 'buy') {
        if (buy(meta, target.dataset.id as ShopId)) actions.metaChanged();
        this.redraw();
      } else if (action === 'refund') {
        refund(meta);
        actions.metaChanged();
        this.redraw();
      } else if (action === 'reroll') actions.reroll();
      else if (action === 'skip') actions.skip();
      else if (action === 'banish') {
        this.banning = !this.banning;
        this.root.classList.toggle('banning', this.banning);
      } else if (action === 'info') this.info(target);
      else if (action === 'noop') return;
      else if (action === 'resume') actions.resume();
      else if (action === 'restart') actions.restart();
      else if (action === 'quit') actions.quit();
      else if (action === 'fullscreen') toggleFullscreen();
      else if (action === 'tab') this.openTab(Number(target.dataset.tab));
      else if (action === 'choose') {
        const i = Number(target.dataset.i);
        if (this.banning) actions.banish(i);
        else actions.choose(i);
      }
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
      if (this.screen === 'levelup' && i >= 0 && i < this.root.querySelectorAll('.card').length) (this.root.querySelectorAll<HTMLElement>('.card')[i]).click();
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

  // Grimoire : la vignette touchée (ou validée à la manette) décrit l'objet sous la grille. Pas encore rencontré : rien.
  private info(el: HTMLElement) {
    const box = this.root.querySelector('.book-info');
    if (!box) return;
    this.root.querySelectorAll('.item.on').forEach((e) => e.classList.remove('on'));
    el.classList.add('on');
    const key = el.dataset.key!;
    box.innerHTML = meta.book.includes(key) ? bookText(key) : t('unknown');
  }

  // Level up, Y de la manette : comme le bouton Bannir.
  toggleBan() {
    this.root.querySelector<HTMLElement>('[data-go="banish"]')?.click();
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

  // Redessine l'écran en gardant la sélection (boutique après un achat).
  private redraw() {
    const go = this.sel?.dataset.go;
    const id = this.sel?.dataset.id;
    this.show(this.screen!);
    const again = [...this.root.querySelectorAll<HTMLElement>('[data-go]')].find((e) => e.dataset.go === go && e.dataset.id === id && !(e as HTMLButtonElement).disabled);
    if (again) this.select(again);
  }

  show(screen: Screen, data?: { levelUp?: LevelUpData; chest?: Choice[]; summary?: RunSummary }) {
    this.screen = screen;
    this.banning = false;
    let html = '';
    switch (screen) {
      case 'title':
        html = `<h1 class="banner">${t('title')}</h1>
          <div class="muted">${account.pseudo ? t('connectedAs') + esc(account.pseudo) : t('guest')} · ${t('doublons')} : ${meta.doublons}</div>
          <div class="buttons">${btn('play', t('play'))}${btn('shop', t('shop'))}${btn('book', t('book'))}${btn('achievements', t('achievements'))}${btn('settings', t('settings'))}${btn('help', t('help'))}</div>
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
          <div class="muted">${l.choices.map((_, i) => i + 1).join(' · ')}<span class="ban-hint"> · ${t('banishHint')}</span></div>
          <div class="buttons">${l.rerolls ? btn('reroll', `${t('reroll')} (${l.rerolls})`) : ''}${l.banishes ? btn('banish', `${t('banish')} (${l.banishes})`) : ''}${l.skips ? btn('skip', `${t('skip')} (${l.skips})`) : ''}</div>`;
        break;
      }
      case 'chest':
        // Les gains apparaissent l'un après l'autre (spec §4 ; la roulette d'aiguilles viendra avec le juice, phase 8).
        // Roulette tattoo (spec §4) : les aiguilles tournent, puis les gains apparaissent l'un après l'autre.
        html = `<h2 class="banner">${t('chest')}</h2><div class="roulette">${Array.from({ length: 8 }, (_, k) => `<img src="${this.icon('needle')}" alt="" style="transform:rotate(${k * 45}deg) translateX(34px)">`).join('')}</div>
          <div class="cards">${data!.chest!.map((c, i) => `<div class="card reward${c.kind === 'passive' ? ' passive' : c.kind === 'evolution' ? ' evo' : ''}" style="animation-delay:${1.1 + i * 0.35}s">${cardBody(c, c.kind === 'passive' ? [{ id: c.id, level: c.level - 1 }] : [])}</div>`).join('')}</div>
          <div class="buttons">${btn('chestOk', t('chestOk'))}</div>`;
        break;
      case 'over': {
        const r = data!.summary!;
        html = `<h2 class="banner">${t(r.victory ? 'victory' : 'over')}</h2>
          <table><tr><td>${t('overTime')}</td><td>${clock(r.time)}</td></tr><tr><td>${t('overLevel')}</td><td>${r.level}</td></tr><tr><td>${t('overKills')}</td><td>${r.kills}</td></tr>${r.reaperKills ? `<tr><td>${t('overReapers')}</td><td>${r.reaperKills}</td></tr>` : ''}<tr><td>${t('overDoublons')}</td><td>${r.doublons}</td></tr></table>
          ${r.weapons.length ? `<table class="dmg"><caption>${t('overDamage')}</caption>${r.weapons.map((w) => `<tr><td>${img(this.icon(gearSprite(w.id as never)), true)}</td><td>${t((isEvolution(w.id) ? `evo_${w.id}` : `w_${w.id}`) as TextKey)}</td><td>${Math.round(w.damage).toLocaleString('fr-FR')}</td></tr>`).join('')}</table>` : ''}
          ${r.unlocked.length ? `<p><b>${t('overUnlocked')}</b><br>${r.unlocked.map((a) => `${t(`a_${a}` as TextKey)} — ${rewardText(a)}`).join('<br>')}</p>` : ''}
          <div class="buttons">${btn('restart', t('replay'))}${btn('quit', t('toTitle'))}</div>`;
        break;
      }
      case 'characters':
        html = `<h2 class="banner">${t('chooseCharacter')}</h2>
          <div class="cards">${CHARACTER_IDS.map((id) => {
            const c = CHARACTERS[id];
            const ok = isUnlocked(meta, 'character', id);
            return `<button type="button" class="card pick${ok ? '' : ' locked'}" data-go="pickChar" data-id="${id}"${ok ? '' : ' disabled'}>
              <span class="card-name">${t(`ch_${id}` as TextKey)}</span>${img(this.icon(`char:${id}`), ok)}
              <span class="card-desc">${t(`ch_${id}_desc` as TextKey)}</span><span class="card-up">${t(`w_${c.weapon}` as TextKey)}</span>
              ${ok ? '' : `<span class="card-lock">${t('unlockBy')}${t(`a_${lockedBy('character', id)}` as TextKey)}</span>`}</button>`;
          }).join('')}</div><div class="buttons">${btn('title', t('back'))}</div>`;
        break;
      case 'maps':
        html = `<h2 class="banner">${t('chooseMap')}</h2>
          <div class="cards">${MAP_IDS.map((id) => {
            const ok = isUnlocked(meta, 'map', id);
            return `<button type="button" class="card pick${ok ? '' : ' locked'}" data-go="pickMap" data-id="${id}"${ok ? '' : ' disabled'}>
              <span class="card-name">${t(`m_${id}` as TextKey)}</span><span class="card-desc">${t(`m_${id}_desc` as TextKey)}</span>
              ${meta.best[id] ? `<span class="card-up">${t('bestTime')}${clock(meta.best[id])}</span>` : ''}
              ${ok ? '' : `<span class="card-lock">${t('unlockBy')}${t(`a_${lockedBy('map', id)}` as TextKey)}</span>`}</button>`;
          }).join('')}</div><div class="buttons">${btn('play', t('back'))}</div>`;
        break;
      case 'shop':
        html = `<h2 class="banner">${t('shop')}</h2><div class="muted">${t('doublons')} : ${meta.doublons}</div>
          <div class="grid">${SHOP_IDS.map((id) => {
            const it = SHOP[id];
            const r = meta.shop[id] ?? 0;
            const lock = lockedBy('shop', id);
            const state = !isUnlocked(meta, 'shop', id) ? `<span class="card-lock">${t('unlockBy')}${t(`a_${lock}` as TextKey)}</span>` : r >= it.ranks ? `<span class="badge">${t('maxed')}</span>` : `<span class="price">${shopPrice(id, r)} ●</span>`;
            return `<button type="button" class="item" data-go="buy" data-id="${id}"${canBuy(meta, id) ? '' : ' disabled'}>
              <b>${t(`s_${id}` as TextKey)}</b><span class="pips">${'●'.repeat(r)}${'○'.repeat(it.ranks - r)}</span>
              <span>${t(`ps_${it.stat}` as TextKey)} ${fmtStat(it.stat as keyof PlayerStats, it.stat in ADD ? it.value : 1 + it.value)}</span>${state}</button>`;
          }).join('')}</div>
          <p class="muted">${t('shopHint')}</p><div class="buttons">${btn('refund', t('refund'))}${btn('title', t('back'))}</div>`;
        break;
      case 'achievements':
        html = `<h2 class="banner">${t('achievements')}</h2><div class="muted">${meta.achievements.length} / ${ACHIEVEMENT_IDS.length}</div>
          <div class="grid">${ACHIEVEMENT_IDS.map((a) => `<button type="button" class="item${meta.achievements.includes(a) ? ' done' : ''}" data-go="noop">
            <b>${meta.achievements.includes(a) ? '★ ' : ''}${t(`a_${a}` as TextKey)}</b><span>${rewardText(a)}</span></button>`).join('')}</div>
          <div class="buttons">${btn('title', t('back'))}</div>`;
        break;
      case 'book': {
        const seen = new Set(meta.book);
        const entry = (key: string, name: string, sprite: string) => {
          const ok = seen.has(key);
          return `<button type="button" class="item flash" data-go="info" data-key="${key}">${sprite ? img(this.icon(sprite), ok) : `<span class="ico letters">${ok ? initials(name) : '?'}</span>`}<span>${ok ? name : t('unknown')}</span></button>`;
        };
        const pane = (keys: [string, string, string][]) => `<div class="muted">${t('bookCount').replace('{n}', String(keys.filter(([k]) => seen.has(k)).length)).replace('{m}', String(keys.length))}</div>
          <div class="grid book">${keys.map(([k, n, sp]) => entry(k, n, sp)).join('')}</div>`;
        const enemies = ENEMY_IDS.filter((id) => ENEMY_MOVE[id] !== 'boss');
        html = `<h2 class="banner">${t('book')}</h2>${tabbed([t('bookWeapons'), t('bookPassives'), t('bookEnemies'), t('bookBosses')], [
          pane([...WEAPON_IDS.map((id): [string, string, string] => [`w:${id}`, t(`w_${id}` as TextKey), gearSprite(id)]), ...EVOLUTION_IDS.map((id): [string, string, string] => [`w:${id}`, t(`evo_${id}` as TextKey), gearSprite(id)])]),
          pane(PASSIVE_IDS.map((id) => [`p:${id}`, t(`p_${id}` as TextKey), `pas_${id}`])),
          pane(enemies.map((id) => [`e:${id}`, t(`e_${id}` as TextKey), ENEMIES[id].sprite])),
          pane(ENEMY_IDS.filter((id) => ENEMY_MOVE[id] === 'boss').map((id) => [`e:${id}`, t(`e_${id}` as TextKey), ENEMIES[id].sprite])),
        ], this.tabs.book)}<p class="book-info" aria-live="polite">${t('bookTap')}</p><div class="buttons">${btn('title', t('back'))}</div>`;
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
    this.root.innerHTML = `<div class="panel${screen === 'settings' || screen === 'shop' || screen === 'achievements' || screen === 'book' ? ' scroll' : ''}">${html}</div>`;
    this.select(this.root.querySelector<HTMLElement>('.pane.on :is(button, input), button.card:not(:disabled), button.item:not(:disabled)') ?? this.root.querySelector<HTMLElement>('.buttons button'));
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

const CHARACTER_IDS = Object.keys(CHARACTERS) as (keyof typeof CHARACTERS)[];
const MAP_IDS = Object.keys(MAPS) as (keyof typeof MAPS)[];
const PASSIVE_IDS = Object.keys(PASSIVES);
const ENEMY_IDS = Object.keys(ENEMIES) as (keyof typeof ENEMIES)[];
const ENEMY_MOVE = Object.fromEntries(ENEMY_IDS.map((id) => [id, ENEMIES[id].move])) as Record<string, string>;
// Bonus de boutique ajoutés tels quels (le reste est un multiplicateur affiché en %).
const ADD: Record<string, true> = { armor: true, recovery: true, rerolls: true, banishes: true, skips: true, revival: true, crit: true };

// Récompense d'un succès, en clair.
function rewardText(a: string) {
  const u = ACHIEVEMENTS[a as keyof typeof ACHIEVEMENTS].unlock;
  if (!u) return t('rewardNone');
  const [kind, id] = Object.entries(u)[0];
  const key = kind === 'character' ? `ch_${id}` : kind === 'map' ? `m_${id}` : kind === 'weapon' ? `w_${id}` : `s_${id}`;
  return t('reward') + t(key as TextKey);
}

// Sprite de l'atlas en image ; pas encore rencontré / verrouillé : silhouette noire (spec §10).
const img = (src: string, ok: boolean) => (src ? `<img class="ico${ok ? '' : ' shadow'}" src="${src}" alt="">` : '');
const initials = (name: string) => name.split(/\s+/).map((m) => m[0]).join('').slice(0, 2).toUpperCase();

// Texte d'une entrée du Grimoire (clé w:/p:/e: comme dans meta.book) : nom, description, et pour une évolution sa
// recette ; les ennemis n'ont pas de texte, on montre leurs chiffres.
function bookText(key: string) {
  const [kind, id] = key.split(':');
  if (kind === 'e') {
    const e = ENEMIES[id as keyof typeof ENEMIES];
    return `<b>${t(`e_${id}` as TextKey)}</b><br>${t('bookStats').replace('{hp}', String(e.hp)).replace('{speed}', String(e.speed)).replace('{damage}', String(e.damage))}`;
  }
  if (kind === 'p') return `<b>${t(`p_${id}` as TextKey)}</b><br>${t(`p_${id}_desc` as TextKey)}`;
  if (isEvolution(id)) {
    const evo = EVOLUTIONS[id];
    return `<b>${t(`evo_${id}` as TextKey)}</b><br>${t(`evo_${id}_desc` as TextKey)}<br><span class="muted">${t('bookRecipe').replace('{w}', t(`w_${evo.weapon}` as TextKey)).replace('{p}', t(`p_${evo.passive}` as TextKey))}</span>`;
  }
  return `<b>${t(`w_${id}` as TextKey)}</b><br>${t(`w_${id}_desc` as TextKey)}`;
}
