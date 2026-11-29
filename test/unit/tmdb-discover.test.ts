import TMDB from '../../src/providers/meta/tmdb';
import { MediaStatus, MetaError, TvType } from '../../src/models';
import { metaHttp } from '../../src/utils/meta-http';
import { tmdbStatus } from '../../src/utils/tmdb';
import { rejectionOf } from './helpers/errors';
import { fakeMovieProvider } from './helpers/fake-providers';
import movie from './fixtures/tmdb/movie-559969.json';
import show from './fixtures/tmdb/tv-84958.json';
import season1 from './fixtures/tmdb/tv-84958-season-1.json';
import season2 from './fixtures/tmdb/tv-84958-season-2.json';
import search from './fixtures/tmdb/search-multi-tom-and-jerry-1.json';
import trendingAll from './fixtures/tmdb/trending-all-week.json';

// Recorded TMDB responses (trimmed): search/multi?query=Tom%20%26%20Jerry%20%231, trending/all/week,
// El Camino (movie 559969) and Loki (tv 84958). /search/movie, /search/tv and /discover answer in
// the same paged shape as /search/multi, without media_type.

const tmdb = () => new TMDB('test-key', fakeMovieProvider());
const respond = (data: unknown) => jest.spyOn(metaHttp, 'get').mockResolvedValue({ data } as any);
/** The path and query parameters (without the API key) of each request sent. */
const sent = (get: jest.SpyInstance) =>
  get.mock.calls.map(([url]) => {
    const { pathname, searchParams } = new URL(url as string);
    searchParams.delete('api_key');
    return { path: pathname, params: Object.fromEntries(searchParams) };
  });
/** `/search/multi`'s movies as `/search/movie` returns them: without media_type. */
const moviesPage = () => ({ ...search, results: search.results.map(({ media_type: _type, ...result }) => result) });

afterEach(() => jest.restoreAllMocks());

describe('TMDB list results', () => {
  it("give each title's backdrop as cover, in the info's size, and its overview as description", async () => {
    const [show, film] = trendingAll.results;
    respond({ ...trendingAll, results: [{ ...show, overview: 'A photo studio takes on odd jobs.' }, film] });

    const { results } = await tmdb().fetchTrending('all', 'week');

    expect(results.map((r) => [r.cover, r.description])).toEqual([
      [`https://image.tmdb.org/t/p/w1280${show!.backdrop_path}`, 'A photo studio takes on odd jobs.'],
      [`https://image.tmdb.org/t/p/w1280${film!.backdrop_path}`, undefined],
    ]);
  });

  it('leave cover and description unset when TMDB has none', async () => {
    const [first, second] = search.results;
    respond({ ...search, results: [first, { ...second, overview: '' }] });

    const { results } = await tmdb().search('Tom & Jerry #1');

    // The second result has no backdrop.
    expect([results[1]!.cover, results[1]!.description]).toEqual([undefined, undefined]);
  });
});

describe('TMDB status', () => {
  it.each([
    ['Returning Series', 'tv', MediaStatus.ONGOING],
    ['In Production', 'tv', MediaStatus.ONGOING],
    ['Ended', 'tv', MediaStatus.COMPLETED],
    ['Canceled', 'tv', MediaStatus.COMPLETED],
    ['Planned', 'tv', MediaStatus.NOT_YET_AIRED],
    ['Pilot', 'tv', MediaStatus.UNKNOWN],
    ['Released', 'movie', MediaStatus.COMPLETED],
    ['Post Production', 'movie', MediaStatus.NOT_YET_AIRED],
    ['In Production', 'movie', MediaStatus.NOT_YET_AIRED],
    ['Rumored', 'movie', MediaStatus.NOT_YET_AIRED],
    ['Canceled', 'movie', MediaStatus.CANCELLED],
    ['constructor', 'movie', MediaStatus.UNKNOWN],
    ['', 'tv', undefined],
    [undefined, 'tv', undefined],
  ] as const)('maps %p for a %s to %p', (status, type, expected) => {
    expect(tmdbStatus(status, type)).toBe(expected);
  });

  it("is the info's status, for movies and shows", async () => {
    jest.spyOn(metaHttp, 'get').mockImplementation(async (url: string) => {
      const path = new URL(url).pathname.replace('/3/', '');
      const responses: Record<string, unknown> = {
        'movie/559969': { ...movie, status: 'Released' },
        'tv/84958': { ...show, status: 'Returning Series' },
        'tv/84958/season/1': season1,
        'tv/84958/season/2': season2,
      };
      if (!(path in responses)) throw new Error(`unexpected request: ${path}`);
      return { data: responses[path] } as any;
    });

    expect((await tmdb().fetchTmdbInfo('559969', 'movie')).status).toBe(MediaStatus.COMPLETED);
    expect((await tmdb().fetchTmdbInfo('84958', 'tv')).status).toBe(MediaStatus.ONGOING);
  });
});

