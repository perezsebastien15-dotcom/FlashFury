import { type Application, Container, Graphics, Sprite, Text, type Texture } from 'pixi.js';
import GAME from '../data/game.json';
import { ENEMY_IDS, type Game } from '../game/Game';
import { runDoublons } from '../game/meta';
import { gearSprite, isEvolution } from '../game/stats';
import { t, type TextKey } from '../i18n';
import type { TouchControls } from '../input/TouchControls';

const INK = 0x141414;
const CELL = 38; // côté d'une case d'inventaire, px écran
const style = (size: number, fill = INK) => ({ fontFamily: 'Georgia, serif', fontWeight: '700' as const, fontSize: size, fill });

// HUD en px écran : barre d'XP en haut (encre qui remplit la bande), PV dessous, niveau, chrono, kills ; joystick tactile ; debug.
// Les textes ne sont réécrits que s'ils changent (un Text recrée sa texture à chaque modification).
export class Hud {
  readonly root = new Container();
  private readonly bars = new Graphics();
  private readonly stick = new Graphics();
  private readonly level = new Text({ text: '', style: style(22) });
  private readonly clock = new Text({ text: '', style: style(40) });
  private readonly kills = new Text({ text: '', style: style(22) });
  private readonly debug = new Text({ text: '', style: style(16, 0x1f4e79) });
  // Boss : banderole en haut avec son nom et sa barre de PV (spec §8).
  private readonly bossBar = new Graphics();
  private readonly bossName = new Text({ text: '', style: style(18, 0xf2e6cc) });
  // Inventaire 6 armes + 6 passifs (spec §11) : cases préallouées, redessinées quand il change.
  private readonly inv = new Container();
  private readonly invBox = new Graphics();
  private readonly icons: Sprite[] = [];
  private readonly labels: Text[] = [];
  private invVersion = -1;

  constructor(private readonly app: Application, private readonly tex: Record<string, Texture>) {
    this.clock.anchor.set(0.5, 0);
    this.kills.anchor.set(1, 0);
    this.bossName.anchor.set(0.5);
    this.inv.addChild(this.invBox);
    for (let i = 0; i < GAME.levelUp.weaponSlots + GAME.levelUp.passiveSlots; i++) {
      const icon = new Sprite();
      icon.anchor.set(0.5);
      const label = new Text({ text: '', style: style(14) });
      label.anchor.set(0.5);
      this.icons.push(icon);
      this.labels.push(label);
      this.inv.addChild(icon, label);
    }
    this.root.addChild(this.bars, this.level, this.clock, this.kills, this.bossBar, this.bossName, this.inv, this.debug, this.stick);
    app.stage.addChild(this.root);
  }

  render(game: Game, controls: TouchControls, debug: string | null) {
    const w = this.app.screen.width;
    // Barre d'XP en banderole (spec §11) : bouts fourchus, l'encre la remplit de gauche à droite.
    const b = this.bars;
    b.clear();
    const [x0, x1, y0, bh] = [26, w - 26, 3, 16];
    b.poly([x0 - 22, y0, x0, y0, x0, y0 + bh, x0 - 22, y0 + bh, x0 - 12, y0 + bh / 2]).poly([x1 + 22, y0, x1, y0, x1, y0 + bh, x1 + 22, y0 + bh, x1 + 12, y0 + bh / 2]).fill(0x9a0c23).stroke({ color: INK, width: 3 });
    b.rect(x0, y0, x1 - x0, bh).fill(0xf2e6cc).stroke({ color: INK, width: 3 });
    b.rect(x0 + 2, y0 + 2, (x1 - x0 - 4) * Math.min(1, game.xp / game.xpNext), bh - 4).fill(INK);
    // PV juste sous l'XP, arrêtés avant le bouton pause.
    const [hx1, hy] = [w - 80, y0 + bh + 4];
    b.rect(x0, hy, hx1 - x0, 10).fill(0xf2e6cc).stroke({ color: INK, width: 3 });
    b.rect(x0 + 2, hy + 2, (hx1 - x0 - 4) * Math.min(1, Math.max(0, game.player.hp / game.player.maxHp)), 6).fill(0xc8102e);
    set(this.level, `${t('hudLevel')} ${game.level}`);
    this.level.position.set(12, 38);
    const s = Math.floor(game.time);
    set(this.clock, `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`);
    this.clock.position.set(w / 2, 36);
    // Doublons que le run rapporterait maintenant (pièces + temps + kills, × cupidité) : le compteur vit.
    set(this.kills, `☠ ${game.kills}   ● ${runDoublons({ gold: game.gold, time: game.time, kills: game.kills, greed: game.stats.greed })}`);
    this.kills.position.set(w - 70, 38); // laisse la place au bouton pause
    this.drawBoss(game, w);
    this.inv.position.set(12, 68);
    if (game.inventoryVersion !== this.invVersion) this.drawInventory(game);
    this.debug.visible = debug !== null;
    if (debug !== null) {
      set(this.debug, debug);
      this.debug.position.set(12, 68 + 2 * CELL + 8);
    }
    // Joystick : socle + pouce, là où le doigt s'est posé (ou à sa place fixe).
    this.stick.clear();
    const st = controls.stick;
    const o = controls.origin();
    if (st.id === -1 && !o) return;
    const ox = st.id !== -1 ? st.ox : o!.x;
    const oy = st.id !== -1 ? st.oy : o!.y;
    const r = GAME.joystick.radius;
    let dx = st.id !== -1 ? st.x - ox : 0;
    let dy = st.id !== -1 ? st.y - oy : 0;
    const len = Math.hypot(dx, dy);
    if (len > r) {
      dx *= r / len;
      dy *= r / len;
    }
    this.stick.circle(ox, oy, r).fill({ color: INK, alpha: 0.08 }).stroke({ color: INK, width: 3, alpha: 0.5 });
    this.stick.circle(ox + dx, oy + dy, r * 0.42).fill({ color: 0xc8102e, alpha: 0.6 }).stroke({ color: INK, width: 3, alpha: 0.7 });
  }

