import {
  type ISearch,
  type IAnimeInfo,
  type IAnimeResult,
  type IAnimeEpisode,
  type ISource,
  type IEpisodeServer,
  type Intro,
  type MediaFormat,
  type SubOrDub,
  type ProviderContext,
  type ProviderConfig,
  type ProviderCapabilities,
} from '../../../models';
import { errorStatus, providerError } from '../../common/errors';
import { toMediaStatus } from '../../common/media-status';
import { pickServer, serverName } from '../../common/servers';
import { PAGE_TTL_MS, ttlCache } from '../../common/ttl-cache';

// ani.pm (anipm.pk), a React app over a JSON API; plain requests, no sign-in, no captcha.
// - search: /api/anime/catalog?q= (what its /anime?q= browse page asks; the search box's
//   /api/anime/search is disallowed by robots.txt), info and episodes: /api/anime/series/<id>, or
//   /api/anime/ani/<AniList id> for titles it only has from AniList. robots.txt allows both.
// - servers: /api/anime/playback-bootstrap/<settlar|anilist>/<id>?ep=&lang= (selection, skip times,
//   burned-in subtitle flags), then /api/anime/settlar/session per subtitle channel, and the beta
//   server's /api/anime/beta-server/<AniList id>/copy; each gives a Settlar embed URL. robots.txt
//   disallows all three (`Disallow: /api/`); the user chose to use them anyway (2026-12-09).
// - sources: the Settlar extractor (src/extractors/settlar.ts).
// - Not used: /api/anime/anipm-server (its packages listed no playlists) and the bootstrap's
//   `backupEmbed` (unavailable on every title tried).

/** A title as the catalog, series and relations answers list it. */
interface SiteTitle {
  id?: number | string;
  /** `settlar` for the site's own series, `anilist` for titles it only knows from AniList. */
  source?: string;
  routeId?: string;
  title?: string;
  native?: string;
  poster?: string;
  banner?: string;
  year?: number;
  score?: number;
  status?: string;
  type?: string;
  relation?: string;
  [field: string]: unknown;
}

/** The formats MediaFormat has, by the site's spelling upper-cased with underscores ("TV Special"). */
const FORMATS = new Set(['TV', 'TV_SHORT', 'TV_SPECIAL', 'MOVIE', 'SPECIAL', 'OVA', 'ONA', 'MUSIC']);

/** Title ids: the site's series id (`6351`), or `ani:<AniList id>` for a title it only knows from AniList. */
const TITLE_ID = /^(ani:)?([1-9]\d{0,9})$/;
/** Episode ids: `<title id>/<episode number>`. */
const EPISODE_ID = /^(ani:)?([1-9]\d{0,9})\/([1-9]\d{0,4})$/;

/** An episode's servers for one audio, and the opening and ending the site skips. */
interface Playback {
  servers: IEpisodeServer[];
  intro?: Intro;
  outro?: Intro;
}

