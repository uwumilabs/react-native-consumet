import { MediaFormat, MediaStatus, SubOrDub } from '../../src/models';
import { Settlar } from '../../src/extractors/settlar';
import type { createAniPm as CreateAniPm } from '../../src/providers/anime/anipm/create-anipm';
import { createExtractorContext } from '../../src/utils/create-extractor-context';
import { createProviderContext } from '../../src/utils/create-provider-context';
import { expectMediaInfo, expectMediaSearch, expectServers, expectSources } from './helpers/media-contract';
import { rejectionOf } from './helpers/errors';
import aniTitle from './fixtures/anime/anipm/ani-206425.json';
import betaCopy from './fixtures/anime/anipm/beta-copy-154587-1-sub.json';
import betaNoDub from './fixtures/anime/anipm/beta-copy-206425-1-dub.json';
import bootstrapDub from './fixtures/anime/anipm/bootstrap-6351-1-dub.json';
import bootstrapSub from './fixtures/anime/anipm/bootstrap-6351-1-sub.json';
import bootstrapMissing from './fixtures/anime/anipm/bootstrap-anilist-404.json';
import catalog from './fixtures/anime/anipm/catalog-frieren.json';
import embedSession from './fixtures/anime/anipm/embed-session-sub.json';
import master from './fixtures/anime/anipm/master-sub.json';
import series from './fixtures/anime/anipm/series-6351.json';
import session from './fixtures/anime/anipm/session-6351-1-sub.json';

// Recorded ani.pm (anipm.pk) and Settlar responses, trimmed (see each fixture's `note`), replayed
// offline. The settlar/session answers for the channels other than `sub`, the beta server's answers
// other than Frieren's sub, and the sources the Settlar stub returns are synthetic.

const SITE = 'https://anipm.pk';
const SUB_EMBED = session.body.embedUrl;
const embedOf = (name: string) => `https://embed.settlar.io/embed/v1?t=${name}`;

/** The error axios throws for a recorded non-2xx answer. */
const httpError = (fixture: { status: number; body: unknown }) =>
  Object.assign(new Error(`Request failed with status code ${fixture.status}`), {
    isAxiosError: true,
    response: { status: fixture.status, data: fixture.body },
  });

type Params = Record<string, string | number>;

/** Answers each request from the recordings; anything else fails the test. */
function site(overrides: Record<string, (params: Params) => unknown> = {}) {
  const routes: Record<string, (params: Params) => unknown> = {
    [`${SITE}/api/anime/catalog`]: () => catalog.body,
    [`${SITE}/api/anime/series/6351`]: () => series.body,
    [`${SITE}/api/anime/ani/206425`]: () => aniTitle.body,
    [`${SITE}/api/anime/playback-bootstrap/settlar/6351`]: (p) => (p.lang === 'dub' ? bootstrapDub : bootstrapSub).body,
    [`${SITE}/api/anime/playback-bootstrap/anilist/206425`]: () => {
      throw httpError(bootstrapMissing);
    },
    [`${SITE}/api/anime/settlar/session`]: (p) => ({
      embedUrl: p.channel === 'sub' ? SUB_EMBED : embedOf(String(p.channel)),
      expiresAt: 1796862469,
      provider: 'anipm',
    }),
    [`${SITE}/api/anime/beta-server/154587/copy`]: (p) =>
      p.lang === 'sub' ? betaCopy.body : { player: embedOf('beta-dub'), expires: 1796863092 },
    [`${SITE}/api/anime/beta-server/206425/copy`]: (p) => {
      if (p.lang === 'dub') throw httpError(betaNoDub);
      return { player: embedOf('beta-anilist'), expires: 1796863092 };
    },
    ...overrides,
  };
  return jest.fn(async (url: string, config: { params?: Params } = {}) => {
    const route = routes[url];
    if (!route) throw new Error(`unexpected request ${url}`);
    return { status: 200, data: route(config.params ?? {}) };
  });
}

const SOURCES = { sources: [{ url: 'https://media.example/master.m3u8', isM3U8: true, quality: 'auto' }] };

/** A provider on the recorded site, from a fresh module (its caches are module-level), with Settlar stubbed. */
function aniPm(get = site()) {
  const extract = jest.fn(async (_url: unknown, _referer?: string) => ({ ...SOURCES }));
  let createAniPm!: typeof CreateAniPm;
  jest.isolateModules(() => {
    ({ createAniPm } = require('../../src/providers/anime/anipm/create-anipm'));
  });
  const ctx = createProviderContext({ extractors: { Settlar: () => ({ extract }) } as any });
  return { get, extract, provider: createAniPm({ ...ctx, axios: { get } as any }) };
}

