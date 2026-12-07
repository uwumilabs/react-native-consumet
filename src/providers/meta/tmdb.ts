import { metaHttp } from '../../utils/meta-http';
import {
  type ISearch,
  type IAnimeInfo,
  type IAnimeResult,
  type ISource,
  type IEpisodeServer,
  MovieParser,
  MetaError,
  ProviderError,
  TvType,
  type IMovieResult,
  type IMovieInfo,
  type ProxyConfig,
  type IMovieEpisode,
  type IMovieSeason,
  type MediaStatus,
} from '../../models';
import type { IMovieProvider, IPeopleResult } from '../../models/types';
import type { AxiosAdapter } from 'axios';
import {
  TMDB_INFO_APPEND,
  TMDB_LOGO,
  TMDB_SHOW_STATUS_FILTERS,
  mapTmdbInfo,
  mapTmdbResult,
  mapTmdbResults,
  releaseYear,
  resolveTmdbApiKey,
  tmdbImage,
  tmdbImageSizes,
  tmdbMultiSearch,
  tmdbPage,
  tmdbUrl,
  type TmdbMediaType,
} from '../../utils/tmdb';
import { searchTerm } from '../../utils/utils';
import { bestTitleMatch, callProvider } from './shared';

/** What TMDB knows about a title, used to pick the matching provider result. */
type TitleHints = {
  type: TvType;
  year?: number;
  totalSeasons?: number;
  totalEpisodes?: number;
};

/** Options of META.TMDB.advancedSearch. */
export interface TmdbSearchOptions {
  /** Only movies, or only shows; both when omitted */
  type?: TmdbMediaType;
  /** The year a movie was released, or a show first aired */
  year?: number;
  page?: number;
}

/** Options of META.TMDB.discover. TMDB's discover has no status for movies, so only shows take `status`. */
export type TmdbDiscoverOptions = {
  /**
   * TMDB's `sort_by`: `popularity.desc` (the default), `vote_average.desc`, `vote_count.desc`, and
   * `primary_release_date.desc` for movies or `first_air_date.desc` for shows (`.asc` too)
   */
  sort?: string;
  /** The year a movie was released, or a show first aired */
  year?: number;
  /** TMDB genre ids (`/genre/movie/list`, `/genre/tv/list`); a title has all of them */
  genres?: number[];
  page?: number;
} & (
  | { type: 'movie' }
  | {
      type: 'tv';
      /** `ONGOING`, `COMPLETED` or `NOT_YET_AIRED`, as fetchMediaInfo reports a show's status */
      status?: MediaStatus;
    }
);

const isMediaType = (type: unknown): type is TmdbMediaType => type === 'movie' || type === 'tv';

/** The query parameter of TMDB's search and discover that filters by year. */
const yearParam = (type: TmdbMediaType) => (type === 'movie' ? 'primary_release_year' : 'first_air_date_year');

/** Provider results less similar than this to TMDB's title are not the title. */
const MIN_TITLE_SIMILARITY = 0.5;

/** TMDB's trending list for each TvType; anything else is `all`. */
const TRENDING_PATHS = new Map([
  [TvType.MOVIE.toLowerCase(), 'movie'],
  [TvType.TVSERIES.toLowerCase(), 'tv'],
  [TvType.PEOPLE.toLowerCase(), 'person'],
]);

class TMDB extends MovieParser {
  override readonly name = 'TMDB';
  protected override baseUrl = 'https://www.themoviedb.org';
  protected override logo = TMDB_LOGO;
  protected override classPath = 'META.TMDB';
  override supportedTypes = new Set([TvType.MOVIE, TvType.TVSERIES, TvType.ANIME]);

  /**
   * Builds the provider when none is passed in, the first time one is needed: NetflixMirror in `META`,
   * none in `react-native-consumet/core`, whose apps pass the provider they load from a registry.
   */
  static defaultProvider: () => MovieParser | IMovieProvider = () => {
    throw new Error('META.TMDB needs a movie provider: react-native-consumet/core has no built-in one');
  };

