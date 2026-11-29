import Anilist from '../../src/providers/meta/anilist';
import { MediaStatus, type IAnimeResult } from '../../src/models';
import { metaHttp } from '../../src/utils/meta-http';
import byStatus from './fixtures/anilist/advanced-search-by-status.json';
import bungakuShoujo from './fixtures/anilist/search-bungaku-shoujo.json';
import attackOnTitan from './fixtures/anilist/media-99147.json';
import trending from './fixtures/anilist/trending.json';
import airingSchedule from './fixtures/anilist/airing-schedule.json';
import { copy, replay, replayAlways } from './fixtures/anilist/replay';
import { fakeAnimeProvider, fakeMangaProvider } from './helpers/fake-providers';

// Recorded AniList responses (see each fixture's `note`), replayed offline.
const aot = attackOnTitan.body.data.Media;

const fakeProvider = (episodes: object[] = []) =>
  fakeAnimeProvider({ results: [{ id: 'show', title: aot.title.romaji }], info: { episodes } });

// A manga provider that finds the title on its first search.
const mangaProvider = () =>
  fakeMangaProvider({
    results: [{ id: 'aot', title: aot.title.romaji }],
    info: { chapters: [{ id: 'ch-2' }, { id: 'ch-1' }] },
  }) as any;

/** Every AniList answer comes from `body`; MALSync has no mapping. */
const serve = (body: unknown) => {
  replayAlways(jest.spyOn(metaHttp, 'post'), { status: 200, body });
  jest.spyOn(metaHttp, 'get').mockResolvedValue({ status: 404, data: {} } as any);
};

/** fetchAnimeInfo, fetchAnilistInfoById and Manga.fetchMangaInfo for one recorded media. */
const allDetails = async (body: unknown): Promise<any[]> => {
  serve(body);
  return [
    await new Anilist(fakeProvider()).fetchAnimeInfo(String(aot.id)),
    await new Anilist(fakeProvider()).fetchAnilistInfoById(String(aot.id)),
    await new Anilist.Manga(mangaProvider()).fetchMangaInfo(String(aot.id)),
  ];
};

const withStatus = (status: unknown) => {
  const body = copy(byStatus.recordings[0]!.body);
  body.data.Page.media[0].status = status;
  return { status: 200, body };
};

afterEach(() => jest.restoreAllMocks());

