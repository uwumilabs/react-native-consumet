import type { CheerioAPI } from 'cheerio';
import {
  type FuzzyDate,
  type IAnimeEpisode,
  type IAnimeInfo,
  type IAnimeResult,
  type IEpisodeServer,
  type ISearch,
  type ISource,
  type Intro,
  type MediaFormat,
  type MediaStatus,
  type ProviderCapabilities,
  type ProviderConfig,
  type ProviderContext,
  type SubOrDub,
} from '../../../models';
import { siteEpisodeId, toEpisodeId } from '../helpers';
import { mapLimit } from '../../common/concurrency';
import { providerError } from '../../common/errors';
import { toMediaStatus } from '../../common/media-status';
import { emptySearch } from '../../common/search';
import { pickServer, serverName } from '../../common/servers';
import { PAGE_TTL_MS, ttlCache } from '../../common/ttl-cache';

// anisuge.tv, a hianime-style site (AniKoto's template): plain requests, no sign-in, no captcha.
// - search: /filter?keyword=<query>, one server-rendered page of cards (there is no page 2).
// - info: /anime/<slug>, and /ajax/episode/list/<site anime id> for the episodes.
// - servers: /ajax/server/list?servers=<the episode's encrypted data-ids blob>, then
//   /ajax/server?get=<link id> for each server's embed URL.
// - sources: the MegaPlay extractor (src/extractors/megaplay.ts) over the embed URL: both hosts the
//   site uses, megaplay.buzz and vidtube.site, are MegaPlay players.

/** An episode as the episode list gives it, with the blob its servers are fetched by. */
interface SiteEpisode {
  /** The site's own episode id, which the server list names as `data-ep-id`. */
  id: string;
  number: number;
  title?: string;
  /** The encrypted `data-ids` blob: the only thing /ajax/server/list accepts. */
  ids: string;
  sub: boolean;
  dub: boolean;
  malId?: string;
}

/** A server's embed URL and the skip times the site lists with it. */
interface SiteServerLink {
  url: string;
  intro?: Intro;
  outro?: Intro;
}

/** The formats MediaFormat has, by the site's spelling (`TV`, `ONA`). */
const FORMATS = new Set(['TV', 'TV_SHORT', 'TV_SPECIAL', 'MOVIE', 'SPECIAL', 'OVA', 'ONA', 'MUSIC']);

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** The episode list of one title, by the site's anime id. */
const episodeLists = ttlCache<string>({
  ttlMs: PAGE_TTL_MS,
  maxEntries: 8,
  keep: (html) => html.includes('data-ids'),
});

/** An episode's server list, by its `data-ids` blob. */
const serverLists = ttlCache<string>({
  ttlMs: PAGE_TTL_MS,
  maxEntries: 16,
  keep: (html) => html.includes('data-link-id'),
});

/** A server's embed URL, by its link id. */
const serverLinks = ttlCache<SiteServerLink | undefined>({
  ttlMs: PAGE_TTL_MS,
  maxEntries: 32,
  keep: (link) => !!link,
});

