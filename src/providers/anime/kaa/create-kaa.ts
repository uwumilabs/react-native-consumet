import {
  type ISearch,
  type IAnimeInfo,
  type IAnimeResult,
  type IAnimeEpisode,
  type ISource,
  type IEpisodeServer,
  type MediaFormat,
  type SubOrDub,
  type ProviderContext,
  type ProviderConfig,
  type ProviderCapabilities,
  type FuzzyDate,
} from '../../../models';
import { providerError } from '../../common/errors';
import { toMediaStatus } from '../../common/media-status';
import { pickServer, serverName } from '../../common/servers';
import { PAGE_TTL_MS, ttlCache } from '../../common/ttl-cache';

// kaa.al (formerly kaa.lt), a Nuxt app over a small JSON API; plain requests, no sign-in, no captcha.
// - search: /api/anime is a cached catalog dump that ignores its query string, so it is fetched once
//   and filtered here.
// - info: /api/show/<slug>, and /api/show/<slug>/episodes?ep=<page>&lang=<locale> for the episodes.
// - servers: the episode page (/<slug>/ep-<number>-<hash>) server-renders them as
//   `servers:[{name,shortName,src}]`, each `src` an embed on krussdomi.com.
// - sources: the Krussdomi extractor (src/extractors/krussdomi.ts).

/** A title as the catalog and show answers list it. */
interface SiteTitle {
  slug?: string;
  title?: string;
  title_en?: string;
  title_original?: string;
  synopsis?: string;
  type?: string;
  year?: number;
  status?: string;
  season?: string;
  start_date?: string;
  end_date?: string;
  genres?: string[];
  locales?: string[];
  rating?: string;
  episode_duration?: number;
  poster?: SiteImage;
  banner?: SiteImage;
  watch_uri?: string;
}

/** An image the site names rather than links: `/image/<kind>/<name>.jpg`. */
interface SiteImage {
  sm?: string;
  hq?: string;
  aspectRatio?: number;
}

/** An episode as the episodes answer lists it. */
interface SiteEpisode {
  slug?: string;
  title?: string;
  episode_number?: number;
  episode_string?: string;
  thumbnail?: SiteImage;
}

/** The formats MediaFormat has, by the site's spelling (`tv`, `ona`). */
const FORMATS = new Set(['TV', 'TV_SHORT', 'TV_SPECIAL', 'MOVIE', 'SPECIAL', 'OVA', 'ONA', 'MUSIC']);

/** A title id: the show slug (`oshi-no-ko-38b7`). */
const TITLE_ID = /^[a-z0-9][a-z0-9-]{0,120}$/;
/** An episode id: `<show slug>/ep-<number>-<hash>`, the site's own episode path. */
const EPISODE_ID = /^([a-z0-9][a-z0-9-]{0,120})\/ep-(\d{1,5})-([a-z0-9]{1,16})$/;

/** The catalog, which the site answers in one piece. */
const CATALOG_TTL_MS = 10 * 60 * 1000;

const catalogs = ttlCache<SiteTitle[]>({
  ttlMs: CATALOG_TTL_MS,
  maxEntries: 1,
  keep: (titles) => titles.length > 0,
});

/** An episode's servers, keyed by the page that listed them. */
const episodeServers = ttlCache<IEpisodeServer[]>({
  ttlMs: PAGE_TTL_MS,
  maxEntries: 32,
  keep: (servers) => servers.length > 0,
});