  private apiKey: string;
  private chosenProvider?: MovieParser | IMovieProvider;

  private get provider(): MovieParser | IMovieProvider {
    return (this.chosenProvider ??= TMDB.defaultProvider());
  }

  /**
   * @param apiKey your TMDB API key. Without one, a key shared by every app that passes none is
   * used, and a warning is logged once; TMDB can rate-limit or revoke that key at any time.
   * @param provider movie provider to find the title on (default NetflixMirror, in `META`)
   * @param _proxyConfig ignored: requests go through the library's own client. Kept so existing calls compile.
   * @param _adapter ignored, for the same reason
   */
  constructor(
    apiKey?: string,
    provider?: MovieParser | IMovieProvider,
    _proxyConfig?: ProxyConfig,
    _adapter?: AxiosAdapter
  ) {
    super();
    this.apiKey = resolveTmdbApiKey(apiKey, 'META.TMDB');
    this.chosenProvider = provider;
  }

  /**
   * @param type `movie`, `tv series`, `people` or `all` (a TvType value, or anything else for all)
   * @param timePeriod `day` or `week`
   */
  fetchTrending = async (
    type: string | 'all',
    timePeriod: 'day' | 'week' = 'day',
    page: number = 1
  ): Promise<ISearch<IMovieResult | IAnimeResult | IPeopleResult>> => {
    const path = TRENDING_PATHS.get(type.toLowerCase()) ?? 'all';
    const data = await this.get(`/trending/${path}/${timePeriod}?page=${page}&language=en-US`);
    return tmdbPage(
      data,
      page,
      (data?.results ?? []).map((result: any) =>
        result.media_type === 'person'
          ? ({
              id: String(result.id),
              name: result.name,
              rating: result.popularity,
              image: tmdbImage(result.profile_path, 'w185'),
              // TMDB's trending people no longer come with known_for
              movies: (result.known_for ?? []).map((movie: any) => mapTmdbResult(movie)),
            } as IPeopleResult)
          : mapTmdbResult(result)
      )
    );
  };

  /** Movies and shows; TMDB's search also finds people, who are left out. */
  override search = async (query: string, page: number = 1): Promise<ISearch<IMovieResult>> => {
    const { data, results } = await tmdbMultiSearch(this.get, query, page);
    return tmdbPage(
      data,
      page,
      results.map((result) => mapTmdbResult(result))
    );
  };

  /**
   * Movies and shows TMDB finds for `query`, of one type and year when asked. Without a type it
   * searches as `search` does (people left out), and a year keeps only that year's titles, so a page
   * may hold fewer results than TMDB's.
   * @throws Error before any request when `type` isn't `movie` or `tv`
   */
  advancedSearch = async (query: string, options: TmdbSearchOptions = {}): Promise<ISearch<IMovieResult>> => {
    const { type, year, page = 1 } = options;
    if (type !== undefined && !isMediaType(type)) throw new Error(`advancedSearch: type must be 'movie' or 'tv'`);
    if (!type) {
      const { data, results } = await tmdbMultiSearch(this.get, query, page);
      const ofYear = year ? results.filter((result) => releaseYear(result) === String(year)) : results;
      return tmdbPage(
        data,
        page,
        ofYear.map((result) => mapTmdbResult(result))
      );
    }
    const data = await this.get(
      `/search/${type}?language=en-US&page=${page}&include_adult=false&query=${encodeURIComponent(query)}` +
        (year ? `&${yearParam(type)}=${year}` : '')
    );
    return tmdbPage(
      data,
      page,
      (data?.results ?? []).map((result: any) => mapTmdbResult(result, type))
    );
  };

