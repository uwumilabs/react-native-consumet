import type { CheerioAPI } from 'cheerio';
import {
  type SubOrDub,
  type ISearch,
  type IAnimeInfo,
  type IAnimeResult,
  type ISource,
  type IEpisodeServer,
  type MediaFormat,
  type ProviderContext,
  type ProviderConfig,
  type IAnimeEpisode,
  type ProviderCapabilities,
} from '../../../models';
import { mapLimit } from '../../common/concurrency';
import { toMediaStatus } from '../../common/media-status';
import { serverName, serversNamed } from '../../common/servers';
import { PAGE_TTL_MS, ttlCache } from '../../common/ttl-cache';
import { webViewJson } from '../helpers';

// Kept at the top level, so they outlive one provider instance (apps build one per query).

/** Each base URL's challenge load (see ensureChallengePassed). */
const challenges = new Map<string, Promise<void>>();

/**
 * The origins a WebView load came back from, so the WebView holds their Cloudflare clearance, with
 * when the first of those loads came back. Loads to an origin run in parallel only while it is
 * cleared: otherwise they go one at a time, so Cloudflare never has several challenges to solve at
 * once. A clearance doesn't last for ever, so an origin counts as cleared for CLEARANCE_MS; the
 * next load after that goes alone again.
 */
