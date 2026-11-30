import GAME from '../data/game.json';
import type { Input } from '../game/Game';
import { settings } from '../settings';
import { ACT_DOWN, ACT_LEFT, ACT_RIGHT, ACT_UP, type Pad } from './Gamepad';

const J = GAME.joystick;

// Seul endroit où le jeu lit les périphériques de déplacement (comme NeonRift) : remplit un Input.
// Tactile / souris : joystick flottant (là où le doigt se pose) ou fixe (en bas à gauche), selon les Réglages.
// Clavier : ZQSD / WASD (codes physiques) ou flèches. Manette : stick gauche ou croix.
export class TouchControls {
  // Joystick en px écran. id = -1 : pas de doigt posé.
  readonly stick = { id: -1, ox: 0, oy: 0, x: 0, y: 0 };
  private readonly keys = new Set<string>();

  constructor(el: HTMLElement, private readonly pad: Pad) {
    el.addEventListener('pointerdown', (e) => {
      // Un nouveau doigt reprend toujours le joystick : un doigt « perdu » (pointerup jamais reçu) ne le bloque pas.
      const s = this.stick;
      s.id = e.pointerId;
      const o = this.origin();
      s.ox = o?.x ?? e.clientX;
      s.oy = o?.y ?? e.clientY;
      s.x = e.clientX;
      s.y = e.clientY;
    });
    window.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.stick.id) return;
      this.stick.x = e.clientX;
      this.stick.y = e.clientY;
    });
    const release = (e: PointerEvent) => {
      if (e.pointerId === this.stick.id) this.stick.id = -1;
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    // Bloque les gestes natifs (appui long, menu) : les Pointer Events continuent d'arriver.
    el.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => this.keys.add(e.code));
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.reset());
  }

  // Joystick fixe : centre en bas à gauche ; flottant : null (là où le doigt se pose).
  origin() {
    return settings.joystick === 'fixed' ? { x: J.fixedX, y: window.innerHeight - J.fixedFromBottom } : null;
  }

  // Doigts et touches perdus (arrière-plan, nouvelle partie).
  reset() {
    this.stick.id = -1;
    this.keys.clear();
  }

  read(out: Input) {
    const s = this.stick;
    const k = this.keys;
    const p = this.pad;
    let x = 0;
    let y = 0;
    if (s.id !== -1) {
      // Zone morte 10 %, vitesse proportionnelle jusqu'à 60 % d'inclinaison, pleine au-delà (spec §3).
      const dx = s.x - s.ox;
      const dy = s.y - s.oy;
      const len = Math.hypot(dx, dy) / J.radius;
      const speed = len < J.dead ? 0 : Math.min(1, (len - J.dead) / (J.full - J.dead));
      if (speed) {
        x = (dx / (len * J.radius)) * speed;
        y = (dy / (len * J.radius)) * speed;
      }
    } else if (p.lx || p.ly) {
      x = p.lx;
      y = p.ly;
    } else {
      x = +(k.has('KeyD') || k.has('ArrowRight') || p.held(ACT_RIGHT)) - +(k.has('KeyA') || k.has('ArrowLeft') || p.held(ACT_LEFT));
      y = +(k.has('KeyS') || k.has('ArrowDown') || p.held(ACT_DOWN)) - +(k.has('KeyW') || k.has('ArrowUp') || p.held(ACT_UP));
    }
    const len = Math.hypot(x, y);
    out.moveX = len > 1 ? x / len : x;
    out.moveY = len > 1 ? y / len : y;
  }
}