const requested = (get: jest.Mock, url: string) => get.mock.calls.filter(([called]) => called === url);

describe('AniPm search', () => {
  it("maps the catalog's titles, the AniList-only ones with an ani: id", async () => {
    const { get, provider } = aniPm();
    const page = await provider.search('frieren');

    expectMediaSearch(page);
    expect(page).toMatchObject({ currentPage: 1, hasNextPage: false, totalPages: 1, totalResults: 5 });
    expect(page.results.map((result) => result.id)).toEqual(['6351', '8384', '6180', 'ani:206425', 'ani:189513']);
    expect(page.results[0]).toMatchObject({
      title: 'Frieren: Beyond Journey’s End',
      japaneseTitle: '葬送のフリーレン',
      url: `${SITE}/anime/frieren-beyond-journeys-end-6351-bamloj`,
      image: `${SITE}/api/anime/cover?key=8cf06d62c44d661d05c85dee2fb304d1505f70e07239e97402f181bc69319786`,
      type: MediaFormat.TV,
      status: MediaStatus.COMPLETED,
      releaseDate: '2023',
      rating: 9.24,
      sub: 28,
      dub: 28,
      totalEpisodes: 28,
    });
    expect(page.results[3]).toMatchObject({
      url: `${SITE}/ani/sousou-no-frieren-no-mahou-part-3-206425-zochel`,
      type: MediaFormat.ONA,
      status: MediaStatus.COMPLETED,
      dub: 0,
    });
    expect(get).toHaveBeenCalledWith(`${SITE}/api/anime/catalog`, expect.objectContaining({ params: { q: 'frieren', beta: '1', page: 1 } }));
  });
});

describe('AniPm info', () => {
  it('maps the series and its episodes, without the stills robots.txt keeps crawlers from', async () => {
    const { provider } = aniPm();
    const info = await provider.fetchAnimeInfo('6351');

    expectMediaInfo(info);
    expect(info).toMatchObject({
      id: '6351',
      title: 'Frieren: Beyond Journey’s End',
      url: `${SITE}/anime/frieren-beyond-journeys-end-6351-bamloj`,
      cover: `${SITE}/banners/t/rBOnrVlck7BIlGeWVlzYiZeg4l2.webp`,
      season: 'FALL',
      genres: ['Adventure', 'Drama', 'Fantasy'],
      studios: ['MADHOUSE'],
      malId: 52991,
      anilistId: 154587,
      totalEpisodes: 28,
      hasSub: true,
      hasDub: true,
    });
    expect(info.relations?.[0]).toMatchObject({ id: '6180', relationType: 'SIDE_STORY' });
    expect(info.episodes?.[0]).toEqual({
      id: '6351/1',
      number: 1,
      title: "The Journey's End",
      description: expect.stringMatching(/^The world celebrates/),
      image: undefined,
      releaseDate: '2023-09-29',
      isSubbed: true,
      isDubbed: true,
      url: `${SITE}/anime/frieren-beyond-journeys-end-6351-bamloj/episode-1`,
    });
    expect(info.episodes?.map((episode) => episode.id)).toEqual(['6351/1', '6351/2', '6351/3']);
  });

  it('reads an AniList-only title from /api/anime/ani/', async () => {
    const { provider } = aniPm();
    const info = await provider.fetchAnimeInfo('ani:206425');

    expect(info).toMatchObject({ id: 'ani:206425', url: `${SITE}/ani/sousou-no-frieren-no-mahou-part-3-206425-zochel` });
    expect(info.episodes?.map((episode) => [episode.id, episode.isSubbed, episode.isDubbed])).toEqual([
      ['ani:206425/1', true, false],
      ['ani:206425/2', true, false],
    ]);
  });

  it('rejects an id that is not a series id or ani:<AniList id>, before any request', async () => {
    const { get, provider } = aniPm();
    const error = await rejectionOf(provider.fetchAnimeInfo('frieren-beyond-journeys-end-6351-bamloj'));
    expect(error).toMatchObject({ name: 'ProviderError', kind: 'not-found' });
    expect(get).not.toHaveBeenCalled();
  });
});

