import {
  type ISearch,
  type IAnimeInfo,
  type IAnimeResult,
  type ISource,
  type IEpisodeServer,
  type SubOrDub,
  type ProviderContext,
  type ProviderConfig,
  type IAnimeEpisode,
  type MediaFormat,
} from '../../../models';
import { mapLimit } from '../../common/concurrency';
import { providerError } from '../../common/errors';
import { toMediaStatus } from '../../common/media-status';
import { pickServer, serverName } from '../../common/servers';
import { PAGE_TTL_MS, ttlCache } from '../../common/ttl-cache';

// How the site works, and how to check it again when it breaks: reanime.md in this folder.

/** An anime's AniList and MAL ids by its ReAnime id: the site lists an episode's servers by them. */
interface AnimeIds {
  anilistId: number;
  malId?: number;
}

/** A server the site's flix API lists: one per server name and audio. */
interface FlixServer {
  serverName: string;
  dataLink: string;
  dataType: 'sub' | 'dub' | string;
}

// Kept at the top level, so they outlive one provider instance (apps build one per query): info
// leaves the ids here for servers, and servers leave the episode's list here for sources.
const animeIds = ttlCache<AnimeIds>({ ttlMs: PAGE_TTL_MS, maxEntries: 32, keep: (ids) => !!ids?.anilistId });
const serverLists = ttlCache<FlixServer[]>({ ttlMs: PAGE_TTL_MS, maxEntries: 16, keep: (list) => list.length > 0 });

const EPISODES_PER_PAGE = 100;