describe('TMDB.advancedSearch', () => {
  it('searches movies only, of a release year', async () => {
    const get = respond(moviesPage());

    const result = await tmdb().advancedSearch('Tom & Jerry #1', { type: 'movie', year: 2009, page: 2 });

    expect(sent(get)).toEqual([
      {
        path: '/3/search/movie',
        params: {
          language: 'en-US',
          page: '2',
          include_adult: 'false',
          query: 'Tom & Jerry #1',
          primary_release_year: '2009',
        },
      },
    ]);
    expect(result.currentPage).toBe(2);
    expect(result.results.map((r) => [r.id, r.type])).toEqual([
      ['975700', TvType.MOVIE],
      ['892582', TvType.MOVIE],
      ['1509162', TvType.MOVIE],
    ]);
  });

  it('searches shows only, of a first air year', async () => {
    const get = respond({ ...trendingAll, results: [trendingAll.results[0]] });

    const { results } = await tmdb().advancedSearch('link click', { type: 'tv', year: 2021 });

    expect(sent(get)[0]).toEqual({
      path: '/3/search/tv',
      params: { language: 'en-US', page: '1', include_adult: 'false', query: 'link click', first_air_date_year: '2021' },
    });
    expect(results.map((r) => [r.title, r.type])).toEqual([['LINK CLICK', TvType.TVSERIES]]);
  });

  it("searches movies and shows without a type, keeping the year's titles", async () => {
    const get = respond(search);

    const result = await tmdb().advancedSearch('Tom & Jerry #1', { year: 1990 });

    expect(sent(get)[0]!.path).toBe('/3/search/multi');
    expect(result.results.map((r) => r.id)).toEqual(['1509162']);
    // TMDB's page counts stay: the next page may hold more of the year.
    expect(result.totalResults).toBe(search.total_results);
  });

  it('searches as search does without options', async () => {
    respond(search);

    expect(await tmdb().advancedSearch('Tom & Jerry #1')).toEqual(await tmdb().search('Tom & Jerry #1'));
  });

  it('throws a TMDB MetaError when TMDB fails, and refuses an unknown type before any request', async () => {
    const cause = Object.assign(new Error('Request failed with status code 429'), { response: { status: 429 } });
    const get = jest.spyOn(metaHttp, 'get').mockRejectedValue(cause);

    const error = await rejectionOf(tmdb().advancedSearch('loki', { type: 'tv' }));
    expect(error).toBeInstanceOf(MetaError);
    expect(error).toMatchObject({ source: 'tmdb', status: 429, cause });

    get.mockClear();
    await expect(tmdb().advancedSearch('loki', { type: 'Movie' as any })).rejects.toThrow(
      "advancedSearch: type must be 'movie' or 'tv'"
    );
    expect(get).not.toHaveBeenCalled();
  });
});

describe('TMDB.discover', () => {
  it('lists shows by sort, first air year, genres and status', async () => {
    const get = respond({ ...trendingAll, results: [trendingAll.results[0]] });

    const result = await tmdb().discover({
      type: 'tv',
      sort: 'first_air_date.desc',
      year: 2021,
      genres: [16, 10759],
      status: MediaStatus.ONGOING,
      page: 3,
    });

    expect(sent(get)).toEqual([
      {
        path: '/3/discover/tv',
        params: {
          language: 'en-US',
          page: '3',
          include_adult: 'false',
          sort_by: 'first_air_date.desc',
          first_air_date_year: '2021',
          with_genres: '16,10759',
          with_status: '0|2',
        },
      },
    ]);
    expect(result.currentPage).toBe(3);
    expect(result.results.map((r) => [r.title, r.type])).toEqual([['LINK CLICK', TvType.TVSERIES]]);
  });

  it.each([
    [MediaStatus.COMPLETED, '3|4'],
    [MediaStatus.NOT_YET_AIRED, '1'],
  ])('filters shows of status %s by with_status %s', async (status, filter) => {
    const get = respond(search);

    await tmdb().discover({ type: 'tv', status });

    expect(sent(get)[0]!.params.with_status).toBe(filter);
  });

  it('lists popular movies of a release year by default', async () => {
    const get = respond(moviesPage());

    const { results } = await tmdb().discover({ type: 'movie', year: 2009 });

    expect(sent(get)[0]).toEqual({
      path: '/3/discover/movie',
      params: {
        language: 'en-US',
        page: '1',
        include_adult: 'false',
        sort_by: 'popularity.desc',
        primary_release_year: '2009',
      },
    });
    expect(results.every((r) => r.type === TvType.MOVIE)).toBe(true);
  });

  it.each([
    ['an unknown type', { type: 'all' }, "discover: type must be 'movie' or 'tv'"],
    ['a status for movies', { type: 'movie', status: MediaStatus.COMPLETED }, "can't filter movies by status"],
    ['a status shows lack', { type: 'tv', status: MediaStatus.HIATUS }, "can't filter shows by status Hiatus"],
    ['genre names', { type: 'tv', genres: ['Animation'] }, 'genres must be TMDB genre ids'],
  ])('refuses %s before any request', async (_case, options, message) => {
    const get = jest.spyOn(metaHttp, 'get');

    await expect(tmdb().discover(options as any)).rejects.toThrow(message);
    expect(get).not.toHaveBeenCalled();
  });

  it('throws a TMDB MetaError when TMDB fails', async () => {
    const cause = Object.assign(new Error('Request failed with status code 503'), { response: { status: 503 } });
    jest.spyOn(metaHttp, 'get').mockRejectedValue(cause);

    const error = await rejectionOf(tmdb().discover({ type: 'movie' }));
    expect(error).toBeInstanceOf(MetaError);
    expect(error).toMatchObject({ source: 'tmdb', status: 503, cause });
  });
});