describe('AniList mappers (META-11)', () => {
  it.each([
    ['RELEASING', MediaStatus.ONGOING],
    ['FINISHED', MediaStatus.COMPLETED],
    ['NOT_YET_RELEASED', MediaStatus.NOT_YET_AIRED],
    ['CANCELLED', MediaStatus.CANCELLED],
    ['HIATUS', MediaStatus.HIATUS],
  ])('maps status %s to %s', async (status, expected) => {
    const recording = byStatus.recordings.find((r) => r.variables.status === status)!;
    replay(jest.spyOn(metaHttp, 'post'), recording);

    const { results } = await new Anilist(fakeProvider()).advancedSearch(undefined, recording.variables.type);

    expect(results[0]!.status).toBe(expected);
  });

  it.each([null, undefined, 'SOMETHING_NEW', 'constructor'])('maps status %p to Unknown', async (status) => {
    replay(jest.spyOn(metaHttp, 'post'), withStatus(status));

    const { results } = await new Anilist(fakeProvider()).advancedSearch();

    expect(results[0]!.status).toBe(MediaStatus.UNKNOWN);
  });

  it('maps the status of results, details, recommendations and relations alike', async () => {
    serve(trending.body);
    const { results } = await new Anilist(fakeProvider()).fetchAnimeGenres(['Action']);
    expect(results.map((r) => r.status)).toEqual([MediaStatus.ONGOING, MediaStatus.ONGOING]);

    for (const info of await allDetails(attackOnTitan.body)) {
      expect(info.status).toBe(MediaStatus.COMPLETED);
      expect((info.recommendations as IAnimeResult[]).map((r) => r.status)).toEqual([
        MediaStatus.COMPLETED,
        MediaStatus.COMPLETED,
        MediaStatus.COMPLETED,
      ]);
      expect((info.relations as IAnimeResult[]).map((r) => r.status)).toEqual([
        MediaStatus.COMPLETED,
        MediaStatus.COMPLETED,
        MediaStatus.COMPLETED,
      ]);
    }
  });

  it('reports hiatus media as Hiatus in results, details, recommendations, relations and schedules', async () => {
    // AniList answers RELEASING for these unless the query asks for status(version: 2).
    const search = copy(bungakuShoujo.body);
    search.data.Page.media[0].status = 'HIATUS';
    const browse = copy(trending.body);
    browse.data.Page.media[0].status = 'HIATUS';
    const detail = copy(attackOnTitan.body);
    detail.data.Media.status = 'HIATUS';
    detail.data.Media.recommendations.edges[0].node.mediaRecommendation.status = 'HIATUS';
    detail.data.Media.relations.edges[0].node.status = 'HIATUS';
    const schedule = copy(airingSchedule.body);
    schedule.data.Page.airingSchedules[0].media.status = 'HIATUS';

    serve(search);
    const [searched] = (await new Anilist(fakeProvider()).search('x')).results;
    const [advanced] = (await new Anilist(fakeProvider()).advancedSearch('x')).results;
    jest.restoreAllMocks();
    serve(browse);
    const browsed = await Promise.all([
      new Anilist(fakeProvider()).fetchTrendingAnime(),
      new Anilist(fakeProvider()).fetchPopularAnime(),
      new Anilist(fakeProvider()).fetchAnimeGenres(['Action']),
    ]);
    jest.restoreAllMocks();
    serve(schedule);
    const [scheduled] = (await new Anilist(fakeProvider()).fetchAiringSchedule()).results;
    jest.restoreAllMocks();
    const details = await allDetails(detail);

    const statuses = [
      searched,
      advanced,
      ...browsed.map((page) => page.results[0]),
      scheduled,
      ...details.flatMap((info) => [info, info.recommendations[0], info.relations[0]]),
    ].map((media) => media!.status);
    expect(statuses).toEqual(Array(15).fill(MediaStatus.HIATUS));
  });

  it('returns the genres of trending, popular and by-genre results', async () => {
    serve(trending.body);

    for (const page of [
      await new Anilist(fakeProvider()).fetchTrendingAnime(),
      await new Anilist(fakeProvider()).fetchPopularAnime(),
      await new Anilist(fakeProvider()).fetchAnimeGenres(['Action']),
    ]) {
      expect(page.results.map((r) => r.genres)).toEqual([
        ['Action', 'Fantasy'],
        ['Comedy', 'Drama', 'Romance', 'Slice of Life'],
      ]);
    }
  });

  it('uses the banner as the cover, or the largest cover image when there is none', async () => {
    replay(jest.spyOn(metaHttp, 'post'), bungakuShoujo);
    const media = bungakuShoujo.body.data.Page.media;

    const { results } = await new Anilist(fakeProvider()).search('"Bungaku Shoujo"');

    expect(results.map((r) => [r.id, r.image, r.cover])).toEqual([
      ['6408', media[0]!.coverImage.extraLarge, media[0]!.coverImage.extraLarge],
      ['111993', media[1]!.coverImage.extraLarge, media[1]!.bannerImage],
      ['7669', media[2]!.coverImage.extraLarge, media[2]!.coverImage.extraLarge],
    ]);
  });

  it.each([
    ['extraLarge', {}, 'xl'],
    ['large without extraLarge', { extraLarge: null }, 'l'],
    ['medium without the larger sizes', { extraLarge: null, large: null }, 'm'],
    ['no image without any size', { extraLarge: null, large: null, medium: null }, undefined],
  ])('picks %s as image and cover in every mapper', async (_size, missing, expected) => {
    const coverImage = { extraLarge: 'xl', large: 'l', medium: 'm', color: '#fff', ...missing };
    const search = copy(bungakuShoujo.body);
    Object.assign(search.data.Page.media[0], { coverImage, bannerImage: null });
    const browse = copy(trending.body);
    Object.assign(browse.data.Page.media[0], { coverImage, bannerImage: null });
    const detail = copy(attackOnTitan.body);
    Object.assign(detail.data.Media, { coverImage, bannerImage: null });
    Object.assign(detail.data.Media.recommendations.edges[0].node.mediaRecommendation, { coverImage, bannerImage: null });
    Object.assign(detail.data.Media.relations.edges[0].node, { coverImage, bannerImage: null });

    serve(search);
    const [searched] = (await new Anilist(fakeProvider()).search('x')).results;
    jest.restoreAllMocks();
    serve(browse);
    const [browsed] = (await new Anilist(fakeProvider()).fetchTrendingAnime()).results;
    const [info] = await allDetails(detail);

    for (const media of [searched, browsed, info, info!.recommendations![0], info!.relations![0]]) {
      expect([media!.image, media!.cover]).toEqual([expected, expected]);
    }
    const episodes = await new Anilist(fakeProvider([{ id: 'ep-1', number: 1 }])).fetchEpisodesListById('99147');
    expect(episodes[0]!.image).toBe(expected);
  });

  it('gives recommendations, relations and characters one shape in every method', async () => {
    const [animeInfo, infoById, mangaInfo] = await allDetails(attackOnTitan.body);
    const fma = aot.recommendations.edges[0]!.node.mediaRecommendation!;
    const chibi = aot.relations.edges[2]!;
    const mikasa = aot.characters.edges[0]!;

    expect(infoById!.recommendations![0]).toEqual({
      id: '5114',
      malId: 5114,
      title: fma.title,
      status: MediaStatus.COMPLETED,
      episodes: 64,
      chapters: null,
      image: fma.coverImage.extraLarge,
      cover: fma.bannerImage,
      color: '#e4c993',
      rating: 90,
      type: 'TV',
    });
    expect(infoById!.relations![2]).toEqual({
      id: '108942',
      malId: 39477,
      relationType: 'OTHER',
      title: chibi.node.title,
      status: MediaStatus.COMPLETED,
      episodes: 4,
      chapters: null,
      image: chibi.node.coverImage.extraLarge,
      cover: chibi.node.coverImage.extraLarge,
      color: '#e4c993',
      rating: 76,
      type: 'SPECIAL',
    });
    expect(infoById!.characters[0]).toEqual({
      id: 40881,
      role: 'MAIN',
      name: { first: 'Mikasa', last: 'Ackerman', full: 'Mikasa Ackerman', native: mikasa.node.name.native, userPreferred: 'Mikasa Ackerman' },
      image: mikasa.node.image.large,
      voiceActors: [
        {
          id: 100142,
          language: 'Japanese',
          name: { first: 'Yui', last: 'Ishikawa', full: 'Yui Ishikawa', native: '石川由依', userPreferred: 'Yui Ishikawa' },
          image: mikasa.voiceActors[0]!.image.large,
        },
        {
          id: 96804,
          language: 'English',
          name: { first: 'Trina', last: 'Nishimura', full: 'Trina Nishimura', native: null, userPreferred: 'Trina Nishimura' },
          image: mikasa.voiceActors[1]!.image.large,
        },
      ],
    });
    for (const info of [animeInfo, mangaInfo]) {
      expect(info!.recommendations).toEqual(infoById!.recommendations);
      expect(info!.relations).toEqual(infoById!.relations);
      expect(info!.characters).toEqual(infoById!.characters);
    }
  });

  it('skips a recommendation AniList hides instead of failing the whole lookup', async () => {
    // Recorded as is: one of 99147's recommendations comes back with `mediaRecommendation: null`.
    expect(aot.recommendations.edges.filter((e) => e.node.mediaRecommendation === null)).toHaveLength(1);

    for (const info of await allDetails(attackOnTitan.body)) {
      expect((info.recommendations as IAnimeResult[]).map((r) => r.id)).toEqual(['5114', '1818', '101348']);
    }
  });

  it('requests and returns title.userPreferred', async () => {
    for (const info of await allDetails(attackOnTitan.body)) {
      expect(info.title).toEqual({
        romaji: 'Shingeki no Kyojin Season 3',
        english: 'Attack on Titan Season 3',
        native: aot.title.native,
        userPreferred: 'Shingeki no Kyojin Season 3',
      });
    }
  });

  it('returns no placeholder hashes', async () => {
    serve(bungakuShoujo.body);
    const searched = await new Anilist(fakeProvider()).search('x');
    jest.restoreAllMocks();
    serve(trending.body);
    const browsed = await new Anilist(fakeProvider()).fetchPopularAnime();
    const details = await allDetails(attackOnTitan.body);

    const json = JSON.stringify([searched, browsed, details]);
    expect(json).not.toMatch(/imageHash|coverHash|thumbnailHash/);
    expect(json).not.toContain('"hash"');
  });

});

