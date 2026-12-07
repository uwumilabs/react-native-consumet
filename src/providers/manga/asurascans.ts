import {
  MangaParser,
  type ISearch,
  type IMangaInfo,
  type IMangaResult,
  type IMangaChapterPage,
  type IMangaChapter,
  type ProviderContext,
} from '../../models';
import { createProviderContext } from '../../utils/create-provider-context';
import { toMediaStatus } from '../common/media-status';
import { absoluteUrl, chapterTitle, finishChapters, plainText, toIsoDate } from './shared';
import { providerError } from '../common/errors';

/** The JSON API behind asurascans.com (the site's own pages call it). */
const API_URL = 'https://api.asurascans.com/api';
const PAGE_SIZE = 20;

/** A series as the API lists it (search, browse and series detail). */
type ApiSeries = {
  slug: string;
  title: string;
  alt_titles?: string[] | null;
  description?: string | null;
  cover?: string | null;
  cover_url?: string | null;
  status?: string | null;
  type?: string | null;
  author?: string | null;
  artist?: string | null;
  rating?: number | null;
  public_url?: string | null;
  genres?: { name: string }[] | null;
  latest_chapters?: { number: number }[] | null;
};

type ApiChapter = {
  number: number;
  title?: string | null;
  is_premium?: boolean;
  early_access_until?: string | null;
  published_at?: string | null;
};

type ApiChapterRead = {
  access_gate?: string;
  is_locked?: boolean;
  unlock_time?: string | null;
  chapter?: { pages?: { url: string }[] | null };
};

/**
 * AsuraScans (asurascans.com, formerly asuracomic.net). Ids are the site's series slug
 * (`omniscient-readers-viewpoint`) and `<slug>/chapter/<number>` for chapters.
 */
export class AsuraScans extends MangaParser {
  override readonly name = 'AsuraScans';
  protected override baseUrl = 'https://asurascans.com';
  protected override logo = 'https://asurascans.com/images/logo.webp';
  protected override classPath = 'MANGA.AsuraScans';

  /** @param ctx provider context; requests go through its axios (default: `createProviderContext()`) */
  constructor(private readonly ctx: ProviderContext = createProviderContext()) {
    super();
  }

  /** @param page page number (default: 1), 20 results per page */
  override search = async (query: string, page: number = 1): Promise<ISearch<IMangaResult>> => {
    const currentPage = Math.max(1, Math.floor(page) || 1);
    const offset = (currentPage - 1) * PAGE_SIZE;
    const { data, meta } = await this.api<{
      data: ApiSeries[] | null;
      meta?: { total?: number; has_more?: boolean };
    }>(`/series?search=${encodeURIComponent(query)}&limit=${PAGE_SIZE}&offset=${offset}`);
    const results = (data ?? []).map((series) => this.toResult(series));
    return {
      currentPage,
      hasNextPage: meta?.has_more ?? (typeof meta?.total === 'number' && offset + results.length < meta.total),
      results,
    };
  };

