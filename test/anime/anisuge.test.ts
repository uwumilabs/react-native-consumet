import { AniSuge } from '../../src/providers/anime/anisuge/anisuge';
import { SubOrDub } from '../../src/models';
import { expectMediaInfo, expectMediaSearch, expectServers, expectSources } from '../unit/helpers/media-contract';

jest.setTimeout(180000);

const anisuge = new AniSuge();
// Oshi no Ko's third season: eleven episodes, each with sub and dub servers.
const OSHI_NO_KO = 'oshi-no-ko-season-3-w4eee';
const FIRST_EPISODE = '8564$episode$129998';

test('search finds the title', async () => {
  const data = await anisuge.search('Oshi no Ko');

  expectMediaSearch(data);
  const first = data.results.find((result) => result.id === OSHI_NO_KO);
  expect(first).toBeDefined();
  expect(first!.title).toContain('Season 3');
  expect(first!.image).toMatch(/^https:\/\/cdn\.anipixcdn\.co\/thumbnail\/.+\.jpg$/);
  expect(first!.type).toBe('TV');
  expect(data.hasNextPage).toBe(false);
});

test('fetchAnimeInfo lists every episode', async () => {
  const info = await anisuge.fetchAnimeInfo(OSHI_NO_KO);

  expectMediaInfo(info);
  expect(info.title).toBeTruthy();
  expect(info.type).toBe('TV');
  expect(info.image).toMatch(/^https:\/\/cdn\.anipixcdn\.co\/thumbnail\/.+\.jpg$/);
  expect(info.description).toBeTruthy();
  expect(info.startDate).toEqual({ year: 2026, month: 1, day: 14 });
  expect(info.season).toBe('WINTER');
  expect(info.genres!.length).toBeGreaterThan(0);
  expect(info.studios).toContain('Doga Kobo');
  expect(info.malId).toBe('60058');
  expect(info.hasDub).toBe(true);

  expect(info.episodes).toHaveLength(11);
  expect(info.totalEpisodes).toBe(11);
  expect(info.episodes![0]!.id).toBe(FIRST_EPISODE);
  expect(info.episodes![0]!.number).toBe(1);
  expect(info.episodes![0]!.url).toBe(`https://anisuge.tv/anime/${OSHI_NO_KO}/ep-1`);
  expect(info.episodes!.map((episode) => episode.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
});

test('sub servers and sources play', async () => {
  const servers = await anisuge.fetchEpisodeServers(FIRST_EPISODE, SubOrDub.SUB);

  expectServers(servers);
  expect(servers.every((server) => server.isDub === false)).toBe(true);
  expect(servers.map((server) => server.name)).toContain('megaplay-vidstream-2');
  expect(servers.every((server) => /^https:\/\/(megaplay\.buzz|vidtube\.site)\/stream\//.test(server.url))).toBe(true);

  const sources = await anisuge.fetchEpisodeSources(FIRST_EPISODE, servers[0]!.name);
  expectSources(sources);
  expect(sources.sources.some((video) => video.isM3U8)).toBe(true);
  expect(sources.subtitles!.length).toBeGreaterThan(0);
});

test('dub servers are listed apart', async () => {
  const servers = await anisuge.fetchEpisodeServers(FIRST_EPISODE, SubOrDub.DUB);

  expectServers(servers);
  expect(servers.every((server) => server.isDub === true)).toBe(true);
  expect(servers.every((server) => server.url.includes('/dub'))).toBe(true);
});
