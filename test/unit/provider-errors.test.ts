import Anilist from '../../src/providers/meta/anilist';
import TMDB from '../../src/providers/meta/tmdb';
import { MetaError, ProviderError } from '../../src/models';
import { providerError } from '../../src/providers/common/errors';
import { pickServer } from '../../src/providers/common/servers';
import { metaHttp } from '../../src/utils/meta-http';
import { rejectionOf, thrownBy } from './helpers/errors';
import { fakeAnimeProvider, fakeMovieProvider } from './helpers/fake-providers';
import show from './fixtures/tmdb/tv-84958.json';
import season1 from './fixtures/tmdb/tv-84958-season-1.json';
import season2 from './fixtures/tmdb/tv-84958-season-2.json';

const axiosError = (fields: Record<string, unknown>) =>
  Object.assign(new Error('Request failed'), { isAxiosError: true, ...fields });

afterEach(() => jest.restoreAllMocks());

describe('ProviderError.from', () => {
  it.each([
    ['no connection', axiosError({ code: 'ERR_NETWORK' }), 'network'],
    ['a timeout', axiosError({ code: 'ECONNABORTED' }), 'network'],
    ['a WebView timeout', Object.assign(new Error('timed out'), { code: 'TIMEOUT' }), 'network'],
    ["React Native's fetch offline", new TypeError('Network request failed'), 'network'],
    ['a gateway error', axiosError({ response: { status: 502 } }), 'network'],
    ['a Cloudflare challenge', axiosError({ response: { status: 503 } }), 'blocked'],
    ['a rate limit', axiosError({ response: { status: 429 } }), 'blocked'],
    ['a missing page', axiosError({ response: { status: 404 } }), 'not-found'],
    ['a server error', axiosError({ response: { status: 500 } }), 'parse'],
    ['a changed page', new Error('Could not find player element'), 'parse'],
  ])('reads %s as %s', (_name, error, kind) => {
    expect(ProviderError.from(error)).toMatchObject({ name: 'ProviderError', kind, cause: error });
  });

  it('keeps the kind, provider and cause of a tagged error from a registry bundle', () => {
    const cause = axiosError({ code: 'ERR_NETWORK' });
    const tagged = providerError('NetflixMirror search failed', { provider: 'NetflixMirror', cause });

    const error = ProviderError.from(tagged, { provider: 'Other' });

    expect(ProviderError.is(tagged)).toBe(true);
    expect(error).toBeInstanceOf(ProviderError);
    expect(error).toMatchObject({ kind: 'network', provider: 'NetflixMirror', cause });
  });

  it('reads a MetaError through its cause', () => {
    const meta = MetaError.from('provider', providerError('No servers found', { kind: 'not-found' }));

    expect(ProviderError.from(meta)).toMatchObject({ kind: 'not-found' });
  });

  it('classifies an error without a kind or cause as parse', () => {
    expect(providerError('AsuraScans: chapter has no pages').kind).toBe('parse');
  });
});

describe('server matching', () => {
  it('throws a not-found ProviderError when an episode has no servers', () => {
    const error = thrownBy(() => pickServer([]));

    expect(ProviderError.is(error)).toBe(true);
    expect(error).toMatchObject({ kind: 'not-found', message: 'No servers found for this episode' });
  });

  it('throws a not-found ProviderError when no server has the name', () => {
    const error = thrownBy(() => pickServer([{ name: 'megaplay-hd-1', url: 'u' }], 'kwik'));

    expect(error).toMatchObject({ name: 'ProviderError', kind: 'not-found' });
  });
});

describe('a failing provider behind a meta provider', () => {
  const stubTmdb = () =>
    jest.spyOn(metaHttp, 'get').mockImplementation(async (url: string) => {
      const path = new URL(url).pathname.replace('/3/', '');
      const responses: Record<string, unknown> = {
        'tv/84958': show,
        'tv/84958/season/1': season1,
        'tv/84958/season/2': season2,
      };
      if (!(path in responses)) throw new Error(`unexpected request: ${path}`);
      return { data: responses[path] } as any;
    });

  it("TMDB matchProviderEpisodes rejects when the provider can't be reached, instead of reporting no match", async () => {
    stubTmdb();
    const provider = fakeMovieProvider();
    provider.search.mockRejectedValue(axiosError({ code: 'ERR_NETWORK' }));
    const tmdb = new TMDB('test-key', provider as any);

    const error = await rejectionOf(tmdb.matchProviderEpisodes(await tmdb.fetchTmdbInfo('84958', 'tv')));

    expect(error).toBeInstanceOf(MetaError);
    expect(error.source).toBe('provider');
    expect(error.cause).toBeInstanceOf(ProviderError);
    expect(error.cause).toMatchObject({ kind: 'network', provider: 'FakeProvider' });
  });

  it('TMDB fetchMediaInfo still returns the TMDB info when the provider fails', async () => {
    stubTmdb();
    const provider = fakeMovieProvider();
    provider.search.mockRejectedValue(axiosError({ code: 'ERR_NETWORK' }));

    const info = await new TMDB('test-key', provider as any).fetchMediaInfo('84958', 'tv');

    expect(info.id).toBe('84958');
    expect(info.providerId).toBeUndefined();
  });

  it('Anilist episodes reject with the ProviderError of a blocked provider', async () => {
    jest.spyOn(metaHttp, 'post').mockResolvedValue({
      data: { data: { Media: { id: 21, idMal: 21, title: { romaji: 'One Piece' }, format: 'TV' } } },
    } as any);
    jest.spyOn(metaHttp, 'get').mockRejectedValue(new Error('no ani.zip in tests'));
    const provider = fakeAnimeProvider();
    provider.search.mockRejectedValue(axiosError({ response: { status: 403 } }));

    const error = await rejectionOf(new Anilist(provider as any).fetchEpisodesListById('21'));

    expect(error).toMatchObject({ name: 'MetaError', source: 'provider', status: 403 });
    expect(error.cause).toMatchObject({ name: 'ProviderError', kind: 'blocked', provider: 'FakeProvider' });
  });
});
