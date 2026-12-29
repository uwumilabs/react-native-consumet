import fs from 'fs';
import path from 'path';
import { TvType } from '../../src/models';
import type { createMultiMovies as CreateMultiMovies } from '../../src/providers/movies/multimovies/create-multimovies';
import { createProviderContext } from '../../src/utils/create-provider-context';

// Trimmed pages from m1.multimovies.living, recorded 2026-12-14 (each file notes its URL).
const fixture = (name: string) =>
  fs.readFileSync(path.join(__dirname, 'fixtures/movies/multimovies', `${name}.html`), 'utf8');

const BASE = 'https://m1.multimovies.living';
const PAGES: Record<string, string> = {
  [`${BASE}/search?q=jujutsu`]: fixture('search'),
  [`${BASE}/series/jujutsu-kaisen-5069`]: fixture('series'),
  [`${BASE}/series/jujutsu-kaisen-5069?season=2`]: fixture('series-season-2'),
  [`${BASE}/series/jujutsu-kaisen-5069?season=3`]: '<html><body></body></html>',
  [`${BASE}/movie/jujutsu-kaisen-0-1863`]: fixture('movie'),
  [`${BASE}/series/jujutsu-kaisen-5069/season/1/episode/1`]: fixture('episode'),
  [`${BASE}/genre/action?page=1`]: fixture('genre'),
};

const multiMovies = (extractors: Record<string, any> = {}) => {
  const get = jest.fn(async (url: string) => {
    if (!(url in PAGES)) throw new Error(`unexpected request ${url}`);
    return { data: PAGES[url] };
  });
  // A fresh module for each case: MultiMovies keeps page players in a module-level cache.
  let createMultiMovies!: typeof CreateMultiMovies;
  jest.isolateModules(() => {
    ({ createMultiMovies } = require('../../src/providers/movies/multimovies/create-multimovies'));
  });
  const ctx = createProviderContext({ extractors });
  return { get, provider: createMultiMovies({ ...ctx, axios: { get } as any }) };
};

