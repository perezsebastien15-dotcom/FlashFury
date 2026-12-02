import { describe, expect, it } from 'vitest';
import MAPS from '../src/data/maps.json';
import MUSIC from '../src/data/music.json';
import { parseBar, parseTrack, TRACK_IDS } from '../src/audio/music';

describe('musique', () => {
  it('lit une mesure : notes, tenues, silences', () => {
    const b = parseBar('0 - - . 7 . x . 12 . . . -3 - . .');
    expect(b[0]).toEqual([0, 3]);
    expect(b[1]).toBeNull();
    expect(b[4]).toEqual([7, 1]);
    expect(b[6]).toEqual([0, 1]);
    expect(b[12]).toEqual([-3, 2]);
    expect(() => parseBar('0 . .')).toThrow();
  });
  it('toutes les pistes se lisent, une par map plus titre et boss', () => {
    for (const t of Object.values(MUSIC.tracks)) expect(() => parseTrack(t)).not.toThrow();
    for (const id of [...Object.keys(MAPS), 'title', 'boss']) expect(TRACK_IDS).toContain(id);
  });
});
