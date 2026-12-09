import { AniPm } from '../../src/providers/anime/anipm/anipm';
import { SubOrDub } from '../../src/models';
import { expectMediaInfo, expectMediaSearch, expectServers, expectSources } from '../unit/helpers/media-contract';

jest.setTimeout(120000);

const anipm = new AniPm();
const FRIEREN = '6351';

test('search finds the title', async () => {
  const data = await anipm.search('Frieren');

  expectMediaSearch(data);
  expect(data.results.map((result) => result.id)).toContain(FRIEREN);
});

test('fetchAnimeInfo lists every episode, and servers list sub and dub', async () => {
  const info = await anipm.fetchAnimeInfo(FRIEREN);
  expectMediaInfo(info);
  expect(info.episodes).toHaveLength(info.totalEpisodes as number);

  const episodeId = info.episodes![0]!.id;
  const sub = await anipm.fetchEpisodeServers(episodeId, SubOrDub.SUB);
  const dub = await anipm.fetchEpisodeServers(episodeId, SubOrDub.DUB);
  expectServers(sub);
  expectServers(dub);
  expect(sub.map((server) => server.isDub)).not.toContain(true);
  expect(dub.map((server) => server.isDub)).not.toContain(false);
});

// Cloudflare in front of embed.settlar.io refuses Node's TLS client with a 403 "you have been
// blocked" page, though it lets Android's OkHttp (and so the app) through, and there is no WebView
// here to fall back on. So Node can only check that the refusal is that one; sources are checked on
// the device (the provider in the example app, and ffmpeg on the stream it returns there).
test('sources play, or Cloudflare refuses Node at embed.settlar.io', async () => {
  const sources = await anipm.fetchEpisodeSources(`${FRIEREN}/1`).then(
    (found) => found,
    (error) => error
  );
  if (sources instanceof Error) {
    expect((sources as any).response?.status).toBe(403);
    expect(String((sources as any).config?.url)).toContain('https://embed.settlar.io/api/embed/session');
  } else {
    expectSources(sources);
  }
});