const CLEARANCE_MS = 15 * 60 * 1000;
const clearedOrigins = new Map<string, number>();
const originOf = (url: string): string =>
  (String(url).match(/^[a-z][a-z\d+.-]*:\/\/[^/?#]*/i) || [String(url)])[0]!.toLowerCase();
const originCleared = (origin: string): boolean => {
  const since = clearedOrigins.get(origin);
  return since !== undefined && Date.now() - since < CLEARANCE_MS;
};
const isCleared = (url: string): boolean => originCleared(originOf(url));
const markCleared = (url: string): void => {
  const origin = originOf(url);
  if (!originCleared(origin)) clearedOrigins.set(origin, Date.now());
};

/**
 * `load` of each item, `limit` at a time, as mapLimit runs them (results in item order, failing as
 * a loop would). On an origin that isn't cleared, the first item loads alone: the others on it wait
 * for that load and start once it worked (it clears the origin), or fail with it.
 */
function mapCleared<T, R>(items: T[], limit: number, urlOf: (item: T) => string, load: (item: T) => Promise<R>) {
  const firstLoads = new Map<string, Promise<R>>();
  return mapLimit(items, limit, async (item) => {
    const origin = originOf(urlOf(item));
    if (!originCleared(origin)) {
      const first = firstLoads.get(origin);
      if (!first) {
        const loading = load(item);
        firstLoads.set(origin, loading);
        return loading;
      }
      await first;
    }
    return load(item);
  });
}

/** An episode's `/play/` page by URL, so servers, then sources, load it once. */
const playPages = ttlCache<string>({
  ttlMs: PAGE_TTL_MS,
  maxEntries: 16,
  keep: (html) => html.includes('resolutionMenu'),
});

export function createAnimePahe(ctx: ProviderContext, customBaseURL?: string) {
  const { load, extractors, enums, createCustomBaseUrl, PolyURL, NativeConsumet } = ctx;
  const { Kwik } = extractors;
  const { makeGetRequestWithWebView } = NativeConsumet;
  const { SubOrDub: SubOrDubEnum } = enums;

  const baseUrl = createCustomBaseUrl('https://animepahe.pw', customBaseURL);

  const config: ProviderConfig = {
    name: 'AnimePahe',
    languages: 'en',
    classPath: 'ANIME.AnimePahe',
    logo: 'https://animepahe.pw/web-app-manifest-512x512.png',
    baseUrl,
    isNSFW: false,
    isWorking: true,
    isDubAvailableSeparately: true,
  };

  // The site sits behind a Cloudflare managed challenge, so every page and API call is loaded in
  // the hidden WebView, which waits past the challenge. No User-Agent is sent: the WebView keeps
  // its own, which the cf_clearance cookie it earns is bound to.

  /**
   * Loads the site once so the WebView holds a clearance before the first API call. Searches
   * running at once share the one load; a failed load is tried again by the next search. A passed
   * load is not repeated when the clearance expires: each WebView request waits past a challenge
   * itself, so an expired clearance only makes that request slower.
   */
  const ensureChallengePassed = (): Promise<void> => {
    let challenge = challenges.get(baseUrl);
    if (!challenge) {
      challenge = makeGetRequestWithWebView(baseUrl, {}).then(
        () => markCleared(baseUrl),
        (err: unknown) => {
          challenges.delete(baseUrl);
          throw err;
        }
      );
      challenges.set(baseUrl, challenge);
    }
    return challenge;
  };

  /**
   * `parse` of the page at `url`, loaded through the WebView. Two failures pass and are tried
   * again, up to three loads: Chromium's QUIC error (ERR_QUIC_PROTOCOL_ERROR), and while the
   * challenge runs, an API answer that is the challenge page rather than JSON (`parse` throws),
   * which is asked again after a moment.
   */
  const webViewGet = async <T>(
    url: string,
    headers: Record<string, string>,
    parse: (html: string) => T
  ): Promise<T> => {
    for (let attempt = 1; ; attempt++) {
      let html: string;
      try {
        html = (await makeGetRequestWithWebView(url, headers)).html ?? '';
      } catch (err) {
        if (attempt < 3 && String((err as Error)?.message ?? err).includes('QUIC')) continue;
        throw err;
      }
      let parsed: T;
      try {
        parsed = parse(html);
      } catch (err) {
        if (attempt >= 3) throw err;
        await new Promise((resolve) => setTimeout(resolve, 800));
        continue;
      }
      markCleared(url);
      return parsed;
    }
  };

  const webViewPage = async (url: string): Promise<CheerioAPI> =>
    webViewGet(url, { Referer: baseUrl }, (html) => load(html));

  const webViewApi = async <T = any>(url: string, referer: string = baseUrl): Promise<T> =>
    webViewGet(
      url,
      {
        'Accept': 'application/json, text/javascript, */*; q=0.01',
        'X-Requested-With': 'XMLHttpRequest',
        'Referer': referer,
      },
      (html) => webViewJson<T>(html, url)
    );

  const mapEpisode = (session: string, item: any): IAnimeEpisode => ({
    id: `${session}/${item.session}`,
    number: item.episode,
    title: item.title,
    image: item.snapshot,
    duration: item.duration,
    isSubbed: item.audio === 'jpn' || item.audio === 'eng',
    isDubbed: item.audio === 'eng',
    releaseDate: item.created_at,
    url: `${baseUrl}/play/${session}/${item.session}`,
  });

  const fetchEpisodePage = async (session: string, page: number): Promise<{ last_page: number; data: any[] }> =>
    webViewApi(`${baseUrl}/api?m=release&id=${session}&sort=episode_asc&page=${page}`, `${baseUrl}/anime/${session}`);

  /** @param _page ignored: the site answers a search with one page of results */
  const search = async (query: string, _page: number = 1): Promise<ISearch<IAnimeResult>> => {
    await ensureChallengePassed();
    const data = await webViewApi<{ data: any[] }>(`${baseUrl}/api?m=search&q=${encodeURIComponent(query)}`);
    return {
      results: data.data.map((item: any) => ({
        id: item.session,
        title: item.title,
        image: item.poster,
        rating: item.score,
        releaseDate: item.year,
        type: item.type,
      })),
    };
  };

  /**
   * @param id the anime's session id
   * @param episodePage the page of episodes to list; -1 (the default) lists them all. The number of
   * pages is the info's `episodePages`.
   */
  const fetchAnimeInfo = async (id: string, episodePage: number = -1): Promise<IAnimeInfo> => {
    const firstEpisodes = () => fetchEpisodePage(id, episodePage < 0 ? 1 : episodePage);
    // Once the site is cleared, the first page of episodes loads with the anime page; before, after
    // it (see clearedOrigins).
    const together = isCleared(baseUrl);
    const animePage = webViewPage(`${baseUrl}/anime/${id}`);
    const firstLoad = together ? firstEpisodes() : undefined;
    // Its error is thrown below, after the anime page's.
    firstLoad?.catch(() => undefined);
    const $ = await animePage;
    const animeInfo: IAnimeInfo = { id, title: $('div.title-wrapper > h1 > span').first().text() };

    animeInfo.image = $('div.anime-poster a').attr('href');
    // The site gives the cover as a protocol-relative URL.
    const cover = $('div.anime-cover').attr('data-src');
    animeInfo.cover = cover ? `https:${cover}` : undefined;
    animeInfo.description = $('div.anime-summary').text().trim();
    animeInfo.genres = $('div.anime-genre ul li')
      .map((_, el) => $(el).find('a').attr('title'))
      .get();
    animeInfo.hasSub = true;
    animeInfo.status = toMediaStatus($('div.anime-info p:icontains("Status:") a').text());
    animeInfo.type = $('div.anime-info > p:contains("Type:") > a').text().trim().toUpperCase() as MediaFormat;
    animeInfo.releaseDate = $('div.anime-info > p:contains("Aired:")')
      .text()
      .split('to')[0]!
      .replace('Aired:', '')
      .trim();
    animeInfo.studios = $('div.anime-info > p:contains("Studio:")').text().replace('Studio:', '').trim().split('\n');
    animeInfo.totalEpisodes = parseInt($('div.anime-info > p:contains("Episodes:")').text().replace('Episodes:', ''));

    const relatedCard = (el: any) => {
      const anchor = $(el).find('.col-2 > a');
      const animeId = anchor.attr('href')?.split('/')[2];
      return {
        id: animeId!,
        title: anchor.attr('title')!,
        image: $(el).find('.col-2 > a > img').attr('src') || $(el).find('.col-2 > a > img').attr('data-src'),
        url: `${baseUrl}/anime/${animeId}`,
        releaseDate: $(el).find('div.col-9 > a').text().trim(),
        status: toMediaStatus($(el).find('div.col-9 > strong').text()),
      };
    };
    animeInfo.recommendations = $('div.anime-recommendation .col-sm-6').toArray().map(relatedCard);
    animeInfo.relations = $('div.anime-relation .col-sm-6')
      .toArray()
      .map((el) => ({ ...relatedCard(el), relationType: $(el).find('h4 > span').text().trim() }));

    animeInfo.episodes = [];
    const firstPage = await (firstLoad || firstEpisodes());
    if (episodePage < 0) {
      animeInfo.episodePages = firstPage.last_page;
      animeInfo.episodes.push(...firstPage.data.map((item: any) => mapEpisode(id, item)));
      // The site is cleared by now: the other pages load three at a time, joined in page order.
      const pages: number[] = [];
      for (let i = 2; i <= firstPage.last_page; i++) pages.push(i);
      const rest = await mapLimit(pages, 3, async (page) =>
        (await fetchEpisodePage(id, page)).data.map((item: any) => mapEpisode(id, item))
      );
      for (const episodes of rest) animeInfo.episodes.push(...episodes);
    } else {
      animeInfo.episodes.push(...firstPage.data.map((item: any) => mapEpisode(id, item)));
    }

    return animeInfo;
  };

  /** The episode's Kwik players, one per fansub and resolution, with the button's label. */
  const fetchPlayers = async (episodeId: string, subOrDub: SubOrDub) => {
    const url = `${baseUrl}/play/${episodeId}`;
    const $ = load(await playPages.get(url, () => webViewGet(url, { Referer: baseUrl }, (html) => html)));
    const players = $('div#resolutionMenu > button')
      .toArray()
      .map((el) => ({
        name: serverName('kwik', `${$(el).attr('data-fansub')}-${$(el).attr('data-resolution')}`),
        url: $(el).attr('data-src')!,
        label: $(el).text().replace(/\s+/g, ' ').trim(),
        isDub: $(el).attr('data-audio') === 'eng',
      }))
      .filter((player) =>
        subOrDub === SubOrDubEnum.DUB ? player.isDub : subOrDub === SubOrDubEnum.SUB ? !player.isDub : true
      );
    const downloads = $('div#pickDownload > a')
      .toArray()
      .map((el) => ({ url: $(el).attr('href')!, quality: $(el).text() }));
    return { players, downloads };
  };

  /**
   * Every player's stream as one source each, labelled with its quality: the servers are the
   * qualities of one stream.
   * @param episodeId `<anime session>/<episode session>`
   * @param server a server name from fetchEpisodeServers, or the start of one, to keep only the
   * servers it names; all of them when omitted
   * @param subOrDub default `SubOrDub.SUB`
   */
  const fetchEpisodeSources = async (
    episodeId: string,
    server?: string,
    subOrDub: SubOrDub = SubOrDubEnum.SUB
  ): Promise<ISource> => {
    const { players, downloads } = await fetchPlayers(episodeId, subOrDub);

    const iSource: ISource = { sources: [], download: downloads };
    const named = serversNamed(players, server);
    const loadPlayer = async (player: (typeof named)[number]): Promise<Pick<ISource, 'headers' | 'sources'>> => {
      const res = await Kwik(ctx).extract(new PolyURL(player.url), `${baseUrl}/`);
      markCleared(player.url);
      const sources: ISource['sources'] = [];
      for (const source of res.sources) {
        sources.push({ ...source, quality: (player.label.match(/(\d{3,4})p/) || [])[0] });
      }
      return { headers: res.headers, sources };
    };
    // Three at a time, but one alone on Kwik until it is cleared (see clearedOrigins).
    const loaded = await mapCleared(named, 3, (player) => player.url, loadPlayer);
    for (const { headers, sources } of loaded) {
      // Every player is on Kwik, so they all want the same headers.
      iSource.headers = headers;
      iSource.sources.push(...sources);
    }
    return iSource;
  };

  const fetchEpisodeServers = async (
    episodeId: string,
    subOrDub: SubOrDub = SubOrDubEnum.SUB
  ): Promise<IEpisodeServer[]> => {
    const { players } = await fetchPlayers(episodeId, subOrDub);
    return players.map(({ name, url, label, isDub }) => ({ name, url, label, isDub }));
  };

  return {
    ...config,
    capabilities: { aniZipEpisodes: true } as ProviderCapabilities,
    search,
    fetchAnimeInfo,
    fetchEpisodeSources,
    fetchEpisodeServers,
  };
}

export type AnimePaheProviderInstance = ReturnType<typeof createAnimePahe>;
