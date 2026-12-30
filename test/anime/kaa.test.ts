import { Kaa } from '../../src/providers/anime/kaa/kaa';
import { SubOrDub } from '../../src/models';
import { expectMediaInfo, expectMediaSearch, expectServers, expectSources } from '../unit/helpers/media-contract';

jest.setTimeout(120000);

const kaa = new Kaa();
const OSHI_NO_KO = 'oshi-no-ko-38b7';

test('search finds the title', async () => {
  const data = await kaa.search('Oshi no Ko');

  expectMediaSearch(data);
  expect(data.results.map((result) => result.id)).toContain(OSHI_NO_KO);
  // The site decorates titles with quotes ("Oshi no Ko"), which the provider strips.
  const first = data.results.find((result) => result.id === OSHI_NO_KO)!;
  expect(first.title).toBe('Oshi no Ko');
});

test('fetchAnimeInfo lists every episode', async () => {
  const info = await kaa.fetchAnimeInfo(OSHI_NO_KO);
  expectMediaInfo(info);
  expect(info.title).toBe('Oshi no Ko');
  expect(info.episodes!.length).toBeGreaterThan(0);
  expect(info.episodes).toHaveLength(info.totalEpisodes as number);
  expect(info.image).toMatch(/^https:\/\/kaa\.al\/image\/poster\/.+\.jpg$/);
  expect(info.cover).toMatch(/^https:\/\/kaa\.al\/image\/banner\/.+\.jpg$/);
  expect(info.episodes![0]!.image).toMatch(/^https:\/\/kaa\.al\/image\/thumbnail\/.+\.jpg$/);
  expect(info.startDate).toEqual({ year: 2023, month: 4, day: 12 });
  expect(info.episodes![0]!.id).toBe('oshi-no-ko-38b7/ep-1-a9fa61');
});

test('servers and sources play', async () => {
  const info = await kaa.fetchAnimeInfo(OSHI_NO_KO);
  const episodeId = info.episodes![0]!.id;

  const servers = await kaa.fetchEpisodeServers(episodeId, SubOrDub.SUB);
  expectServers(servers);
  expect(servers[0]!.url).toContain('krussdomi.com');

  const sources = await kaa.fetchEpisodeSources(episodeId, servers[0]!.name);
  expectSources(sources);
  expect(sources.sources[0]!.isM3U8).toBe(true);
  expect(sources.sources[0]!.url).toMatch(/^https:\/\/hls\.krussdomi\.com\/manifest\/.+\/master\.m3u8$/);
  expect(sources.subtitles!.length).toBeGreaterThan(0);
});
