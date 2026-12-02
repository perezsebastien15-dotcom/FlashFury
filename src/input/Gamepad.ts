import { type PadButtonAction, settings } from '../settings';

// Manette (Gamepad API), lue une fois par frame. Le jeu ne voit que des actions logiques (bits), chacune liée à des
// boutons ou axes réglables dans les Réglages (settings.pad) : les manettes non standard se configurent à la main.
export const ACT_OK = 0;
export const ACT_BACK = 1;
export const ACT_REROLL = 2;
export const ACT_BAN = 3;
export const ACT_PAUSE = 4;
export const ACT_FULL = 5;
export const ACT_UP = 6;
export const ACT_DOWN = 7;
export const ACT_LEFT = 8;
export const ACT_RIGHT = 9;
const BUTTON_ACTIONS: PadButtonAction[] = ['ok', 'back', 'reroll', 'ban', 'pause', 'full', 'up', 'down', 'left', 'right']; // ordre = bits ACT_*


const DPAD_STICK = 0.6; // inclinaison du stick gauche qui vaut un appui de croix
const PRESS = 0.5; // axe lié à un bouton : enfoncé au-delà
const CAPTURE_AXIS = 0.6; // déplacement d'un axe (depuis sa position au repos) qui compte pour l'affectation
const CAPTURE_TIMEOUT = 6000; // ms

// Ancien Edge (Xbox, WebView UWP) : coupe l'émulation souris de la manette. Sans effet ailleurs.
(navigator as { gamepadInputEmulation?: string }).gamepadInputEmulation = 'gamepad';

export class Pad {
  active = false; // manette utilisée depuis le dernier toucher d'écran : contrôles tactiles masqués
  lx = 0; // stick gauche, longueur ≤ 1 après zone morte (settings.deadZone)
  ly = 0;
  pressed = 0; // actions enfoncées à cette frame et pas à la précédente
  shoulder = 0; // menus, manette standard : -1 LB ou LT, +1 RB ou RT, appuyé à cette frame (onglets)
  standard = true; // disposition standard (noms de boutons connus)
  private down = 0;
  private rawDown = 0; // boutons physiques enfoncés à la frame précédente (affectation)
  private capture: { axis: boolean; done: (code: number | null) => void; base: number[] | null; until: number } | null = null;

  private chosen = -1; // index (Gamepad.index) de la manette suivie par le joueur 1

  constructor(private readonly slot = 0) {} // n-ième manette branchée (0 : la première)

  // Joueur 1 : la dernière manette dont on a pressé un bouton, sinon la première standard, sinon la première.
  // « La première branchée » ne suffit pas : une manette qui dort (téléphone resté appairé en manette Bluetooth, NeonPad)
  // prenait l'emplacement 0 et la vraie manette, en 1, n'était jamais lue.
  private gamepad(): Gamepad | null {
    const pads = [...(navigator.getGamepads?.() ?? [])].filter((g): g is Gamepad => !!g?.connected);
    if (this.slot) return pads[this.slot] ?? null;
    const used = pads.find((g) => g.index !== this.chosen && g.buttons.some((b) => b.pressed));
    if (used) {
      this.chosen = used.index;
      this.down = this.rawDown = 0; // l'appui qui fait changer de manette compte
    }
    return pads.find((g) => g.index === this.chosen) ?? pads.find((g) => g.mapping === 'standard') ?? pads[0] ?? null;
  }

  get capturing() {
    return this.capture !== null;
  }

  // Affectation : le prochain bouton pressé (ou axe poussé) est passé à done ; null si rien avant le délai.
  // axis : on attend un axe de stick (code signé), sinon un bouton (ou un axe poussé, vu comme un bouton).
  listen(axis: boolean, done: (code: number | null) => void) {
    this.capture = { axis, done, base: null, until: performance.now() + CAPTURE_TIMEOUT };
  }