  /**
   * Movies or shows without a query, TMDB's discover: by `sort`, of a year, with `genres`, and for
   * shows of a `status`.
   * @throws Error before any request when `type` isn't `movie` or `tv`, a genre isn't a TMDB genre
   * id, or a `status` can't be filtered by
   */
  discover = async (options: TmdbDiscoverOptions): Promise<ISearch<IMovieResult>> => {
    const { type, sort = 'popularity.desc', year, genres, page = 1 } = options;
    if (!isMediaType(type)) throw new Error(`discover: type must be 'movie' or 'tv'`);
    const params = [`language=en-US`, `page=${page}`, 'include_adult=false', `sort_by=${encodeURIComponent(sort)}`];
    if (year) params.push(`${yearParam(type)}=${year}`);
    if (genres?.length) {
      if (!genres.every((genre) => Number.isInteger(genre))) throw new Error('discover: genres must be TMDB genre ids');
      params.push(`with_genres=${genres.join(',')}`);
    }
    const status = 'status' in options ? options.status : undefined;
    if (status !== undefined) {
      const filter = type === 'tv' ? TMDB_SHOW_STATUS_FILTERS[status] : undefined;
      if (!filter)
        throw new Error(`discover: TMDB can't filter ${type === 'tv' ? 'shows' : 'movies'} by status ${status}`);
      params.push(`with_status=${encodeURIComponent(filter)}`);
    }
    const data = await this.get(`/discover/${type}?${params.join('&')}`);
    return tmdbPage(
      data,
      page,
      (data?.results ?? []).map((result: any) => mapTmdbResult(result, type))
    );
  };

  /**
   * TMDB info with every season and episode. `id` is always the TMDB id. When the title is found on
   * the provider, `providerId` is the provider's media id and episodes carry provider episode ids;
   * with no match (or a failing provider) both are unset and the TMDB metadata is still returned.
   * matchProviderEpisodes(fetchTmdbInfo(...)) in one call, without its provider errors: apps that
   * need to tell a failing provider from a missing title call those two.
   * @param mediaId TMDB id
   * @param type `movie`, or anything else for a show
   */
  override fetchMediaInfo = async (mediaId: string, type: string): Promise<IMovieInfo> => {
    const info = await this.fetchTmdbInfo(mediaId, type);
    return this.matchProviderEpisodes(info).catch((error: unknown) => {
      if (error instanceof MetaError && error.source === 'provider') return info;
      throw error;
    });
  };

  /**
   * TMDB info with every season and episode, without the provider: no search and no scrape, so an
   * info page can show it as soon as TMDB answers. Episodes have no provider ids; pass the result to
   * matchProviderEpisodes for them.
   * @param mediaId TMDB id
   * @param type `movie`, or anything else for a show
   */
  fetchTmdbInfo = async (mediaId: string, type: string): Promise<IMovieInfo> => {
    const mediaType: TmdbMediaType = type.toLowerCase() === 'movie' ? 'movie' : 'tv';
    try {
      const { data } = await metaHttp.get(
        tmdbUrl(
          `/${mediaType}/${mediaId}?language=en-US&append_to_response=${TMDB_INFO_APPEND},external_ids,similar`,
          this.apiKey
        )
      );

      const info: IMovieInfo = {
        id: mediaId,
        ...mapTmdbInfo(data, mediaType),
        directors: data?.credits?.crew
          ?.filter((crew: { job: string }) => crew.job === 'Director')
          .map((crew: { name: string }) => crew.name),
        writers: data?.credits?.crew
          ?.filter((crew: { job: string }) => crew.job === 'Screenplay')
          .map((crew: { name: string }) => crew.name),
        actors: data?.credits?.cast?.map((cast: { name: string }) => cast.name),
        mappings: { imdb: data?.external_ids?.imdb_id || undefined, tmdb: data?.id || undefined },
        similar: mapTmdbResults(data?.similar, mediaType),
      };

      const totalSeasons = info.totalSeasons || 0;
      if (mediaType === 'tv' && totalSeasons > 0) {
        info.nextAiringEpisode = data?.next_episode_to_air
          ? {
              season: data.next_episode_to_air?.season_number || undefined,
              episode: data.next_episode_to_air?.episode_number || undefined,
              releaseDate: data.next_episode_to_air?.air_date || undefined,
              title: data.next_episode_to_air?.name || undefined,
              description: data.next_episode_to_air?.overview || undefined,
              runtime: data.next_episode_to_air?.runtime || undefined,
            }
          : undefined;
        info.seasons = await this.fetchSeasons(mediaId, totalSeasons);
      } else {
        info.seasons = [
          {
            season: 1,
            image: tmdbImageSizes(data?.poster_path),
            episodes: [
              {
                // Set by matchProviderEpisodes
                id: undefined,
                url: undefined,
                uniqueId: `${mediaId}-${mediaType}-s1-e1`,
                title: data.title || data.original_title,
                number: 1,
                episode: 1,
                season: 1,
                releaseDate: data.release_date,
                description: data.overview,
                image: tmdbImageSizes(data?.backdrop_path),
              },
            ],
          },
        ];
      }
      return info;
    } catch (err) {
      throw MetaError.from('tmdb', err);
    }
  };

