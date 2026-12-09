import * as Consumet from '../../src';

// Providers the user chose to keep exporting while they don't work, each with why. Every other
// exported provider must work (PROV-3); a parked one that works again comes off this list.
const PARKED: Record<string, string> = {
  'ANIME.ReAnime':
    "its streams don't play: enc-dec.app's FlixCloud playlists keep the AES key relative, so the library would have to serve them (src/providers/anime/reanime/reanime.md)",
};

describe('exported providers (PROV-3)', () => {
  it('are all marked as working, except those parked with a reason', () => {
    const groups = ['ANIME', 'MANGA', 'LIGHT_NOVELS', 'MOVIES'] as const;
    const exported: string[] = [];
    for (const group of groups) {
      for (const [name, value] of Object.entries((Consumet as any)[group])) {
        if (typeof value !== 'function' || name.startsWith('create')) continue;
        const key = `${group}.${name}`;
        exported.push(key);
        const provider = new (value as new () => { isWorking: boolean })();
        expect({ provider: key, isWorking: provider.isWorking }).toEqual({ provider: key, isWorking: !PARKED[key] });
      }
    }
    expect(Object.keys(PARKED).filter((key) => !exported.includes(key))).toEqual([]);
  });
});
