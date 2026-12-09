import { ReAnime } from '../../src/providers/anime/reanime/reanime';
import { SubOrDub } from '../../src/models';
import { expectMediaInfo, expectMediaSearch, expectServers, expectSources } from '../unit/helpers/media-contract';

jest.setTimeout(120000);

// Sources resolve but don't play yet (ReAnime is parked; see src/providers/anime/reanime/reanime.md).

const reanime = new ReAnime();
const FRIEREN = 'frieren-beyond-journey-s-end-yw2a3j';

test('search finds the title', async () => {
  const data = await reanime.search('Frieren');

  expectMediaSearch(data);
  expect(data.results.map((result) => result.id)).toContain(FRIEREN);
});

test.each([SubOrDub.SUB, SubOrDub.DUB])('fetchAnimeInfo, servers and sources play the first episode (%s)', async (audio) => {
  const info = await reanime.fetchAnimeInfo(FRIEREN);
  expectMediaInfo(info);

  const episodeId = info.episodes![0]!.id;
  expectServers(await reanime.fetchEpisodeServers(episodeId, audio));
  expectSources(await reanime.fetchEpisodeSources(episodeId, undefined, audio));
});