export function createReanime(ctx: ProviderContext, customBaseURL?: string) {
  const { axios, enums, createCustomBaseUrl, extractors, PolyURL, USER_AGENT } = ctx;
  const { SubOrDub: SubOrDubEnum } = enums;

  const baseUrl = createCustomBaseUrl('https://reanime.cz', customBaseURL);
  const apiBase = `${baseUrl}/api/v1`;

  const config: ProviderConfig = {
    name: 'ReAnime',
    languages: 'en',
    classPath: 'ANIME.ReAnime',
    logo: 'https://reanime.cz/favicon-32x32.png',
    baseUrl,
    isNSFW: false,
    // Its streams don't play yet: enc-dec.app's FlixCloud playlists keep the AES key relative (reanime.md).
    isWorking: false,
    isDubAvailableSeparately: true,
  };

  const hdrs = (referer?: string): Record<string, string> => ({
    'User-Agent': USER_AGENT,
    'Accept': 'application/json',
    'Referer': referer ?? `${baseUrl}/`,
  });

  const pickTitle = (t: any): string => t?.english || t?.romaji || t?.native || '';
  const pickCover = (c: any): string => c?.extra_large || c?.large || c?.medium || '';
  const watchUrl = (animeId: string, epNumber: string | number, lang: string) =>
    `${baseUrl}/watch/${animeId}?ep=${epNumber}&lang=${lang}`;

  /** `<anime id>/<episode number>`, as fetchAnimeInfo builds episode ids. */
  const parseEpisodeId = (episodeId: string) => {
    const slash = episodeId.lastIndexOf('/');
    const animeId = episodeId.slice(0, slash);
    const epNumber = episodeId.slice(slash + 1);
    if (slash <= 0 || !/^\d+(\.\d+)?$/.test(epNumber)) {
      throw providerError(`[ReAnime] Not an episode id: ${episodeId} (expected <anime id>/<episode number>)`, {
        kind: 'not-found',
        provider: config.name,
      });
    }
    return { animeId, epNumber };
  };

  const idsOf = (anime: any): AnimeIds => ({
    anilistId: Number(anime?.anilist_id) || 0,
    malId: Number(anime?.mal_id) || undefined,
  });

  const loadAnime = async (id: string) =>
    (await axios.get(`${apiBase}/anime/${id}`, { headers: hdrs(`${baseUrl}/anime/${id}`) })).data;

  const search = async (query: string, page: number = 1, limit: number = 20): Promise<ISearch<IAnimeResult>> => {
    const offset = (page - 1) * limit;
    const { data } = await axios.get(`${apiBase}/search`, {
      params: { q: query, limit, offset },
      headers: hdrs(),
    });

    const total: number = data.total ?? 0;
    const results: IAnimeResult[] = (data.results ?? []).map(
      (item: any): IAnimeResult => ({
        id: item.anime_id,
        title: pickTitle(item.title),
        url: `${baseUrl}/anime/${item.anime_id}`,
        image: pickCover(item.cover_image),
        type: item.format as MediaFormat,
        status: toMediaStatus(item.status),
        genres: item.genres ?? [],
        sub: item.subbed ?? 0,
        dub: item.dubbed ?? 0,
      })
    );

    return {
      currentPage: page,
      hasNextPage: offset + limit < total,
      totalResults: total,
      results,
    };
  };

  const toEpisode = (animeId: string, ep: any): IAnimeEpisode => ({
    id: `${animeId}/${ep.episode_number}`,
    number: ep.episode_number,
    title: ep.title || `Episode ${ep.episode_number}`,
    description: ep.description || undefined,
    image: ep.thumbnail || undefined,
    releaseDate: ep.aired || undefined,
    isFiller: ep.is_filler ?? false,
    isSubbed: ep.subbed ?? false,
    isDubbed: ep.dubbed ?? false,
    url: `${baseUrl}/watch/${animeId}?ep=${ep.episode_number}`,
  });

  const episodePage = async (animeId: string, page: number) =>
    (
      await axios.get(`${apiBase}/anime/${animeId}/episodes`, {
        params: { page, limit: EPISODES_PER_PAGE },
        headers: hdrs(`${baseUrl}/anime/${animeId}`),
      })
    ).data;

  /** Every episode: the first page tells how many pages there are, and the rest load three at a time. */
  const fetchEpisodes = async (animeId: string, firstPage: any): Promise<IAnimeEpisode[]> => {
    const pages: number[] = [];
    for (let page = 2; page <= (Number(firstPage?.totalPages) || 1); page++) pages.push(page);
    const rest = await mapLimit(pages, 3, async (page) => (await episodePage(animeId, page)).data ?? []);
    return [firstPage?.data ?? [], ...rest].flat().map((ep: any) => toEpisode(animeId, ep));
  };

  const fetchAnimeInfo = async (id: string): Promise<IAnimeInfo> => {
    // The anime and its first page of episodes don't depend on each other.
    const [animeLoad, firstPageLoad] = await Promise.allSettled([loadAnime(id), episodePage(id, 1)]);
    if (animeLoad.status === 'rejected') throw animeLoad.reason;
    if (firstPageLoad.status === 'rejected') throw firstPageLoad.reason;
    const anime = animeLoad.value;

    const ids = idsOf(anime);
    if (ids.anilistId) animeIds.get(id, async () => ids);

    const info: IAnimeInfo = {
      id: anime.anime_id ?? id,
      title: pickTitle(anime.title),
      url: `${baseUrl}/anime/${id}`,
      image: pickCover(anime.cover_image),
      cover: anime.banner_image || undefined,
      description: anime.description?.replace(/<[^>]*>/g, '').trim(),
      status: toMediaStatus(anime.status),
      type: anime.format as MediaFormat,
      releaseDate: anime.season_year ? String(anime.season_year) : undefined,
      genres: anime.genres ?? [],
      studios: (anime.studios ?? []).filter((s: any) => s.is_main).map((s: any) => s.name),
      totalEpisodes: anime.episodes_total || anime.subbed || 0,
      malId: ids.malId,
      sub: anime.subbed ?? 0,
      dub: anime.dubbed ?? 0,
      hasSub: (anime.subbed ?? 0) > 0,
      hasDub: (anime.dubbed ?? 0) > 0,
    };

    info.episodes = await fetchEpisodes(id, firstPageLoad.value);
    return info;
  };

  /** The episode's servers, for every audio, from the site's flix API. */
  const listServers = async (animeId: string, epNumber: string): Promise<FlixServer[]> => {
    const ids = await animeIds.get(animeId, async () => idsOf(await loadAnime(animeId)));
    if (!ids.anilistId) {
      throw providerError(`[ReAnime] ${animeId} has no AniList id, which the site lists servers by`, {
        kind: 'not-found',
        provider: config.name,
      });
    }
    const url = `${baseUrl}/api/flix/${ids.anilistId}/${epNumber}${ids.malId ? `?mal=${ids.malId}` : ''}`;
    return serverLists.get(url, async () => {
      const { data } = await axios.get(url, {
        headers: { ...hdrs(watchUrl(animeId, epNumber, 'sub')), Accept: '*/*' },
      });
      return Array.isArray(data?.servers) ? data.servers : [];
    });
  };

  /** @param episodeId `<anime id>/<episode number>` */
  const fetchEpisodeServers = async (
    episodeId: string,
    subOrDub: SubOrDub = SubOrDubEnum.SUB
  ): Promise<IEpisodeServer[]> => {
    const { animeId, epNumber } = parseEpisodeId(episodeId);
    const isDub = subOrDub === SubOrDubEnum.DUB;
    const audio = isDub ? 'dub' : 'sub';

    return (await listServers(animeId, epNumber))
      .filter((s) => s.serverName && s.dataLink && s.dataType === audio)
      .map((s) => ({
        name: serverName('flixcloud', s.serverName),
        // The site asks FlixCloud for the dub with &a=1; the sub and dub servers share a link.
        url: isDub ? `${s.dataLink}${s.dataLink.includes('?') ? '&' : '?'}a=1` : s.dataLink,
        label: s.serverName,
        isDub,
      }));
  };

  /**
   * @param episodeId `<anime id>/<episode number>`
   * @param server a server name from fetchEpisodeServers, or the start of one; the first server when omitted
   * @param subOrDub default `SubOrDub.SUB`
   */
  const fetchEpisodeSources = async (
    episodeId: string,
    server?: string,
    subOrDub: SubOrDub = SubOrDubEnum.SUB
  ): Promise<ISource> => {
    const { animeId, epNumber } = parseEpisodeId(episodeId);
    const lang = subOrDub === SubOrDubEnum.DUB ? 'dub' : 'sub';
    const picked = pickServer(await fetchEpisodeServers(episodeId, subOrDub), server);
    return extractors.FlixCloud(ctx).extract(new PolyURL(picked.url), watchUrl(animeId, epNumber, lang));
  };

  return {
    ...config,
    search,
    fetchAnimeInfo,
    fetchEpisodeServers,
    fetchEpisodeSources,
  };
}

export type ReAnimeProviderInstance = ReturnType<typeof createReanime>;