describe('MultiMovies', () => {
  it("lists a search page's titles as series and movies", async () => {
    const { provider } = multiMovies();
    const { results, hasNextPage } = await provider.search('jujutsu');

    expect(hasNextPage).toBe(false);
    expect(results.map((r) => [r.id, r.type])).toEqual([
      ['movie/jujutsu-kaisen-hidden-inventory-premature-death-the-movie-142004', TvType.MOVIE],
      ['movie/jujutsu-kaisen-execution-shibuya-incident-x-the-culling-game-begins-140333', TvType.MOVIE],
      ['series/jujutsu-kaisen-5069', TvType.TVSERIES],
    ]);
    expect(results[2]).toEqual(
      expect.objectContaining({
        title: 'Jujutsu Kaisen',
        url: `${BASE}/series/jujutsu-kaisen-5069`,
        image: expect.stringMatching(/^https:\/\/image\.tmdb\.org\//),
        releaseDate: '2026',
        rating: 8.6,
      })
    );
  });

  it("answers a search's later pages with nothing, without asking the site (it has one page)", async () => {
    const { get, provider } = multiMovies();

    expect(await provider.search('jujutsu', 2)).toEqual({ currentPage: 2, hasNextPage: false, results: [] });
    expect(get).not.toHaveBeenCalled();
  });

  it('gives a series every season, loading the ones its page does not show', async () => {
    const { get, provider } = multiMovies();
    const info = await provider.fetchMediaInfo('series/jujutsu-kaisen-5069');

    expect(info).toEqual(
      expect.objectContaining({
        id: 'series/jujutsu-kaisen-5069',
        title: 'Jujutsu Kaisen',
        type: TvType.TVSERIES,
        genres: ['Animation', 'Anime'],
        rating: 8.6,
        trailer: { id: 'f8JWhakG2Pc', url: 'https://www.youtube.com/embed/f8JWhakG2Pc' },
      })
    );
    expect(info.episodes!.map((e) => [e.season, e.number, e.id])).toEqual([
      [1, 1, 'series/jujutsu-kaisen-5069/season/1/episode/1'],
      [1, 2, 'series/jujutsu-kaisen-5069/season/1/episode/2'],
      [2, 1, 'series/jujutsu-kaisen-5069/season/2/episode/1'],
    ]);
    expect(info.episodes![1]).toEqual(
      expect.objectContaining({ title: 'For Myself', duration: '24m', description: expect.stringContaining('Yuji') })
    );
    expect(get).toHaveBeenCalledTimes(3);
  });

  it('gives a movie itself as its one episode', async () => {
    const { provider } = multiMovies();
    const info = await provider.fetchMediaInfo('movie/jujutsu-kaisen-0-1863');

    expect(info).toEqual(expect.objectContaining({ title: 'Jujutsu Kaisen 0', type: TvType.MOVIE, releaseDate: '2021' }));
    expect(info.episodes).toEqual([expect.objectContaining({ id: 'movie/jujutsu-kaisen-0-1863', title: 'Jujutsu Kaisen 0' })]);
  });

  it("lists the page's players that have an extractor, named after it, GD mirror first", async () => {
    const { provider } = multiMovies();

    expect(await provider.fetchEpisodeServers('series/jujutsu-kaisen-5069/season/1/episode/1')).toEqual([
      {
        name: 'gdmirror-gd-mirror',
        url: 'https://streams.theneozen.com/embed/tv/95479/1/1?key=e11a7debaaa4f5d25b671706ffe4d2acb56efbd4',
        label: 'GD mirror',
      },
      {
        name: 'cineverse-cineverse',
        url: 'https://rozgarlelo.modiplay.xyz/embed/tmdb/tv?id=95479&s=1&e=1',
        label: 'Cineverse',
      },
    ]);
    expect((await provider.fetchEpisodeServers('movie/jujutsu-kaisen-0-1863')).map((s) => s.url)).toEqual([
      'https://streams.theneozen.com/embed/movie/tt14331144?key=e11a7debaaa4f5d25b671706ffe4d2acb56efbd4',
      'https://rozgarlelo.modiplay.xyz/embed/tmdb/movie?id=810693',
    ]);
  });

  it("reads sources with the picked server's extractor, loading the page once for servers and sources", async () => {
    const extract = jest.fn(async () => ({ sources: [{ url: 'https://cdn.test/master.m3u8', isM3U8: true }] }));
    const { get, provider } = multiMovies({ GdMirror: () => ({ extract }) });
    const episode = 'series/jujutsu-kaisen-5069/season/1/episode/1';

    await provider.fetchEpisodeServers(episode);
    const sources = await provider.fetchEpisodeSources(episode, undefined, 'gdmirror');

    expect(sources.sources[0]!.url).toBe('https://cdn.test/master.m3u8');
    expect(String((extract.mock.calls[0] as any[])[0])).toBe(
      'https://streams.theneozen.com/embed/tv/95479/1/1?key=e11a7debaaa4f5d25b671706ffe4d2acb56efbd4'
    );
    expect((extract.mock.calls[0] as any[])[1]).toBe(`${BASE}/`);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('says when no player on the page has an extractor', async () => {
    PAGES[`${BASE}/movie/empty-1`] = '<html><body><script>const watchConfig = {"initialServers":[]};</script></body></html>';
    const { provider } = multiMovies();

    await expect(provider.fetchEpisodeSources('movie/empty-1')).rejects.toThrow('None of this page');
  });

  it("pages a genre's titles by its pagination's next link", async () => {
    const { provider } = multiMovies();
    const page = await provider.fetchByGenre('action');

    expect(page.hasNextPage).toBe(true);
    expect(page.results).toHaveLength(2);
    expect(page.results.every((r) => /^(movie|series)\//.test(r.id))).toBe(true);
  });
});