  private drawBoss(game: Game, w: number) {
    const i = game.bossIndex();
    const b = this.bossBar;
    b.clear();
    this.bossName.visible = i >= 0;
    if (i < 0) return;
    const e = game.enemies.f;
    const bw = Math.min(520, w * 0.5);
    const [x, y] = [(w - bw) / 2, 82];
    // Banderole rouge à bouts fourchus, barre de PV dessous.
    b.poly([x - 22, y, x, y, x, y + 26, x - 22, y + 26, x - 12, y + 13]).poly([x + bw + 22, y, x + bw, y, x + bw, y + 26, x + bw + 22, y + 26, x + bw + 12, y + 13]).fill(0x9a0c23).stroke({ color: INK, width: 3 });
    b.rect(x, y, bw, 26).fill(0xc8102e).stroke({ color: INK, width: 3 });
    b.rect(x, y + 30, bw, 12).fill(0xf2e6cc).stroke({ color: INK, width: 3 });
    b.rect(x + 2, y + 32, (bw - 4) * Math.max(0, e.hp[i] / e.hpMax[i]), 8).fill(0xc8102e);
    set(this.bossName, t(`e_${ENEMY_IDS[e.type[i]]}` as TextKey));
    this.bossName.position.set(w / 2, y + 13);
  }

  // Arme ou passif : son icône et son niveau (★ pour une évolution).
  private drawInventory(game: Game) {
    this.invVersion = game.inventoryVersion;
    const b = this.invBox;
    b.clear();
    const ws = GAME.levelUp.weaponSlots;
    for (let i = 0; i < this.icons.length; i++) {
      const passive = i >= ws;
      const x = (passive ? i - ws : i) * CELL;
      const y = passive ? CELL : 0;
      b.rect(x, y, CELL - 3, CELL - 3).fill({ color: 0xf2e6cc, alpha: 0.85 }).stroke({ color: INK, width: 2 });
      const w = passive ? undefined : game.weapons[i];
      const p = passive ? game.passives[i - ws] : undefined;
      const icon = this.icons[i];
      const key = w ? gearSprite(w.id) : p ? `pas_${p.id}` : '';
      icon.visible = !!this.tex[key];
      if (icon.visible) {
        icon.texture = this.tex[key];
        icon.scale.set(Math.min(1, (CELL - 10) / Math.max(icon.texture.width, icon.texture.height)));
        icon.position.set(x + (CELL - 3) / 2, y + (CELL - 3) / 2 - 3);
      }
      const label = this.labels[i];
      set(label, w ? (isEvolution(w.id) ? t('evoMark') : String(w.level)) : p ? String(p.level) : '');
      label.position.set(x + (CELL - 3) / 2, y + CELL - 11);
    }
  }

  set visible(v: boolean) {
    this.root.visible = v;
  }
}

function set(txt: Text, s: string) {
  if (txt.text !== s) txt.text = s;
}