  /** @param mangaId series slug from `search` (`series/<slug>-<hash>` ids from asuracomic.net work too) */
  override fetchMangaInfo = async (mangaId: string): Promise<IMangaInfo> => {
    const slug = encodeURIComponent(mangaId.replace(/^\/?(?:series|comics)\//, '').replace(/\/+$/, ''));
    const [detail, list] = await Promise.all([
      this.api<{ series: ApiSeries; recommended_series?: ApiSeries[] | null }>(`/series/${slug}`),
      this.api<{ data: ApiChapter[] | null }>(`/series/${slug}/chapters`),
    ]);
    // A 200 without the JSON the API normally sends (a challenge or error page) has no series.
    const series = detail?.series;
    if (!series?.slug)
      throw providerError(`AsuraScans: the API sent no series for "${mangaId}"`, {
        kind: 'not-found',
        provider: 'AsuraScans',
      });
    const seriesUrl = absoluteUrl(series.public_url, this.baseUrl);
    const genres = (series.genres ?? []).map((genre) => genre.name?.trim()).filter(Boolean);
    const authors = names(series.author);
    const artists = names(series.artist);

    // The API lists newest first; early-access chapters can't be read until they unlock.
    const chapters = (list?.data ?? [])
      .filter((chapter) => Number.isFinite(chapter.number) && !isLocked(chapter))
      .map((chapter): IMangaChapter => {
        const result: IMangaChapter = {
          id: `${series.slug}/chapter/${chapter.number}`,
          title: chapterTitle(chapter.title, chapter.number, ''),
          chapterNumber: chapter.number,
        };
        const releaseDate = isoDate(chapter.published_at);
        if (releaseDate) result.releaseDate = releaseDate;
        if (seriesUrl) result.url = `${seriesUrl}/chapter/${chapter.number}`;
        return result;
      });

    const info: IMangaInfo = this.toResult(series);
    if (genres.length > 0) info.genres = genres;
    if (authors) info.authors = authors;
    if (artists) info.artists = artists;
    const recommendations = (detail.recommended_series ?? []).map((item) => this.toResult(item));
    if (recommendations.length > 0) info.recommendations = recommendations;
    info.chapters = finishChapters(chapters);
    return info;
  };

  /** @param chapterId chapter id from `fetchMangaInfo` (`<slug>/chapter/<number>`) */
  override fetchChapterPages = async (chapterId: string): Promise<IMangaChapterPage[]> => {
    const match = /^\/?(?:(?:series|comics)\/)?([^/]+)\/chapters?\/([^/?#]+)\/?$/.exec(chapterId);
    if (!match)
      throw providerError(`AsuraScans: invalid chapter id "${chapterId}"`, {
        kind: 'not-found',
        provider: 'AsuraScans',
      });
    const [, slug, number] = match;
    const read = await this.api<{ data?: ApiChapterRead }>(
      `/series/${encodeURIComponent(slug!)}/chapters/${encodeURIComponent(number!)}`
    );
    const data = read?.data;
    if (!data)
      throw providerError(`AsuraScans: the API sent no chapter for "${chapterId}"`, {
        kind: 'not-found',
        provider: 'AsuraScans',
      });
    if (data.access_gate)
      throw providerError(`AsuraScans: chapter needs ${data.access_gate} on the site`, {
        kind: 'blocked',
        provider: 'AsuraScans',
      });
    if (data.is_locked) {
      const until = data.unlock_time ? ` until ${data.unlock_time}` : '';
      throw providerError(`AsuraScans: chapter is in early access${until}`, {
        kind: 'blocked',
        provider: 'AsuraScans',
      });
    }
    const pages = (data.chapter?.pages ?? []).filter((page) => page?.url);
    if (pages.length === 0)
      throw providerError('AsuraScans: chapter has no pages', { kind: 'not-found', provider: 'AsuraScans' });
    return pages.map(
      (page, index): IMangaChapterPage => ({ page: index + 1, img: absoluteUrl(page.url, this.baseUrl)! })
    );
  };

  /** GET a path of the JSON API; failures carry the API's own error message. */
  private async api<T>(path: string): Promise<T> {
    try {
      const { data } = await this.ctx.axios.get(`${API_URL}${path}`, { headers: { Accept: 'application/json' } });
      return data as T;
    } catch (err) {
      const response = (err as { response?: { status?: number; data?: { error?: unknown } } }).response;
      const reason = typeof response?.data?.error === 'string' ? response.data.error : (err as Error).message;
      throw providerError(`AsuraScans: ${reason}${response?.status ? ` (${response.status})` : ''}`, {
        provider: 'AsuraScans',
        cause: err,
      });
    }
  }

  /** The fields search, info and recommendations share. */
  private toResult(series: ApiSeries): IMangaResult {
    const result: IMangaResult = { id: series.slug, title: series.title.trim() };
    const altTitles = (series.alt_titles ?? []).map((title) => title?.trim()).filter(Boolean);
    if (altTitles.length > 0) result.altTitles = altTitles;
    const image = absoluteUrl(series.cover ?? series.cover_url, this.baseUrl);
    if (image) result.image = image;
    const url = absoluteUrl(series.public_url, this.baseUrl);
    if (url) result.url = url;
    const description = plainText(series.description);
    if (description) result.description = description;
    const status = toMediaStatus(series.status);
    if (status) result.status = status;
    // Site extras: manga / manhwa / manhua, the 0-10 user rating, the newest chapter's number.
    if (series.type) result.type = series.type;
    if (series.rating) result.rating = Math.round(series.rating * 100) / 100;
    const latestChapter = series.latest_chapters?.[0]?.number;
    if (typeof latestChapter === 'number') result.latestChapter = latestChapter;
    return result;
  }
}

/** Early-access chapters stay locked until `early_access_until`, as the site's chapter list shows. */
const isLocked = (chapter: ApiChapter): boolean =>
  chapter.early_access_until ? Date.parse(chapter.early_access_until) > Date.now() : chapter.is_premium === true;

/** `Ahn Soseol/ Sunghyun` or `Fit, Geonjin` → separate names; undefined when there are none. */
const names = (value: string | null | undefined): string[] | undefined => {
  const list = (value ?? '')
    .split(/[/,]/)
    .map((name) => name.trim())
    .filter(Boolean);
  return list.length > 0 ? list : undefined;
};

/** The API's timestamps; its zero date (`0001-01-01`) means none. */
const isoDate = (value: string | null | undefined): string | undefined =>
  value?.startsWith('0001-') ? undefined : toIsoDate(value);

/** The registry factory: the source on the context the app's ProviderManager gives it */
export function createAsuraScans(ctx: ProviderContext) {
  return new AsuraScans(ctx);
}