  // Vibration de cette manette (si elle sait vibrer) : strong 0..1.
  rumble(ms: number, strong: number) {
    this.gamepad()?.vibrationActuator?.playEffect('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: Math.min(1, strong + 0.2) }).catch(() => {});
  }

  poll() {
    const p = this.gamepad();
    if (!p) {
      this.lx = this.ly = this.pressed = this.down = this.rawDown = this.shoulder = 0;
      return;
    }
    this.standard = p.mapping === 'standard';
    let raw = 0;
    for (let i = 0; i < p.buttons.length && i < 31; i++) if (p.buttons[i].pressed) raw |= 1 << i;
    const rawPressed = raw & ~this.rawDown;
    this.rawDown = raw;
    this.shoulder = this.standard && !this.capture ? +((rawPressed & 0xa0) !== 0) - +((rawPressed & 0x50) !== 0) : 0; // bits 4-7 : LB RB LT RT
    if (this.capture && this.captured(p, rawPressed)) return;

    const b = settings.pad;
    const isDown = (code: number) => (code < 100 ? (raw & (1 << code)) !== 0 : ((code & 1 ? -1 : 1) * (p.axes[(code - 100) >> 1] ?? 0)) > PRESS);
    let down = 0;
    BUTTON_ACTIONS.forEach((a, bit) => {
      if (b[a].some(isDown)) down |= 1 << bit;
    });
    const axis = (s: number) => Math.sign(s) * (p.axes[Math.abs(s) - 1] ?? 0);
    const ax = axis(b.moveX);
    const ay = axis(b.moveY);
    const k = deadZone(ax, ay, settings.deadZone);
    this.lx = ax * k;
    this.ly = ay * k;
    if (ay < -DPAD_STICK) down |= 1 << ACT_UP;
    if (ay > DPAD_STICK) down |= 1 << ACT_DOWN;
    if (ax < -DPAD_STICK) down |= 1 << ACT_LEFT;
    if (ax > DPAD_STICK) down |= 1 << ACT_RIGHT;
    this.pressed = this.capturing ? 0 : down & ~this.down;
    this.down = down;
    if (down || this.lx || this.ly) this.active = true;
  }

  // Affectation en cours : vrai quand elle se termine (la frame n'est pas jouée, rien ne fuit vers les menus).
  private captured(p: Gamepad, rawPressed: number) {
    const c = this.capture!;
    if (!c.base) {
      c.base = [...p.axes]; // position de repos des axes (une gâchette peut reposer à -1)
      return false;
    }
    let code: number | null = null;
    if (!c.axis && rawPressed) code = 31 - Math.clz32(rawPressed & -rawPressed);
    for (let i = 0; i < p.axes.length && code === null; i++) {
      const d = p.axes[i] - c.base[i];
      if (Math.abs(d) > CAPTURE_AXIS) code = c.axis ? Math.sign(d) * (i + 1) : 100 + 2 * i + (d < 0 ? 1 : 0);
    }
    if (code === null && performance.now() < c.until) return false;
    this.capture = null;
    this.pressed = 0;
    this.down = ~0; // ce qui est tenu pendant l'affectation ne déclenche rien à la frame suivante
    c.done(code);
    return true;
  }

  hit(action: number) {
    return (this.pressed & (1 << action)) !== 0;
  }

  held(action: number) {
    return (this.down & (1 << action)) !== 0 && this.down !== ~0;
  }
}

const STD_NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', '⧉', '≡', 'L3', 'R3', '↑', '↓', '←', '→'];

// Libellé d'un code de bouton ou d'axe, pour l'écran Réglages.
export function codeLabel(code: number, axis: boolean, standard: boolean) {
  if (axis) return `AXE ${Math.abs(code) - 1}${code < 0 ? ' ⇅' : ''}`;
  if (code >= 100) return `AXE ${(code - 100) >> 1}${code & 1 ? '−' : '+'}`;
  return standard && STD_NAMES[code] ? STD_NAMES[code] : `B${code}`;
}

// Facteur qui ramène (x, y) à une longueur ≤ 1, remise à l'échelle au-delà de la zone morte ; 0 dedans.
function deadZone(x = 0, y = 0, dead: number) {
  const len = Math.hypot(x, y);
  return len < dead ? 0 : Math.min(1, (len - dead) / (1 - dead)) / len;
}
