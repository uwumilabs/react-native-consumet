import type { CheerioAPI } from 'cheerio';
import {
  type IMovieInfo,
  type IMovieEpisode,
  type IEpisodeServer,
  type ISource,
  type IMovieResult,
  type ISearch,
  type ProviderContext,
  type ProviderConfig,
} from '../../../models';
import { mapLimit } from '../../common/concurrency';
import { providerError } from '../../common/errors';
import { emptySearch } from '../../common/search';
import { pickServer, serverName } from '../../common/servers';
import { PAGE_TTL_MS, ttlCache } from '../../common/ttl-cache';
import { pageId, pageUrl } from '../site-paths';

/** A player the site lists, as `watchConfig.initialServers` gives it. */
interface SitePlayer {
  name?: string;
  url?: string;
  type?: string;
}

/**
 * The extractor that reads each of the site's players, by the player's name lower-cased, in the
 * order servers are listed; others aren't listed. GD mirror comes first: its streams are plain TS
 * HLS that every player opens, while Cineverse's are fMP4 segments named `.woff2` behind a `.txt`
 * playlist.
 */
const EXTRACTOR_FOR: Record<string, string> = {
  'gd mirror': 'GdMirror',
  'cineverse': 'Cineverse',
};
const SERVER_ORDER = Object.keys(EXTRACTOR_FOR);

// Kept at the top level, so they outlive one provider instance (apps build one per query): a page's
// players, which servers read and sources read again.
const playerLists = ttlCache<SitePlayer[]>({ ttlMs: PAGE_TTL_MS, maxEntries: 16, keep: (list) => list.length > 0 });

