import { type Application, Container, Graphics, Text } from 'pixi.js';
import GAME from '../data/game.json';
import type { Game } from '../game/Game';
import { t } from '../i18n';
import type { TouchControls } from '../input/TouchControls';

const INK = 0x141414;
const style = (size: number, fill = INK) => ({ fontFamily: 'Georgia, serif', fontWeight: '700' as const, fontSize: size, fill });

// HUD en px écran : barre d'XP en haut (encre qui remplit la bande), niveau, chrono, kills ; joystick tactile ; debug.
// Les textes ne sont réécrits que s'ils changent (un Text recrée sa texture à chaque modification).
export class Hud {
  readonly root = new Container();
  private readonly bars = new Graphics();
  private readonly stick = new Graphics();
  private readonly level = new Text({ text: '', style: style(22) });
  private readonly clock = new Text({ text: '', style: style(40) });
  private readonly kills = new Text({ text: '', style: style(22) });
  private readonly debug = new Text({ text: '', style: style(16, 0x1f4e79) });

  constructor(private readonly app: Application) {
    this.clock.anchor.set(0.5, 0);
    this.kills.anchor.set(1, 0);
    this.root.addChild(this.bars, this.level, this.clock, this.kills, this.debug, this.stick);
    app.stage.addChild(this.root);
  }

  render(game: Game, controls: TouchControls, debug: string | null) {
    const w = this.app.screen.width;
    this.bars.clear();
    this.bars.rect(0, 0, w, 16).fill(0xf2e6cc).stroke({ color: INK, width: 3 });
    this.bars.rect(2, 2, (w - 4) * Math.min(1, game.xp / game.xpNext), 12).fill(0x1f4e79);
    set(this.level, `${t('hudLevel')} ${game.level}`);
    this.level.position.set(12, 22);
    const s = Math.floor(game.time);
    set(this.clock, `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`);
    this.clock.position.set(w / 2, 20);
    set(this.kills, `☠ ${game.kills}`);
    this.kills.position.set(w - 70, 22); // laisse la place au bouton pause
    this.debug.visible = debug !== null;
    if (debug !== null) {
      set(this.debug, debug);
      this.debug.position.set(12, 52);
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

  set visible(v: boolean) {
    this.root.visible = v;
  }
}

function set(txt: Text, s: string) {
  if (txt.text !== s) txt.text = s;
}
