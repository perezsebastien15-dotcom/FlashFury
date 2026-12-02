import { afterEach, describe, expect, it, vi } from 'vitest';
import { ACT_OK, Pad } from '../src/input/Gamepad';

// Manette factice : n boutons, ceux de `down` enfoncés.
const fake = (index: number, mapping: string, down: number[] = []) =>
  ({ index, connected: true, mapping, axes: [0, 0, 0, 0], buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: down.includes(i), value: +down.includes(i) })) }) as unknown as Gamepad;

describe('Pad : quelle manette suit le joueur 1', () => {
  afterEach(() => vi.unstubAllGlobals());
  const pads = (list: Gamepad[]) => vi.stubGlobal('navigator', { getGamepads: () => list });

  it("préfère la manette standard à une manette non standard qui dort en 0 (NeonPad + Xbox)", () => {
    const pad = new Pad();
    pads([fake(0, ''), fake(1, 'standard', [0])]);
    pad.poll();
    expect(pad.hit(ACT_OK)).toBe(true);
  });

  it('suit la dernière manette dont on a pressé un bouton', () => {
    const pad = new Pad();
    pads([fake(0, 'standard'), fake(1, 'standard', [0])]);
    pad.poll(); // la 1 appuie : elle est choisie
    pads([fake(0, 'standard', [0]), fake(1, 'standard')]);
    pad.poll(); // la 0 appuie : elle reprend la main
    expect(pad.hit(ACT_OK)).toBe(true);
    pads([fake(0, 'standard'), fake(1, 'standard')]);
    pad.poll();
    pads([fake(0, 'standard', [0]), fake(1, 'standard')]);
    pad.poll();
    expect(pad.hit(ACT_OK)).toBe(true);
  });
});