  /**
   * `info` (fetchTmdbInfo's) with the provider's ids: finds the title on the provider, then gives
   * each episode the provider's id and url for it. With no match, `info` comes back as it was. A
   * failing provider rejects (see matchProvider); fetchTmdbInfo's info doesn't depend on it.
   */
  matchProviderEpisodes = async (info: IMovieInfo): Promise<IMovieInfo> => {
    const isMovie = info.type === TvType.MOVIE;
    const match = await this.matchProvider(info.title as string, {
      type: isMovie ? TvType.MOVIE : TvType.TVSERIES,
      totalSeasons: info.totalSeasons,
      totalEpisodes: info.totalEpisodes,
      year: Number(/^\d{4}/.exec(info.releaseDate ?? '')?.[0]) || undefined,
    });
    if (!match) return info;

    const providerEpisodes = match.info.episodes as any[] | undefined;
    // A movie, or a show TMDB lists without seasons, is one episode: the provider's first
    const single = isMovie || !info.totalSeasons;
    const providerEpisode = (season: number, number?: number) =>
      single
        ? providerEpisodes?.[0]
        : providerEpisodes?.find((episode) => episode.season === season && episode.number === number);
    return {
      ...info,
      providerId: match.id,
      ...(isMovie ? { episodeId: providerEpisodes?.[0]?.id } : {}),
      seasons: info.seasons?.map((season) => ({
        ...season,
        episodes: season.episodes?.map((episode) => {
          const fromProvider = providerEpisode(season.season, episode.number);
          return { ...episode, id: fromProvider?.id, url: fromProvider?.url || undefined };
        }),
      })),
    };
  };

  /**
   * Every season of a show, fetched together. A season whose request fails keeps its place, with no
   * episodes and `failed` set, so the other seasons (and the season indexes apps store) survive it.
   */
  private fetchSeasons = async (mediaId: string, totalSeasons: number): Promise<IMovieSeason[]> => {
    const seasonNumbers = Array.from({ length: totalSeasons }, (_, index) => index + 1);
    const responses = await Promise.allSettled(
      seasonNumbers.map((season) => metaHttp.get(tmdbUrl(`/tv/${mediaId}/season/${season}`, this.apiKey)))
    );
    const failure = responses.find((response): response is PromiseRejectedResult => response.status === 'rejected');
    if (failure && responses.every((response) => response.status === 'rejected')) throw failure.reason;

    return responses.map((response, index): IMovieSeason => {
      const season = index + 1;
      if (response.status === 'rejected') return { season, episodes: [], failed: true };
      const seasonData = response.value.data;
      const tmdbEpisodes: any[] = seasonData?.episodes ?? [];

      return {
        season,
        image: tmdbImageSizes(seasonData?.poster_path),
        episodes: tmdbEpisodes.map(
          (episode): IMovieEpisode => ({
            // Set by matchProviderEpisodes
            id: undefined,
            url: undefined,
            uniqueId: `${mediaId}-tv-s${episode.season_number}-e${episode.episode_number}`,
            title: episode.name,
            number: episode.episode_number,
            episode: episode.episode_number,
            season: episode.season_number,
            releaseDate: episode.air_date,
            description: episode.overview,
            image: tmdbImageSizes(episode?.still_path),
          })
        ),
        isReleased: !(tmdbEpisodes[0]?.air_date > new Date().toISOString()),
      };
    });
  };