const isEmbed = (url: unknown): url is string =>
  typeof url === 'string' && /^https:\/\/embed\.settlar\.io\/embed\/v1\?t=[^&#\s]+$/.test(url);

// Kept at the top level, so they outlive one provider instance (apps build one per query): info
// leaves a title's AniList id here, which its beta server is keyed by, and servers leave an
// episode's servers (embed URLs that last hours) for the sources call that follows.
const anilistIds = ttlCache<number>({ ttlMs: PAGE_TTL_MS, maxEntries: 32, keep: (id) => id > 0 });
const playbacks = ttlCache<Playback>({ ttlMs: PAGE_TTL_MS, maxEntries: 16, keep: (p) => p.servers.length > 0 });

export function createAniPm(ctx: ProviderContext, customBaseURL?: string) {
  const { axios, enums, createCustomBaseUrl, extractors, PolyURL, USER_AGENT } = ctx;
  const { SubOrDub: SubOrDubEnum } = enums;

  const baseUrl = createCustomBaseUrl('https://anipm.pk', customBaseURL);

  const config: ProviderConfig = {
    name: 'AniPm',
    languages: 'en',
    classPath: 'ANIME.AniPm',
    logo: 'https://anipm.pk/favicon-32x32.png',
    baseUrl,
    isNSFW: false,
    isWorking: true,
    isDubAvailableSeparately: true,
  };

  const hdrs = (referer: string): Record<string, string> => ({
    'User-Agent': USER_AGENT,
    'Accept': 'application/json',
    'Referer': referer,
  });

  const isAniList = (title: SiteTitle) => title.source === 'anilist';
  const titleId = (title: SiteTitle) => `${isAniList(title) ? 'ani:' : ''}${title.id}`;
  /** The title's page: `/anime/<route id>`, or `/ani/<route id>` for an AniList-only title. */
  const titleUrl = (title: SiteTitle) =>
    `${baseUrl}/${isAniList(title) ? 'ani' : 'anime'}/${title.routeId || title.id}`;

  /**
   * A site path as an absolute URL. robots.txt allows `/api/anime/cover` (posters and banners) but
   * no other `/api/` path, so an image elsewhere under `/api/` (episode stills) is left out.
   */
  const siteImage = (path: unknown): string | undefined => {
    if (typeof path !== 'string' || !path) return undefined;
    if (/^https?:\/\//.test(path)) return path;
    if (!path.startsWith('/')) return undefined;
    if (path.startsWith('/api/') && !path.startsWith('/api/anime/cover?')) return undefined;
    return `${baseUrl}${path}`;
  };

  const toFormat = (type: unknown): MediaFormat | undefined => {
    const format =
      typeof type === 'string'
        ? type
            .trim()
            .toUpperCase()
            .replace(/[\s-]+/g, '_')
        : '';
    return FORMATS.has(format) ? (format as MediaFormat) : undefined;
  };

  const count = (value: unknown): number => (typeof value === 'number' && value > 0 ? value : 0);

  const toResult = (title: SiteTitle): IAnimeResult => ({
    id: titleId(title),
    title: title.title || title.native || '',
    japaneseTitle: title.native || undefined,
    url: titleUrl(title),
    image: siteImage(title.poster),
    cover: siteImage(title.banner),
    type: toFormat(title.type),
    status: toMediaStatus(title.status),
    releaseDate: title.year ? String(title.year) : undefined,
    rating: typeof title.score === 'number' ? title.score : undefined,
    sub: count(title.subCount),
    dub: count(title.dubCount),
    totalEpisodes: count(title.episodeCount) || undefined,
  });

  /**
   * @param query the title to look for
   * @param page counts from 1; the site answers 30 titles a page
   */
  const search = async (query: string, page: number = 1): Promise<ISearch<IAnimeResult>> => {
    // What the site's browse page (/anime?q=) asks for. Its search box uses /api/anime/search,
    // which robots.txt disallows.
    const { data } = await axios.get(`${baseUrl}/api/anime/catalog`, {
      params: { q: query, beta: '1', page },
      headers: hdrs(`${baseUrl}/anime?q=${encodeURIComponent(query)}`),
    });
    const items: SiteTitle[] = Array.isArray(data?.items) ? data.items : [];
    return {
      currentPage: page,
      hasNextPage: data?.hasNextPage === true,
      totalPages: count(data?.lastPage) || undefined,
      totalResults: typeof data?.total === 'number' ? data.total : undefined,
      results: items.filter((item) => item?.id != null).map(toResult),
    };
  };

  const parseTitleId = (id: string) => {
    const match = TITLE_ID.exec(String(id).trim());
    if (!match) {
      throw providerError(`[AniPm] Not a title id: ${id} (expected <series id> or ani:<AniList id>)`, {
        kind: 'not-found',
        provider: config.name,
      });
    }
    return { anilist: !!match[1], siteId: match[2]! };
  };

  const toEpisode = (id: string, pageUrl: string, ep: any): IAnimeEpisode => ({
    id: `${id}/${ep.number}`,
    number: ep.number,
    title: ep.title || undefined,
    description: ep.description || undefined,
    image: siteImage(ep.thumbnail),
    releaseDate: ep.aired || undefined,
    isSubbed: ep.sub === true,
    isDubbed: ep.dub === true,
    url: `${pageUrl}/episode-${ep.number}`,
  });

  /**
   * The title with every episode, from one request.
   *
   * @param id a search result's id: the series id, or `ani:<AniList id>`
   */
  const fetchAnimeInfo = async (id: string): Promise<IAnimeInfo> => {
    const { anilist, siteId } = parseTitleId(id);
    const { data: anime } = await axios.get(`${baseUrl}/api/anime/${anilist ? 'ani' : 'series'}/${siteId}`, {
      params: { routes: 'e4' },
      headers: hdrs(`${baseUrl}/${anilist ? 'ani' : 'anime'}/${siteId}`),
    });
    if (!anime || typeof anime !== 'object' || anime.id == null || !Array.isArray(anime.episodes)) {
      throw providerError(`[AniPm] The site answered ${id} without a title and its episodes`, {
        provider: config.name,
      });
    }

    const result = toResult(anime);
    const pageUrl = result.url!;
    const anilistId = Number(anime.anilistId) || 0;
    if (anilistId) anilistIds.get(result.id, async () => anilistId);
    const sub = count(anime.subCount);
    const dub = count(anime.dubCount);
    const synonyms: string[] = Array.isArray(anime.providerTitles)
      ? anime.providerTitles.filter((name: unknown) => typeof name === 'string' && name && name !== anime.title)
      : [];
    const next = anime.nextAiring;

    return {
      ...result,
      // The full-width banner the title page shows, else the site's cover-sized one.
      cover: siteImage(anime.heroBackdrop) ?? result.cover,
      description: typeof anime.synopsis === 'string' ? anime.synopsis.trim() || undefined : undefined,
      season: typeof anime.season === 'string' ? anime.season.toUpperCase() : undefined,
      startDate: anime.startDate ?? undefined,
      duration: count(anime.duration) || undefined,
      genres: Array.isArray(anime.genres) ? anime.genres : [],
      studios: Array.isArray(anime.studios) ? anime.studios : [],
      synonyms: Array.from(new Set(synonyms)),
      malId: anime.malId != null ? Number(anime.malId) || undefined : undefined,
      anilistId: anilistId || undefined,
      totalEpisodes: count(anime.episodeCount) || anime.episodes.length,
      sub,
      dub,
      hasSub: sub > 0,
      hasDub: anime.hasDub === true || dub > 0,
      nextAiringEpisode:
        next && typeof next.airingAt === 'number'
          ? { airingTime: next.airingAt, timeUntilAiring: next.timeUntil, episode: next.episode }
          : undefined,
      relations: (Array.isArray(anime.relations) ? anime.relations : [])
        .filter((relation: SiteTitle) => relation?.id != null)
        .map((relation: SiteTitle) => ({ ...toResult(relation), relationType: relation.relation || undefined })),
      episodes: anime.episodes
        .filter((ep: any) => typeof ep?.number === 'number' && Number.isFinite(ep.number))
        .map((ep: any) => toEpisode(titleId(anime), pageUrl, ep)),
    };
  };

  /** `<title id>/<episode number>`, as fetchAnimeInfo builds episode ids. */
  const parseEpisodeId = (episodeId: string) => {
    const match = EPISODE_ID.exec(String(episodeId).trim());
    if (!match) {
      throw providerError(`[AniPm] Not an episode id: ${episodeId} (expected <title id>/<episode number>)`, {
        kind: 'not-found',
        provider: config.name,
      });
    }
    return { titleKey: `${match[1] ? 'ani:' : ''}${match[2]}`, anilist: !!match[1], siteId: match[2]!, ep: match[3]! };
  };

  /**
   * The episode's servers for one audio, with its opening and ending: the site's default server
   * (one per subtitle channel it offers: soft, and burned-in when it has them) and its beta
   * server, each a Settlar embed URL. None when the episode has neither for the audio.
   */
  const loadPlayback = async (episodeId: string, lang: 'sub' | 'dub'): Promise<Playback> => {
    const { titleKey, anilist, siteId, ep } = parseEpisodeId(episodeId);
    const isDub = lang === 'dub';
    const headers = hdrs(`${baseUrl}/`);
    const beta = (anilistId: number) =>
      axios
        .get(`${baseUrl}/api/anime/beta-server/${anilistId}/copy`, { params: { ep, lang }, headers })
        .then(({ data }) => (typeof data?.player === 'string' ? (data.player as string) : null));

    // The beta server is keyed by the AniList id: when fetchAnimeInfo left it here (or the title
    // is an AniList one), ask for it alongside the bootstrap.
    const knownAnilistId = anilist ? Number(siteId) : await anilistIds.get(titleKey, async () => 0);
    const [bootLoad, betaFirst] = await Promise.allSettled([
      axios
        .get(`${baseUrl}/api/anime/playback-bootstrap/${anilist ? 'anilist' : 'settlar'}/${siteId}`, {
          params: { ep, lang },
          headers,
        })
        .then(({ data }) => data),
      knownAnilistId ? beta(knownAnilistId) : Promise.resolve(null),
    ]);
    // Titles the site only has from AniList have no bootstrap (a 404): only the beta server plays them.
    const boot = bootLoad.status === 'fulfilled' ? bootLoad.value : null;
    const anilistId = knownAnilistId || Number(boot?.anipmPackages?.anilistId ?? boot?.core?.anilistId) || 0;

    // The subtitle channels the site offers for the audio (`sub`, and `subhard` when it has the
    // subtitles burned in), in the order it picks them: the burned-in one first when the episode
    // says so (`subhardFirst`), or when it is the only one (`hardOnly`).
    const flags = boot?.anipmPackages?.episodes?.[ep] ?? {};
    const hard = isDub ? flags.dubhard === true : flags.subhard === true;
    const channels = !hard
      ? [lang]
      : flags.hardOnly === true
        ? [`${lang}hard`]
        : !isDub && flags.subhardFirst === true
          ? [`${lang}hard`, lang]
          : [lang, `${lang}hard`];
    // A bootstrap for an audio the episode lacks falls back to the other one: no default servers then.
    const selection =
      boot?.effectiveLanguage === lang && typeof boot?.settlarSelection === 'string' ? boot.settlarSelection : '';

    const [sessions, betaLoad] = await Promise.all([
      Promise.allSettled(
        (selection ? channels : []).map((channel) =>
          axios
            .get(`${baseUrl}/api/anime/settlar/session`, {
              params: { selection, provider: 'anipm', ep, channel, telemetry: '0' },
              headers,
            })
            .then(({ data }) => ({ channel, embedUrl: data?.embedUrl as string }))
        )
      ),
      betaFirst.status === 'fulfilled' && betaFirst.value
        ? Promise.resolve(betaFirst.value)
        : anilistId && !knownAnilistId
          ? beta(anilistId).catch(() => null)
          : Promise.resolve(null),
    ]);

    const servers: IEpisodeServer[] = [];
    for (const session of sessions) {
      if (session.status !== 'fulfilled' || !isEmbed(session.value.embedUrl)) continue;
      const label = session.value.channel.endsWith('hard') ? 'Default hard subs' : 'Default soft subs';
      servers.push({ name: serverName('settlar', label), url: session.value.embedUrl, label, isDub });
    }
    if (isEmbed(betaLoad)) servers.push({ name: serverName('settlar', 'Beta'), url: betaLoad!, label: 'Beta', isDub });

    if (!servers.length) {
      // A 404 is the site saying the episode has no bootstrap (AniList-only titles never do).
      if (bootLoad.status === 'rejected' && errorStatus(bootLoad.reason) !== 404) throw bootLoad.reason;
      const failed = sessions.find((session) => session.status === 'rejected');
      if (failed?.status === 'rejected') throw failed.reason;
    }

    const skip = boot?.skip;
    const part = (range: any) =>
      range && Number.isFinite(range.start) && Number.isFinite(range.end)
        ? { start: range.start, end: range.end }
        : undefined;
    return { servers, intro: part(skip?.op), outro: part(skip?.ed) };
  };

  const playback = (episodeId: string, subOrDub: SubOrDub) => {
    const lang = subOrDub === SubOrDubEnum.DUB ? 'dub' : 'sub';
    return playbacks.get(`${baseUrl} ${episodeId} ${lang}`, () => loadPlayback(episodeId, lang));
  };

  /**
   * @param episodeId `<title id>/<episode number>`
   * @param subOrDub default `SubOrDub.SUB`
   */
  const fetchEpisodeServers = async (
    episodeId: string,
    subOrDub: SubOrDub = SubOrDubEnum.SUB
  ): Promise<IEpisodeServer[]> => (await playback(episodeId, subOrDub)).servers.map((server) => ({ ...server }));

  /**
   * @param episodeId `<title id>/<episode number>`
   * @param server a server name from fetchEpisodeServers, or the start of one; the first server when omitted
   * @param subOrDub default `SubOrDub.SUB`
   */
  const fetchEpisodeSources = async (
    episodeId: string,
    server?: string,
    subOrDub: SubOrDub = SubOrDubEnum.SUB
  ): Promise<ISource> => {
    const { servers, intro, outro } = await playback(episodeId, subOrDub);
    const picked = pickServer(servers, server);
    const sources = await extractors.Settlar(ctx).extract(new PolyURL(picked.url), `${baseUrl}/`);
    // The opening and ending the site skips are timed on its default server's video.
    return picked.label?.startsWith('Default') ? { ...sources, intro, outro } : sources;
  };

  return {
    ...config,
    capabilities: { aniZipEpisodes: true } as ProviderCapabilities,
    search,
    fetchAnimeInfo,
    fetchEpisodeServers,
    fetchEpisodeSources,
  };
}

export type AniPmProviderInstance = ReturnType<typeof createAniPm>;