describe('AniPm servers', () => {
  it("lists the default server's channels in the site's order (burned-in first here), then the beta server", async () => {
    const { get, provider } = aniPm();
    const servers = await provider.fetchEpisodeServers('6351/1', SubOrDub.SUB);

    expectServers(servers);
    expect(servers).toEqual([
      { name: 'settlar-default-hard-subs', url: embedOf('subhard'), label: 'Default hard subs', isDub: false },
      { name: 'settlar-default-soft-subs', url: SUB_EMBED, label: 'Default soft subs', isDub: false },
      { name: 'settlar-beta', url: betaCopy.body.player, label: 'Beta', isDub: false },
    ]);
    const sessions = requested(get, `${SITE}/api/anime/settlar/session`).map(([, config]) => config.params);
    expect(sessions).toEqual([
      { selection: bootstrapSub.body.settlarSelection, provider: 'anipm', ep: '1', channel: 'subhard', telemetry: '0' },
      { selection: bootstrapSub.body.settlarSelection, provider: 'anipm', ep: '1', channel: 'sub', telemetry: '0' },
    ]);
  });

  it('lists the dub from the dub bootstrap (no burned-in channel here)', async () => {
    const { provider } = aniPm();
    expect(await provider.fetchEpisodeServers('6351/1', SubOrDub.DUB)).toEqual([
      { name: 'settlar-default-soft-subs', url: embedOf('dub'), label: 'Default soft subs', isDub: true },
      { name: 'settlar-beta', url: embedOf('beta-dub'), label: 'Beta', isDub: true },
    ]);
  });

  it('asks for the beta server alongside the bootstrap once info has left the AniList id', async () => {
    const { get, provider } = aniPm();
    await provider.fetchAnimeInfo('6351');
    await provider.fetchEpisodeServers('6351/1');

    const order = get.mock.calls.map(([url]) => url.replace(SITE, ''));
    expect(order.slice(1, 3)).toEqual([
      '/api/anime/playback-bootstrap/settlar/6351',
      '/api/anime/beta-server/154587/copy',
    ]);
  });

  it('plays an AniList-only title from the beta server alone: it has no bootstrap', async () => {
    const { provider } = aniPm();
    expect(await provider.fetchEpisodeServers('ani:206425/1')).toEqual([
      { name: 'settlar-beta', url: embedOf('beta-anilist'), label: 'Beta', isDub: false },
    ]);
    expect(await provider.fetchEpisodeServers('ani:206425/1', SubOrDub.DUB)).toEqual([]);
  });

  it('lists no default servers for an audio the bootstrap fell back from', async () => {
    const get = site({
      [`${SITE}/api/anime/playback-bootstrap/settlar/6351`]: () => ({ ...bootstrapSub.body, requestedLanguage: 'dub' }),
      [`${SITE}/api/anime/beta-server/154587/copy`]: () => {
        throw httpError(betaNoDub);
      },
    });
    const { provider } = aniPm(get);
    expect(await provider.fetchEpisodeServers('6351/1', SubOrDub.DUB)).toEqual([]);
    expect(requested(get, `${SITE}/api/anime/settlar/session`)).toEqual([]);
  });

  it('fails with the bootstrap error when nothing plays the episode', async () => {
    const get = site({
      [`${SITE}/api/anime/playback-bootstrap/settlar/6351`]: () => {
        throw httpError({ status: 503, body: 'unavailable' });
      },
    });
    const { provider } = aniPm(get);
    expect(await rejectionOf(provider.fetchEpisodeServers('6351/1'))).toMatchObject({ response: { status: 503 } });
  });

  it('rejects an id that is not <title id>/<episode number>, before any request', async () => {
    const { get, provider } = aniPm();
    expect(await rejectionOf(provider.fetchEpisodeServers('6351'))).toMatchObject({ kind: 'not-found' });
    expect(get).not.toHaveBeenCalled();
  });
});

