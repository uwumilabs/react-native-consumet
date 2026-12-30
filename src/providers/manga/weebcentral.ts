import { load, type CheerioAPI } from 'cheerio';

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
import { parseChapterNumber } from '../../utils/manga';
import { toMediaStatus } from '../common/media-status';
import { absoluteUrl, chapterTitle, finishChapters, plainText, toIsoDate } from './shared';

/** The site lists 32 titles a search page. */
const PAGE_SIZE = 32;

/**
 * The cover host, which answers without a Referer. The site serves a title's cover from its id,
 * which is what a search card's own picture is built from (search results carry no picture).
 */
const COVER_URL = (id: string) => `https://temp.compsci88.com/cover/fallback/${id}.jpg`;

export class WeebCentral extends MangaParser {
  override readonly name = 'WeebCentral';
  protected override baseUrl = 'https://weebcentral.com';
  protected override logo = 'https://weebcentral.com/favicon.ico';
  protected override classPath = 'MANGA.WeebCentral';

  /** @param ctx provider context; requests go through its axios (default: `createProviderContext()`) */
  constructor(private readonly ctx: ProviderContext = createProviderContext()) {
    super();
  }

  /** @param page page number (default: `1`) */
  override search = async (query: string, page: number = 1): Promise<ISearch<IMangaResult>> => {
    const offset = (Math.max(page, 1) - 1) * PAGE_SIZE;
    const params = [
      `limit=${PAGE_SIZE}`,
      `offset=${offset}`,
      `text=${encodeURIComponent(query)}`,
      'sort=Best%20Match',
      'order=Descending',
      'official=Any',
      'anime=Any',
      'adult=Any',
      'display_mode=Minimal%20Display',
    ];
    const { data } = await this.ctx.axios.get(`${this.baseUrl}/search/data?${params.join('&')}`, {
      headers: { 'HX-Request': 'true' },
    });
    const $ = load(data);

    const results = $('article')
      .map((_, el): IMangaResult | undefined => {
        const card = $(el);
        const id = this.mangaId(card.find('a[href*="/series/"]').first().attr('href'));
        const title = card.find('h2').first().text().trim();
        if (!id || !title) return undefined;

        // The first line reads "Manga · 1997 · Ongoing".
        const facts = card
          .find('section')
          .first()
          .children('div')
          .map((__, div) => $(div).text().trim())
          .get();
        const year = facts.map(Number).find((value) => value > 1900 && value < 2100);
        const status = facts.map(toMediaStatus).find((value) => value !== undefined);
        const genres = card
          .find('section')
          .eq(1)
          .find('span')
          .map((__, span) => $(span).text().replace(/,\s*$/, '').trim())
          .get()
          .filter(Boolean);

        return {
          id,
          title,
          image: COVER_URL(id),
          url: `${this.baseUrl}/series/${id}`,
          ...(status ? { status } : {}),
          ...(year ? { releaseDate: year } : {}),
          ...(genres.length ? { genres } : {}),
        };
      })
      .get()
      .filter((result): result is IMangaResult => result !== undefined);

    return { currentPage: Math.max(page, 1), hasNextPage: results.length === PAGE_SIZE, results };
  };

  /**
   * @param mangaId Manga id from the search results (e.g. `01J76XY7E9FNDZ1DBBM6PBJPFK`)
   */
  override fetchMangaInfo = async (mangaId: string): Promise<IMangaInfo> => {
    const { data } = await this.ctx.axios.get(`${this.baseUrl}/series/${mangaId}`);
    const $ = load(data);
    // The details sit in a list of "<strong>Label:</strong> value" items.
    const item = (label: string) =>
      $('li')
        .filter((_, el) => $(el).children('strong').first().text().trim().replace(/:$/, '') === label)
        .first();
    /** The item's text without its label ("Status: Ongoing" → "Ongoing"). */
    const value = (label: string) => {
      const li = item(label);
      return li.text().replace(li.children('strong').first().text(), '').replace(/\s+/g, ' ').trim();
    };

    const title = $('h1').first().text().trim();
    const image = absoluteUrl($('meta[property="og:image"]').attr('content'), this.baseUrl) ?? COVER_URL(mangaId);
    const authors = item('Author(s)')
      .find('a')
      .map((_, link) => $(link).text().trim())
      .get()
      .filter(Boolean);
    const genres = item('Tags(s)')
      .find('span')
      .map((_, span) => $(span).text().replace(/,\s*$/, '').trim())
      .get()
      .filter(Boolean);
    const status = toMediaStatus(value('Status'));
    const year = Number(value('Released'));

    return {
      id: mangaId,
      title,
      image,
      url: `${this.baseUrl}/series/${mangaId}`,
      description: plainText(item('Description').find('p').first().html()),
      ...(status ? { status } : {}),
      ...(year > 1900 && year < 2100 ? { releaseDate: year } : {}),
      ...(authors.length ? { authors } : {}),
      ...(genres.length ? { genres } : {}),
      chapters: await this.fetchChapters(mangaId),
    };
  };

  /**
   * @param chapterId Chapter id from the manga info (e.g. `01MAS7GABF1F71E6XZN7RB6ZFB`)
   */
  override fetchChapterPages = async (chapterId: string): Promise<IMangaChapterPage[]> => {
    const query = 'is_prev=False&current_page=1&reading_style=long_strip';
    const { data } = await this.ctx.axios.get(`${this.baseUrl}/chapters/${chapterId}/images?${query}`);
    const $ = load(data);

    return $('img')
      .map((_, el) => absoluteUrl($(el).attr('src'), this.baseUrl))
      .get()
      .filter((img): img is string => Boolean(img))
      .map((img, i): IMangaChapterPage => ({ img, page: i + 1 }));
  };

  /** The title's chapters, first chapter first; the site lists them newest first, all on one page. */
  private fetchChapters = async (mangaId: string): Promise<IMangaChapter[]> => {
    const { data } = await this.ctx.axios.get(`${this.baseUrl}/series/${mangaId}/full-chapter-list`);
    const $ = load(data);

    const chapters = this.parseChapters($);
    return finishChapters(chapters);
  };

  private parseChapters($: CheerioAPI): IMangaChapter[] {
    return $('a[href^="/chapters/"]')
      .map((_, el): IMangaChapter | undefined => {
        const link = $(el);
        const id = link.attr('href')!.split('/chapters/')[1];
        if (!id) return undefined;
        // The row's label is the first span of its text column ("Chapter 1203", or with a title).
        const label = link.find('span.grow').first().children('span').first().text().replace(/\s+/g, ' ').trim();
        const chapterNumber = parseChapterNumber(label);
        const releaseDate = toIsoDate(link.find('time').first().attr('datetime'));

        return {
          id,
          title: chapterTitle(label, chapterNumber, id),
          url: `${this.baseUrl}/chapters/${id}`,
          ...(chapterNumber !== undefined ? { chapterNumber } : {}),
          ...(releaseDate ? { releaseDate } : {}),
        };
      })
      .get()
      .filter((chapter): chapter is IMangaChapter => chapter !== undefined);
  }

  /** `/series/01J76XY7E9FNDZ1DBBM6PBJPFK/One-Piece` → `01J76XY7E9FNDZ1DBBM6PBJPFK`. */
  private mangaId(href: string | undefined): string | undefined {
    return href?.split('/series/')[1]?.split('/')[0] || undefined;
  }
}

/** The registry factory: the source on the context the app's ProviderManager gives it */
export function createWeebCentral(ctx: ProviderContext) {
  return new WeebCentral(ctx);
}
