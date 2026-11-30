import { describe, expect, it } from 'vitest';
import { DEFAULT_PAD, DEFAULT_SETTINGS } from '../src/settings';
import { parseSave, SAVE_VERSION } from '../src/storage/schema';

const save = (settings: unknown) => JSON.stringify({ version: SAVE_VERSION, settings });

describe('lecture de la sauvegarde', () => {
  it('absente, corrompue ou d’une autre version : réglages par défaut', () => {
    for (const raw of [null, '{', '[]', JSON.stringify({ version: 99, settings: { shake: false } })]) expect(parseSave(raw).settings).toEqual(DEFAULT_SETTINGS);
  });

  it('garde les valeurs valides, jette les autres, borne les curseurs', () => {
    const s = parseSave(save({ shake: false, quality: 'ultra', joystick: 'fixed', sfxVolume: 3, deadZone: 'x', inconnu: 1 })).settings;
    expect(s.shake).toBe(false);
    expect(s.quality).toBe(DEFAULT_SETTINGS.quality);
    expect(s.joystick).toBe('fixed');
    expect(s.sfxVolume).toBe(1);
    expect(s.deadZone).toBe(DEFAULT_SETTINGS.deadZone);
    expect('inconnu' in s).toBe(false);
  });

  it('affectations manette : entrée par entrée', () => {
    const s = parseSave(save({ pad: { ok: [4], back: [999], moveX: -3, moveY: 0 } })).settings;
    expect(s.pad.ok).toEqual([4]);
    expect(s.pad.back).toEqual(DEFAULT_PAD.back);
    expect(s.pad.moveX).toBe(-3);
    expect(s.pad.moveY).toBe(DEFAULT_PAD.moveY);
  });
});