describe('AniPm sources', () => {
  it("runs Settlar on the picked server's embed, with the site's opening and ending", async () => {
    const { extract, provider } = aniPm();
    const sources = await provider.fetchEpisodeSources('6351/1', 'settlar-default-soft-subs');

    expectSources(sources);
    expect(extract).toHaveBeenCalledTimes(1);
    expect(String(extract.mock.calls[0]![0])).toBe(SUB_EMBED);
    expect(extract.mock.calls[0]![1]).toBe(`${SITE}/`);
    expect(sources).toMatchObject({ intro: { start: 2.55, end: 89.99 }, outro: { start: 1459.96, end: 1553.32 } });
  });

  it('plays the first server when none is named, and leaves the timings off the beta server', async () => {
    const { extract, provider } = aniPm();
    await provider.fetchEpisodeSources('6351/1');
    expect(String(extract.mock.calls[0]![0])).toBe(embedOf('subhard'));

    const beta = await provider.fetchEpisodeSources('6351/1', 'settlar-beta');
    expect(String(extract.mock.calls[1]![0])).toBe(betaCopy.body.player);
    expect(beta.intro).toBeUndefined();
  });

  it('reuses the servers it listed for the sources that follow', async () => {
    const { get, provider } = aniPm();
    await provider.fetchEpisodeServers('6351/1');
    const before = get.mock.calls.length;
    await provider.fetchEpisodeSources('6351/1', 'settlar-default-soft-subs');
    expect(get.mock.calls.length).toBe(before);
  });

  it('names the servers there are when the one asked for is missing', async () => {
    const { provider } = aniPm();
    const error = await rejectionOf(provider.fetchEpisodeSources('6351/1', 'megaplay'));
    expect(error).toMatchObject({ kind: 'not-found' });
    expect(error.message).toContain('settlar-default-hard-subs');
  });
});

describe('Settlar extractor', () => {
  const API = `https://embed.settlar.io/api/embed/session?t=${encodeURIComponent(SUB_EMBED.split('t=')[1]!)}`;

  const settlar = (answer: () => unknown, makeGetRequestWithWebView = jest.fn()) => {
    const get = jest.fn(async (url: string) => {
      if (url === API) return { data: answer() };
      if (url === embedSession.body.source) return { data: master.body };
      throw new Error(`unexpected request ${url}`);
    });
    const ctx = { ...createExtractorContext(), axios: { get } as any, NativeConsumet: { makeGetRequestWithWebView } as any };
    return { get, extractor: Settlar(ctx) };
  };

  it("returns the session's master with its qualities, its subtitles, and headers without a User-Agent", async () => {
    const { get, extractor } = settlar(() => embedSession.body);
    const sources = await extractor.extract(SUB_EMBED);

    expectSources(sources);
    expect(sources.sources.map((video) => video.quality)).toEqual(['360p', '720p', '1080p', 'auto']);
    expect(sources.sources[3]).toEqual({ url: embedSession.body.source, isM3U8: true, quality: 'auto' });
    expect(sources.subtitles).toEqual(
      embedSession.body.subtitles.map((track) => ({ url: track.url, lang: track.label }))
    );
    expect(sources.headers).toEqual({ Referer: 'https://embed.settlar.io/', Origin: 'https://embed.settlar.io' });
    expect(get.mock.calls[0]![1]).toEqual({ headers: { Accept: 'application/json', Referer: SUB_EMBED } });
  });

  it('reads the session in the WebView when Cloudflare refuses the request', async () => {
    const page = `<html><head></head><body><pre>${JSON.stringify(embedSession.body).replace(/&/g, '&amp;')}</pre></body></html>`;
    const webView = jest.fn(async () => ({ url: API, html: page, cookies: '', status: 'success' }));
    const { extractor } = settlar(() => {
      throw httpError({ status: 403, body: '<title>Attention Required! | Cloudflare</title>' });
    }, webView);

    const sources = await extractor.extract(SUB_EMBED);
    expect(webView).toHaveBeenCalledWith(API, {});
    expect(sources.sources[3]!.url).toBe(embedSession.body.source);
  });

  it("rethrows the refusal when the WebView can't read the session either", async () => {
    const { extractor } = settlar(
      () => {
        throw httpError({ status: 403, body: 'blocked' });
      },
      jest.fn(async () => {
        throw new Error('NativeConsumet.makeGetRequestWithWebView is not available');
      })
    );
    expect(await rejectionOf(extractor.extract(SUB_EMBED))).toMatchObject({ response: { status: 403 } });
  });

  it('rejects an embed URL without a token', async () => {
    const { get, extractor } = settlar(() => embedSession.body);
    expect((await rejectionOf(extractor.extract('https://embed.settlar.io/embed/v1'))).message).toContain('no token');
    expect(get).not.toHaveBeenCalled();
  });
});