export function createAniSuge(ctx: ProviderContext, customBaseURL?: string) {
  const { axios, load, extractors, enums, createCustomBaseUrl, PolyURL, USER_AGENT } = ctx;
  const { MegaPlay } = extractors;
  const { SubOrDub: SubOrDubEnum } = enums;

  const baseUrl = createCustomBaseUrl('https://anisuge.tv', customBaseURL);

  const config: ProviderConfig = {
    name: 'AniSuge',
    languages: 'en',
    classPath: 'ANIME.AniSuge',
    logo: `${baseUrl}/animesuge/images/favicon.png`,
    baseUrl,
    isNSFW: false,
    isWorking: true,
    isDubAvailableSeparately: true,
  };

  const pageHeaders = { 'User-Agent': USER_AGENT, 'Accept': 'text/html,application/xhtml+xml' };

  const ajaxHeaders = (referer: string) => ({
    'User-Agent': USER_AGENT,
    'Accept': 'application/json, text/javascript, */*; q=0.01',
    'X-Requested-With': 'XMLHttpRequest',
    'Referer': referer,
  });

  const text = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

  const count = (value: unknown): number => parseInt(text(value).replace(/[^\d]/g, ''), 10) || 0;

  const toFormat = (value: unknown): MediaFormat | undefined => {
    const format = text(value)
      .toUpperCase()
      .replace(/[\s-]+/g, '_');
    return FORMATS.has(format) ? (format as MediaFormat) : undefined;
  };

  /** `Jan 14, 2026` as the parts FuzzyDate keeps. */
  const toFuzzyDate = (value: unknown): FuzzyDate | undefined => {
    const match = /([A-Za-z]{3})[a-z]*\s+(\d{1,2}),\s*(\d{4})/.exec(text(value));
    if (!match) return undefined;
    const month = MONTHS.indexOf(match[1]!.toLowerCase()) + 1;
    return month ? { year: Number(match[3]), month, day: Number(match[2]) } : undefined;
  };

  /** `23m`, `1h 30m` or `24` as minutes. */
  const toMinutes = (value: unknown): number | undefined => {
    const duration = text(value);
    const hours = /(\d+)\s*h/i.exec(duration)?.[1];
    const minutes = /(\d+)\s*m/i.exec(duration)?.[1];
    if (hours || minutes) return Number(hours ?? 0) * 60 + Number(minutes ?? 0) || undefined;
    const plain = parseInt(duration, 10);
    return Number.isFinite(plain) && plain > 0 ? plain : undefined;
  };

  /** The names a meta row's links give (`Genre:`, `Studios:`), each once. */
  const linkedNames = ($: CheerioAPI, row: any): string[] => {
    const names: string[] = [];
    $(row)
      .find('a')
      .each((_, link) => {
        const name = text($(link).find('span[itemprop="name"]').first().text()) || text($(link).text());
        if (name && name.toLowerCase() !== 'unknown' && !names.includes(name)) names.push(name);
      });
    return names;
  };

  const cardOf = ($: CheerioAPI, el: any): IAnimeResult | undefined => {
    const card = $(el);
    const poster = card.find('a.poster').first();
    const href = poster.attr('href') ?? '';
    const id = href.match(/\/anime\/([^/?#]+)/)?.[1];
    const name = card.find('.name a').first();
    const title = text(name.text());
    if (!id || !title) return undefined;

    const counts = card.find('.dub-sub-total');
    const image = card.find('.poster img').first();
    return {
      id,
      title,
      japaneseTitle: text(name.attr('data-jp')) || undefined,
      url: `${baseUrl}/anime/${id}`,
      image: image.attr('src') || image.attr('data-src') || undefined,
      type: toFormat(card.find('.item-status .type').first().text()),
      sub: count(counts.find('.sub').first().text()),
      dub: count(counts.find('.dub').first().text()),
      totalEpisodes: count(counts.find('.total').first().text()) || undefined,
    };
  };

  /**
   * @param query the title to look for
   * @param page counts from 1; the site answers one page of results whatever the page asked for,
   *   and an empty one past it
   */
  const search = async (query: string, page: number = 1): Promise<ISearch<IAnimeResult>> => {
    const { data } = await axios.get(`${baseUrl}/filter?keyword=${encodeURIComponent(query)}&page=${page}`, {
      headers: pageHeaders,
    });
    const $ = load(data);
    const results: IAnimeResult[] = [];
    const seen = new Set<string>();
    $('.item').each((_, el) => {
      const result = cardOf($, el);
      if (!result || seen.has(result.id)) return;
      seen.add(result.id);
      results.push(result);
    });
    if (!results.length) return emptySearch(page);
    return { currentPage: page, hasNextPage: false, totalResults: results.length, results };
  };

  /** The episodes the site's episode list holds, in list order. */
  const parseEpisodes = (html: string): SiteEpisode[] => {
    const $ = load(html);
    const episodes: SiteEpisode[] = [];
    $('a[data-ids]').each((index, el) => {
      const anchor = $(el);
      const ids = anchor.attr('data-ids');
      const id = anchor.attr('data-id');
      if (!ids || !id) return;
      episodes.push({
        id,
        number: parseInt(anchor.attr('data-slug') ?? '', 10) || index + 1,
        title: text(anchor.attr('data-num')) || undefined,
        ids,
        sub: anchor.attr('data-sub') === '1',
        dub: anchor.attr('data-dub') === '1',
        malId: anchor.attr('data-mal') || undefined,
      });
    });
    return episodes;
  };

  /**
   * The episode list of a title, by the site's anime id. It is the only place an episode's server
   * list can be fetched from (its `data-ids` blob), and it is large (One Piece's is 850 KB), so it
   * is kept for fetchAnimeInfo, fetchEpisodeServers and fetchEpisodeSources to share.
   */
  const episodeList = (animeId: string): Promise<string> =>
    episodeLists.get(animeId, async () => {
      const { data } = await axios.get(`${baseUrl}/ajax/episode/list/${encodeURIComponent(animeId)}`, {
        headers: ajaxHeaders(`${baseUrl}/`),
      });
      const html = typeof data?.result === 'string' ? data.result : '';
      if (!html) {
        throw providerError(`[AniSuge] The site answered no episode list for ${animeId}`, { provider: config.name });
      }
      return html;
    });

  /** @param id a search result's id: the title's slug */
  const fetchAnimeInfo = async (id: string): Promise<IAnimeInfo> => {
    const slug = text(String(id))
      .replace(/^.*\/anime\//, '')
      .split(/[/?#]/)[0]!;
    const url = `${baseUrl}/anime/${slug}`;
    const { data } = await axios.get(url, { headers: pageHeaders });
    const $ = load(data);

    const heading = $('#media-info h1.title').first();
    const title = text(heading.text()) || text($('h1').first().text());
    if (!title) {
      throw providerError(`[AniSuge] The site answered ${id} without a title`, {
        kind: 'not-found',
        provider: config.name,
      });
    }

    const info = $('#media-info');
    const status = info.find('.status').first();
    const counts = status.find('.dub-sub-total');
    const poster = info.find('.poster img').first();

    let type = toFormat(status.find('.type').first().text());
    let mediaStatus: MediaStatus | undefined;
    let season: string | undefined;
    let startDate: FuzzyDate | undefined;
    let endDate: FuzzyDate | undefined;
    let duration: number | undefined;
    let totalEpisodes: number | undefined;
    const genres: string[] = [];
    const studios: string[] = [];
    const producers: string[] = [];

    const rows = info.find('.meta > div');
    (rows.length ? rows : $('.meta > div')).each((_, el) => {
      const row = $(el);
      const label = text(row.children('div').first().text()).replace(/:$/, '').toLowerCase();
      const value = text(row.find('span').first().text());
      if (label === 'type') type = toFormat(value) ?? type;
      else if (label === 'premiered') season = value.split(/\s+/)[0]?.toUpperCase() || undefined;
      else if (label === 'aired') {
        const [from, to] = value.split(/\s+to\s+/i);
        startDate = toFuzzyDate(from);
        endDate = toFuzzyDate(to);
      } else if (label === 'status') mediaStatus = toMediaStatus(value);
      else if (label === 'duration') duration = toMinutes(value);
      else if (label === 'episodes') totalEpisodes = parseInt(value, 10) || undefined;
      else if (label === 'genre' || label === 'genres') genres.push(...linkedNames($, row));
      else if (label === 'studios') studios.push(...linkedNames($, row));
      else if (label === 'producers') producers.push(...linkedNames($, row));
    });

    const siteId =
      text($('.rating-box[data-id]').first().attr('data-id')) ||
      text($('#media-info [data-id]').first().attr('data-id')) ||
      text($('[data-tip]').first().attr('data-tip'));

    const episodes = siteId ? parseEpisodes(await episodeList(siteId)) : [];

    const sub = count(counts.find('.sub').first().text()) || episodes.filter((ep) => ep.sub).length;
    const dub = count(counts.find('.dub').first().text()) || episodes.filter((ep) => ep.dub).length;
    const score = parseFloat(text($('.rating-box').first().attr('data-score')));

    return {
      id: slug,
      title,
      japaneseTitle: text(heading.attr('data-jp')) || text(info.find('.maindata > p').first().text()) || undefined,
      url,
      image: poster.attr('src') || $('meta[property="og:image"]').attr('content') || undefined,
      type,
      status: mediaStatus,
      rating: Number.isFinite(score) ? score : undefined,
      season,
      startDate,
      endDate,
      duration,
      description:
        text(info.find('.description .full[data-name="full"] > div').first().text()) ||
        text(info.find('.description .short[data-name="short"] > div').first().text()) ||
        undefined,
      genres,
      studios,
      producers,
      malId: episodes.find((ep) => ep.malId)?.malId,
      totalEpisodes: episodes.length || totalEpisodes,
      sub,
      dub,
      hasSub: sub > 0,
      hasDub: dub > 0,
      episodes: episodes.map(
        (episode): IAnimeEpisode => ({
          id: toEpisodeId(siteId, episode.id),
          number: episode.number,
          title: episode.title,
          url: `${url}/ep-${episode.number}`,
          isSubbed: episode.sub,
          isDubbed: episode.dub,
        })
      ),
    };
  };

  /** The episode a `<anime id>$episode$<site episode id>` id names, with its server blob. */
  const siteEpisode = async (episodeId: string): Promise<SiteEpisode> => {
    const animeId = text(String(episodeId).split('$episode$')[0]);
    const siteId = siteEpisodeId(String(episodeId));
    if (!animeId || !siteId || animeId === String(episodeId)) {
      throw providerError(`[AniSuge] Not an episode id: ${episodeId} (expected <anime id>$episode$<episode id>)`, {
        kind: 'not-found',
        provider: config.name,
      });
    }
    const episode = parseEpisodes(await episodeList(animeId)).find((listed) => listed.id === siteId);
    if (!episode) {
      throw providerError(`[AniSuge] The episode list of ${animeId} has no episode ${siteId}`, {
        kind: 'not-found',
        provider: config.name,
      });
    }
    return episode;
  };

  /** The servers the episode's list has in `subOrDub`, in list order. */
  const listServers = async (episodeId: string, subOrDub: SubOrDub) => {
    const episode = await siteEpisode(episodeId);
    const url = `${baseUrl}/ajax/server/list?servers=${encodeURIComponent(episode.ids)}`;
    const html = await serverLists.get(url, async () => {
      const { data } = await axios.get(url, { headers: ajaxHeaders(`${baseUrl}/`) });
      const list = typeof data?.result === 'string' ? data.result : '';
      if (!list) {
        throw providerError(`[AniSuge] The site answered no server list for ${episodeId}`, { provider: config.name });
      }
      return list;
    });

    const $ = load(html);
    const groups = $('.server-type[data-type]');
    const wanted = subOrDub === SubOrDubEnum.DUB ? 'dub' : 'sub';
    const chosen = groups.filter(`[data-type="${wanted}"]`);
    // A title with one audio lists one group; asking for the other still plays what there is.
    const used = chosen.length ? chosen : groups.length ? groups : $('.server-type');

    const servers: Array<{ linkId: string; label: string; isDub?: boolean }> = [];
    used.each((_, group) => {
      const isDub = $(group).attr('data-type') === 'dub';
      $(group)
        .find('.server[data-link-id]')
        .each((__, el) => {
          const linkId = $(el).attr('data-link-id');
          const label = text($(el).text());
          if (linkId && label) servers.push({ linkId, label, isDub });
        });
    });

    if (!servers.length) {
      $('.server[data-link-id]').each((_, el) => {
        const linkId = $(el).attr('data-link-id');
        const label = text($(el).text());
        if (linkId && label) servers.push({ linkId, label });
      });
    }
    return servers;
  };

  /** The skip times the site lists with a server, as seconds; the pair is `[0, 0]` when it has none. */
  const toIntro = (pair: unknown): Intro | undefined => {
    if (!Array.isArray(pair) || pair.length < 2) return undefined;
    const [start, end] = pair.map(Number);
    return Number.isFinite(start) && Number.isFinite(end) && end! > start! ? { start: start!, end: end! } : undefined;
  };

  /** A server's embed URL; undefined when its link doesn't resolve. */
  const serverLink = (linkId: string): Promise<SiteServerLink | undefined> => {
    const url = `${baseUrl}/ajax/server?get=${encodeURIComponent(linkId)}`;
    return serverLinks.get(url, async () => {
      const { data } = await axios.get(url, { headers: ajaxHeaders(`${baseUrl}/`) });
      const result = data?.result;
      if (typeof result?.url !== 'string' || !result.url) return undefined;
      return {
        url: result.url,
        intro: toIntro(result?.skip_data?.intro),
        outro: toIntro(result?.skip_data?.outro),
      };
    });
  };

  /**
   * @param episodeId an episode id from fetchAnimeInfo
   * @param subOrDub which audio's servers to list; the site lists each audio's servers apart
   */
  const fetchEpisodeServers = async (
    episodeId: string,
    subOrDub: SubOrDub = SubOrDubEnum.SUB
  ): Promise<IEpisodeServer[]> => {
    const listed = await listServers(episodeId, subOrDub);
    const resolved = await mapLimit(
      listed,
      4,
      async ({ linkId, label, isDub }): Promise<IEpisodeServer | undefined> => {
        try {
          const link = await serverLink(linkId);
          return link ? { name: serverName('megaplay', label), url: link.url, label, isDub } : undefined;
        } catch {
          // A server whose link doesn't resolve is left out; the others still play.
          return undefined;
        }
      }
    );
    const servers = resolved.filter((server): server is IEpisodeServer => !!server);
    if (!servers.length) {
      throw providerError(`[AniSuge] The episode ${episodeId} listed no servers`, {
        kind: 'not-found',
        provider: config.name,
      });
    }
    return servers;
  };

  /** A range a player can skip; the extractor's `{start: 0, end: 0}` skips nothing. */
  const usable = (range: Intro | undefined): Intro | undefined =>
    range && Number.isFinite(range.start) && Number.isFinite(range.end) && range.end > range.start ? range : undefined;

  const extractFrom = async (embedUrl: string, link?: SiteServerLink): Promise<ISource> => {
    const source = await MegaPlay(ctx).extract(new PolyURL(embedUrl), `${baseUrl}/`);
    const intro = usable(source.intro) ?? link?.intro;
    const outro = usable(source.outro) ?? link?.outro;
    return { ...source, ...(intro ? { intro } : {}), ...(outro ? { outro } : {}) };
  };

  /**
   * @param episodeId an episode id from fetchAnimeInfo, or a server's embed URL
   * @param server a server name from fetchEpisodeServers, or the start of one; the first server when omitted
   * @param subOrDub default `SubOrDub.SUB`
   */
  const fetchEpisodeSources = async (
    episodeId: string,
    server?: string,
    subOrDub: SubOrDub = SubOrDubEnum.SUB
  ): Promise<ISource> => {
    if (/^https?:\/\//i.test(episodeId)) return extractFrom(episodeId);

    const wanted = server?.toLowerCase();
    for (const { linkId, label } of await listServers(episodeId, subOrDub)) {
      if (wanted && !serverName('megaplay', label).startsWith(wanted)) continue;
      let link: SiteServerLink | undefined;
      try {
        link = await serverLink(linkId);
      } catch {
        continue;
      }
      if (link) return extractFrom(link.url, link);
    }
    // None does: pickServer throws its error, naming the servers there are.
    return extractFrom(pickServer(await fetchEpisodeServers(episodeId, subOrDub), server).url);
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

export type AniSugeProviderInstance = ReturnType<typeof createAniSuge>;