/** The JSON object assigned to `name` in a page's inline script (`const watchConfig = {...};`). */
function scriptObject(html: string, name: string): any {
  const start = new RegExp(`(?:const|let|var)\\s+${name}\\s*=\\s*\\{`).exec(html);
  if (!start) return undefined;
  const open = start.index + start[0].length - 1;
  let depth = 0;
  let inString = false;
  for (let i = open; i < html.length; i++) {
    const ch = html[i];
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) {
      try {
        return JSON.parse(html.slice(open, i + 1));
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

/**
 * @param customBaseURL site URL to use instead of the default
 */
export function createMultiMovies(ctx: ProviderContext, customBaseURL?: string) {
  const { load, extractors, enums, axios, createCustomBaseUrl, PolyURL, USER_AGENT } = ctx;
  const { GdMirror, Cineverse } = extractors;
  const READERS = { GdMirror, Cineverse } as Record<string, typeof GdMirror>;
  const { TvType: TvTypeEnum } = enums;

  const baseUrl = createCustomBaseUrl('https://m1.multimovies.living', customBaseURL);

  const config: ProviderConfig = {
    name: 'MultiMovies',
    languages: 'all',
    classPath: 'MOVIES.MultiMovies',
    logo: `${baseUrl}/assets/img/logo.png`,
    baseUrl,
    isNSFW: false,
    isWorking: true,
  };

  const supportedTypes = new Set([TvTypeEnum.MOVIE, TvTypeEnum.TVSERIES]);

  const getHtml = async (url: string): Promise<string> =>
    (await axios.get(url, { headers: { 'User-Agent': USER_AGENT, 'Referer': `${baseUrl}/` } })).data;

  const typeOf = (id: string) => (id.startsWith('series/') ? TvTypeEnum.TVSERIES : TvTypeEnum.MOVIE);

  /** The title cards of a search or list page. */
  const cards = ($: CheerioAPI): IMovieResult[] =>
    $('article.poster-card')
      .toArray()
      .flatMap((el): IMovieResult[] => {
        const card = $(el);
        const href = card.find('a.poster-art').attr('href') ?? '';
        const id = pageId(href, baseUrl);
        if (!/^(series|movie)\//.test(id)) return [];
        let saved: any = {};
        try {
          saved = JSON.parse(card.find('[data-save-title]').attr('data-save-title') ?? '{}');
        } catch {
          // The card's other parts still give the title.
        }
        const rating = parseFloat(
          card
            .find('.poster-rating')
            .text()
            .replace(/[^\d.]/g, '')
        );
        return [
          {
            id,
            title: saved.title || card.find('a.poster-art').attr('aria-label') || card.find('img').attr('alt') || '',
            url: pageUrl(id, baseUrl),
            image: saved.poster || card.find('img').attr('src') || '',
            releaseDate: saved.year ? String(saved.year) : card.find('.poster-meta').text().split('·')[0]!.trim(),
            rating: Number.isFinite(rating) ? rating : undefined,
            type: typeOf(id),
          },
        ];
      });

  /** A list page: its cards, and whether a next page exists (its pagination's `rel="next"` link). */
  const listPage = async (url: string, page: number): Promise<ISearch<IMovieResult>> => {
    const $ = load(await getHtml(url));
    return { currentPage: page, hasNextPage: $('nav.pagination a[rel="next"]').length > 0, results: cards($) };
  };

  /**
   * @param page the site answers a search with one page (up to 30 titles), so later pages are empty
   */
  const search = async (query: string, page: number = 1): Promise<ISearch<IMovieResult>> => {
    if (page > 1) return emptySearch(page);
    const $ = load(await getHtml(`${baseUrl}/search?q=${encodeURIComponent(query)}`));
    const results = cards($);
    return { currentPage: 1, hasNextPage: false, totalResults: results.length, results };
  };

  /** A title's JSON-LD record (TVSeries or Movie). */
  const linkedData = ($: CheerioAPI) => {
    for (const el of $('script[type="application/ld+json"]').toArray()) {
      try {
        const data = JSON.parse($(el).text());
        if (data && (data['@type'] === 'TVSeries' || data['@type'] === 'Movie')) return data;
      } catch {
        // Another record, or a broken one: keep looking.
      }
    }
    return {};
  };

  /** The trailer the page's VideoObject record links, as `{ id, url }` for a YouTube embed. */
  const trailerOf = ($: CheerioAPI): IMovieInfo['trailer'] => {
    for (const el of $('script[type="application/ld+json"]').toArray()) {
      try {
        const data = JSON.parse($(el).text());
        const url: unknown = data?.['@type'] === 'VideoObject' ? data.embedUrl || data.contentUrl : undefined;
        if (typeof url === 'string' && url) {
          return { id: /(?:embed\/|v=)([\w-]{6,})/.exec(url)?.[1] ?? '', url };
        }
      } catch {
        // Not JSON: keep looking.
      }
    }
    return undefined;
  };

  /** The episode cards of a series page (one season). */
  const episodesOf = ($: CheerioAPI): IMovieEpisode[] =>
    $('.cinejoy-ep-card')
      .toArray()
      .flatMap((el): IMovieEpisode[] => {
        const card = $(el);
        const [, season, number] = /^ep-item-(\d+)-(\d+)$/.exec(card.attr('id') ?? '') ?? [];
        const href = card.find('a.cinejoy-ep-name').attr('href') ?? card.find('a.cinejoy-ep-thumb-link').attr('href');
        if (!season || !number || !href) return [];
        const image = card.find('img.cinejoy-ep-img').attr('src');
        return [
          {
            id: pageId(href, baseUrl),
            season: Number(season),
            number: Number(number),
            title: card.find('.cinejoy-ep-name').text().trim() || card.find('img.cinejoy-ep-img').attr('alt') || '',
            description: card.find('.cinejoy-ep-desc').text().trim() || undefined,
            url: pageUrl(href, baseUrl),
            image: image && !image.startsWith('/assets/') ? image : undefined,
            duration: card.find('.cinejoy-ep-badge-time').text().trim() || undefined,
          },
        ];
      });

  /**
   * The title with its episodes: a movie is its own single episode; a series page lists one season,
   * and the other seasons load, three at a time, from `?season=<n>`.
   * @param mediaId media id or page URL
   */
  const fetchMediaInfo = async (mediaId: string): Promise<IMovieInfo> => {
    const url = pageUrl(mediaId, baseUrl).replace(/[?#].*$/, '');
    const id = pageId(url, baseUrl);
    const html = await getHtml(url);
    const $ = load(html);
    const data = linkedData($);
    const item = scriptObject(html, 'watchItem') ?? {};
    const genres = Array.isArray(data.genre) ? data.genre : typeof data.genre === 'string' ? [data.genre] : [];
    const rating = parseFloat(data.aggregateRating?.ratingValue);

    const info: IMovieInfo = {
      id,
      title: data.name || item.title || $('h1').first().text().trim(),
      url,
      image: item.poster || (Array.isArray(data.image) ? data.image[0] : data.image) || undefined,
      cover: item.backdrop || undefined,
      description: typeof data.description === 'string' ? data.description.trim() : undefined,
      type: typeOf(id),
      releaseDate: typeof data.datePublished === 'string' ? data.datePublished.slice(0, 4) : undefined,
      genres,
      rating: Number.isFinite(rating) ? rating : undefined,
      duration: typeof data.duration === 'string' ? data.duration : undefined,
      trailer: trailerOf($),
    };

    if (info.type !== TvTypeEnum.TVSERIES) {
      info.episodes = [{ id, title: String(info.title), url, image: info.cover || info.image }];
      return info;
    }

    const shown = Number($('select.cinejoy-season-select option[selected]').attr('value')) || 1;
    const others = $('select.cinejoy-season-select option')
      .toArray()
      .map((el) => Number($(el).attr('value')))
      .filter((season) => Number.isInteger(season) && season > 0 && season !== shown);
    const rest = await mapLimit(others, 3, async (season) =>
      episodesOf(load(await getHtml(`${url}?season=${season}`)))
    );
    info.episodes = [...episodesOf($), ...rest.flat()].sort(
      (a, b) => (a.season ?? 0) - (b.season ?? 0) || (a.number ?? 0) - (b.number ?? 0)
    );
    return info;
  };

  /** An episode or movie page's players, as the page's `watchConfig` lists them. */
  const loadPlayers = (episodeId: string): Promise<SitePlayer[]> => {
    const url = pageUrl(episodeId, baseUrl);
    return playerLists.get(url, async () => {
      const watchConfig = scriptObject(await getHtml(url), 'watchConfig');
      return Array.isArray(watchConfig?.initialServers) ? watchConfig.initialServers : [];
    });
  };

  /** The page's players this provider can read: those EXTRACTOR_FOR names an extractor for. */
  const playable = (players: SitePlayer[]) =>
    players
      .flatMap((player): Array<IEpisodeServer & { extractor: string }> => {
        const label = String(player.name ?? '').trim();
        const extractor = EXTRACTOR_FOR[label.toLowerCase()];
        if (!extractor || !player.url) return [];
        return [{ name: serverName(extractor.toLowerCase(), label), url: player.url, label, extractor }];
      })
      .sort((a, b) => SERVER_ORDER.indexOf(a.label!.toLowerCase()) - SERVER_ORDER.indexOf(b.label!.toLowerCase()));

  /**
   * @param episodeId an episode id (`series/<slug>/season/<n>/episode/<n>`) or a movie id
   */
  const fetchEpisodeServers = async (episodeId: string, _mediaId?: string): Promise<IEpisodeServer[]> =>
    playable(await loadPlayers(episodeId)).map(({ name, url, label }) => ({ name, url, label }));

  /**
   * @param episodeId an episode id or a movie id
   * @param server a server name from fetchEpisodeServers, or the start of one; the first server when omitted
   */
  const fetchEpisodeSources = async (episodeId: string, _mediaId?: string, server?: string): Promise<ISource> => {
    const servers = playable(await loadPlayers(episodeId));
    if (!servers.length) {
      throw providerError("[MultiMovies] None of this page's players has an extractor yet", {
        kind: 'not-found',
        provider: config.name,
      });
    }
    const picked = pickServer(servers, server);
    return READERS[picked.extractor]!(ctx).extract(new PolyURL(picked.url), `${baseUrl}/`);
  };

  const fetchPopular = (page: number = 1) => listPage(`${baseUrl}/trending?page=${page}`, page);

  /** @param genre genre slug, e.g. `action` */
  const fetchByGenre = (genre: string, page: number = 1) =>
    listPage(`${baseUrl}/genre/${encodeURIComponent(genre)}?page=${page}`, page);

  return {
    ...config,
    supportedTypes,
    search,
    fetchMediaInfo,
    fetchEpisodeSources,
    fetchEpisodeServers,
    fetchPopular,
    fetchByGenre,
  };
}

export type MultiMoviesProviderInstance = ReturnType<typeof createMultiMovies>;