export function createKaa(ctx: ProviderContext, customBaseURL?: string) {
  const { axios, enums, createCustomBaseUrl, extractors, PolyURL, USER_AGENT } = ctx;
  const { SubOrDub: SubOrDubEnum } = enums;

  const baseUrl = createCustomBaseUrl('https://kaa.al', customBaseURL);

  const config: ProviderConfig = {
    name: 'Kaa',
    languages: 'en',
    classPath: 'ANIME.Kaa',
    logo: `${baseUrl}/img/logo.png`,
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

  /**
   * An image the site names (`poster.hq` is `oshi-no-ko-3d13-hq`) as its URL.
   *
   * @param kind the site's own route for it: a poster, a banner and an episode's thumbnail each
   * have one, and a name under the wrong route answers 404
   */
  const siteImage = (image: SiteImage | undefined, kind: 'poster' | 'banner' | 'thumbnail'): string | undefined => {
    const name = image?.hq || image?.sm;
    return name ? `${baseUrl}/image/${kind}/${name}.jpg` : undefined;
  };

  /** A title without the quotes or brackets the site decorates some of them with. */
  const cleanTitle = (title: unknown): string => {
    if (typeof title !== 'string') return '';
    const plain = title
      .replace(/"/g, '')
      .trim()
      .replace(/^[[【]+/, '')
      .replace(/[\]】]+$/, '')
      .trim();
    return plain || title.trim();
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

  /** An ISO date the site gives (`2023-04-12T00:00:00.000Z`) as the parts FuzzyDate keeps. */
  const toFuzzyDate = (date: unknown): FuzzyDate | undefined => {
    if (typeof date !== 'string') return undefined;
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
    if (!match) return undefined;
    return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
  };

  const toResult = (title: SiteTitle): IAnimeResult => ({
    id: String(title.slug),
    title: cleanTitle(title.title) || cleanTitle(title.title_en) || cleanTitle(title.title_original),
    japaneseTitle: title.title_original || undefined,
    url: title.slug ? `${baseUrl}/${title.slug}` : undefined,
    image: siteImage(title.poster, 'poster'),
    cover: siteImage(title.banner, 'banner'),
    type: toFormat(title.type),
    status: toMediaStatus(title.status),
    releaseDate: title.year ? String(title.year) : undefined,
    totalEpisodes: undefined,
  });

  /** The whole catalog, fetched once and shared between calls. */
  const catalog = async (): Promise<SiteTitle[]> => {
    const titles = await catalogs.get(baseUrl, async () => {
      const { data } = await axios.get(`${baseUrl}/api/anime`, { headers: hdrs(`${baseUrl}/`) });
      const items: unknown = data?.result;
      if (!Array.isArray(items)) {
        throw providerError('[Kaa] The site answered its catalog without titles', { provider: config.name });
      }
      return (items as SiteTitle[]).filter((item) => typeof item?.slug === 'string' && item.slug);
    });
    return titles;
  };

  /**
   * @param query the title to look for
   * @param page counts from 1; the catalog is filtered whole, so every page holds the same results
   */
  const search = async (query: string, page: number = 1): Promise<ISearch<IAnimeResult>> => {
    const wanted = query.trim().toLowerCase();
    const titles = await catalog();
    const matches = wanted
      ? titles.filter((title) =>
          [title.title, title.title_en, title.title_original].some(
            (name) => typeof name === 'string' && name.toLowerCase().includes(wanted)
          )
        )
      : titles;
    return {
      currentPage: page,
      hasNextPage: false,
      totalResults: matches.length,
      results: page === 1 ? matches.map(toResult) : [],
    };
  };

  const parseTitleId = (id: string): string => {
    const slug = String(id).trim();
    if (!TITLE_ID.test(slug)) {
      throw providerError(`[Kaa] Not a title id: ${id} (expected the show slug)`, {
        kind: 'not-found',
        provider: config.name,
      });
    }
    return slug;
  };

  /** The locales the site offers for a title, its own first. */
  const locales = async (slug: string): Promise<string[]> => {
    const { data } = await axios.get(`${baseUrl}/api/show/${slug}/language`, { headers: hdrs(`${baseUrl}/${slug}`) });
    const list: unknown = data?.result;
    return Array.isArray(list) ? list.filter((locale): locale is string => typeof locale === 'string' && !!locale) : [];
  };

  /**
   * The title with every episode, from the show answer and its first episodes page.
   *
   * @param id a search result's id: the show slug
   */
  const fetchAnimeInfo = async (id: string): Promise<IAnimeInfo> => {
    const slug = parseTitleId(id);
    const [show, available] = await Promise.all([
      axios
        .get(`${baseUrl}/api/show/${slug}`, { headers: hdrs(`${baseUrl}/${slug}`) })
        .then(({ data }) => data as SiteTitle),
      locales(slug).catch(() => [] as string[]),
    ]);
    if (!show || typeof show !== 'object' || !show.slug) {
      throw providerError(`[Kaa] The site answered ${id} without a title`, { provider: config.name });
    }

    const language = available[0] ?? 'ja-JP';
    const { data: page } = await axios.get(`${baseUrl}/api/show/${slug}/episodes`, {
      params: { ep: 1, lang: language },
      headers: hdrs(`${baseUrl}/${slug}`),
    });
    const listed: unknown = page?.result;
    const episodes: SiteEpisode[] = Array.isArray(listed) ? listed : [];

    const result = toResult(show);
    return {
      ...result,
      description: typeof show.synopsis === 'string' ? show.synopsis.trim() || undefined : undefined,
      season: typeof show.season === 'string' ? show.season.toUpperCase() : undefined,
      startDate: toFuzzyDate(show.start_date),
      endDate: toFuzzyDate(show.end_date),
      duration: typeof show.episode_duration === 'number' ? Math.round(show.episode_duration / 60) : undefined,
      genres: Array.isArray(show.genres) ? show.genres : [],
      totalEpisodes: episodes.length || undefined,
      sub: episodes.length,
      dub: available.length > 1 ? episodes.length : 0,
      hasSub: episodes.length > 0,
      hasDub: available.length > 1,
      episodes: episodes
        .filter(
          (ep): ep is SiteEpisode & { episode_number: number; slug: string } =>
            typeof ep?.episode_number === 'number' && typeof ep.slug === 'string' && !!ep.slug
        )
        .map(
          (ep): IAnimeEpisode => ({
            id: `${slug}/ep-${ep.episode_number}-${ep.slug}`,
            number: ep.episode_number,
            title: ep.title || undefined,
            image: siteImage(ep.thumbnail, 'thumbnail'),
            url: `${baseUrl}/${slug}/ep-${ep.episode_number}-${ep.slug}`,
          })
        ),
    };
  };

  /** `<show slug>/ep-<number>-<hash>`, as fetchAnimeInfo builds episode ids. */
  const parseEpisodeId = (episodeId: string) => {
    const match = EPISODE_ID.exec(String(episodeId).trim());
    if (!match) {
      throw providerError(`[Kaa] Not an episode id: ${episodeId} (expected <show slug>/ep-<number>-<hash>)`, {
        kind: 'not-found',
        provider: config.name,
      });
    }
    return { slug: match[1]!, path: `${match[1]}/ep-${match[2]}-${match[3]}` };
  };

  /** The servers the episode page server-renders. */
  const loadServers = async (episodeId: string): Promise<IEpisodeServer[]> => {
    const { path } = parseEpisodeId(episodeId);
    return episodeServers.get(`${baseUrl} ${path}`, async () => {
      const { data } = await axios.get(`${baseUrl}/${path}`, {
        headers: { 'User-Agent': USER_AGENT, 'Referer': `${baseUrl}/` },
      });
      const html = String(data);
      // `servers:[{name:"VidStreaming",shortName:"Vid",src:"https:\u002F\u002Fkrussdomi.com\u002F…"}]`
      const block = html.match(/servers:\s*(\[[\s\S]*?\])\s*,\s*(?:broadcast|\w+:)/);
      if (!block) return [];

      const servers: IEpisodeServer[] = [];
      for (const entry of block[1]!.matchAll(/\{name:"([^"]*)",shortName:"([^"]*)",src:"([^"]*)"\}/g)) {
        const [, label, shortName, rawSrc] = entry;
        // The page escapes its slashes as \u002F inside a JavaScript string.
        const src = rawSrc!.replace(/\\u002F/gi, '/').replace(/\\\//g, '/');
        if (!/^https?:\/\//.test(src)) continue;
        servers.push({ name: serverName('krussdomi', label || shortName || ''), url: src, label: label || shortName });
      }
      return servers;
    });
  };

  /**
   * @param episodeId `<show slug>/ep-<number>-<hash>`
   * @param subOrDub accepted for the provider contract; the site lists one server per audio itself
   */
  const fetchEpisodeServers = async (
    episodeId: string,
    _subOrDub: SubOrDub = SubOrDubEnum.SUB
  ): Promise<IEpisodeServer[]> => {
    const servers = await loadServers(episodeId);
    if (!servers.length) {
      throw providerError(`[Kaa] The episode ${episodeId} listed no servers`, {
        kind: 'not-found',
        provider: config.name,
      });
    }
    return servers.map((server) => ({ ...server }));
  };

  /**
   * @param episodeId `<show slug>/ep-<number>-<hash>`
   * @param server a server name from fetchEpisodeServers, or the start of one; the first server when omitted
   * @param subOrDub accepted for the provider contract
   */
  const fetchEpisodeSources = async (
    episodeId: string,
    server?: string,
    _subOrDub: SubOrDub = SubOrDubEnum.SUB
  ): Promise<ISource> => {
    const servers = await loadServers(episodeId);
    const picked = pickServer(servers, server);
    return extractors.Krussdomi(ctx).extract(new PolyURL(picked.url), `${baseUrl}/`);
  };

  return {
    ...config,
    capabilities: {} as ProviderCapabilities,
    search,
    fetchAnimeInfo,
    fetchEpisodeServers,
    fetchEpisodeSources,
  };
}

export type KaaProviderInstance = ReturnType<typeof createKaa>;