describe('AniList list results', () => {
  // The recorded media with fields the old queries didn't ask for; the replay answers only what the
  // query selects, so a field the query leaves out stays missing.
  const withFields = (status: string, fields: Record<string, unknown>) => {
    const recording = copy(byStatus.recordings.find((r) => r.variables.status === status)!);
    Object.assign(recording.body.data.Page.media[0], fields);
    return recording;
  };

  it("gives an anime's season, duration and next episode, and no chapter counts", async () => {
    replay(jest.spyOn(metaHttp, 'post'), withFields('RELEASING', { duration: 24 }));

    const [onePiece] = (await new Anilist(fakeProvider()).advancedSearch()).results;

    expect(onePiece).toEqual(
      expect.objectContaining({
        season: 'FALL',
        duration: 24,
        nextAiringEpisode: { airingTime: 1798985760, timeUntilAiring: 6853072, episode: 1181 },
      })
    );
    expect([onePiece!.totalChapters, onePiece!.volumes]).toEqual([undefined, undefined]);
  });

  it("gives a manga's chapter and volume counts, and nothing for what AniList leaves empty", async () => {
    replay(jest.spyOn(metaHttp, 'post'), withFields('HIATUS', { chapters: 327, volumes: 37, duration: null }));

    const [vagabond] = (await new Anilist(fakeProvider()).advancedSearch(undefined, 'MANGA')).results;

    expect(vagabond).toEqual(expect.objectContaining({ totalChapters: 327, volumes: 37 }));
    expect([vagabond!.season, vagabond!.duration, vagabond!.nextAiringEpisode]).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('gives the same fields in search, Manga.search, the feeds and the airing schedule', async () => {
    const search = copy(bungakuShoujo.body);
    Object.assign(search.data.Page.media[0], { duration: 24, chapters: 12, volumes: 2 });
    serve(search);
    const [searched] = (await new Anilist(fakeProvider()).search('x')).results;
    const [mangaSearched] = (await new Anilist.Manga(mangaProvider()).search('x')).results;
    jest.restoreAllMocks();
    serve(trending.body);
    const [trended] = (await new Anilist(fakeProvider()).fetchTrendingAnime()).results;
    jest.restoreAllMocks();
    const schedule = copy(airingSchedule.body);
    Object.assign(schedule.data.Page.airingSchedules[0].media, {
      season: 'FALL',
      nextAiringEpisode: { airingAt: 1792680960, timeUntilAiring: 548262, episode: 4 },
    });
    serve(schedule);
    const [scheduled] = (await new Anilist(fakeProvider()).fetchAiringSchedule()).results;

    expect(searched).toEqual(expect.objectContaining({ season: 'SPRING', duration: 24 }));
    expect(mangaSearched).toEqual(expect.objectContaining({ totalChapters: 12, volumes: 2 }));
    expect(trended).toEqual(
      expect.objectContaining({
        season: 'SUMMER',
        duration: 24,
        nextAiringEpisode: { airingTime: 1792682760, timeUntilAiring: 550062, episode: 17 },
      })
    );
    expect(scheduled).toEqual(
      expect.objectContaining({
        season: 'FALL',
        nextAiringEpisode: { airingTime: 1792680960, timeUntilAiring: 548262, episode: 4 },
      })
    );
  });
});