  /**
   * Find the title on the provider and fetch the provider's info for it. Returns nothing when no
   * search result matches. A failing provider rejects with a provider MetaError whose cause is a
   * ProviderError, so apps can tell "not on this provider" from "offline" or "provider broken"
   * (and don't cache a failure as a missing title).
   */
  private matchProvider = async (
    title: string,
    extraData: TitleHints
  ): Promise<{ id: string; info: IMovieInfo | IAnimeInfo } | undefined> => {
    try {
      const id = await this.findIdFromTitle(title, extraData);
      if (!id) return undefined;
      return { id, info: await this.provider.fetchMediaInfo(id) };
    } catch (err) {
      throw MetaError.from('provider', ProviderError.from(err, { provider: this.provider.name }));
    }
  };

  /** The id of the provider's search result for the title, checked against TMDB's year and season count. */
  private findIdFromTitle = async (title: string, extraData: TitleHints): Promise<string | undefined> => {
    const findMedia = (await this.provider.search(searchTerm(title).toLowerCase())) as ISearch<IAnimeResult>;

    // Drop results whose type, year (±1) or season count (±2) contradicts TMDB. Results that don't
    // report a type, year or season count stay as candidates.
    const yearOf = (result: IAnimeResult) => Number(/\b(\d{4})\b/.exec(String(result.releaseDate ?? ''))?.[1]);
    const yearGap = (result: IAnimeResult) => {
      const year = yearOf(result);
      return year && extraData.year ? Math.abs(year - extraData.year) : undefined;
    };
    const checkType = extraData.type === TvType.MOVIE || extraData.type === TvType.TVSERIES;
    const checkSeasons = extraData.type === TvType.TVSERIES && Boolean(extraData.totalSeasons);
    const candidates = (findMedia?.results ?? []).filter((result) => {
      if (checkType && result.type && (result.type as string) !== extraData.type) return false;
      const gap = yearGap(result);
      if (gap !== undefined && gap > 1) return false;

      const seasons = result.seasons;
      if (checkSeasons && typeof seasons === 'number') {
        return seasons >= extraData.totalSeasons! - 2 && seasons <= extraData.totalSeasons! + 2;
      }
      return true;
    });

    // Closest title first; between equally close titles, the exact year, then ±1, then unknown.
    const match = bestTitleMatch([title], candidates, MIN_TITLE_SIMILARITY, {
      compare: (a, b) => b.similarity - a.similarity || (yearGap(a.result) ?? 2) - (yearGap(b.result) ?? 2),
    });
    return match?.id || undefined;
  };

  override fetchEpisodeSources = (id: string, ...args: any): Promise<ISource> =>
    callProvider(this.provider, 'episode sources', () => this.provider.fetchEpisodeSources(id, ...args));

  override fetchEpisodeServers = (episodeId: string, ...args: any): Promise<IEpisodeServer[]> =>
    callProvider(this.provider, 'episode servers', () => this.provider.fetchEpisodeServers(episodeId, ...args));

  /** GET a TMDB list; failures as a TMDB MetaError. */
  private get = async (path: string) => {
    try {
      return (await metaHttp.get(tmdbUrl(path, this.apiKey))).data;
    } catch (err) {
      throw MetaError.from('tmdb', err);
    }
  };
}

export default TMDB;
