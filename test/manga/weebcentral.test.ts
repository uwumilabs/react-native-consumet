import axios from 'axios';
import { MANGA } from '../../src/providers';
import { expectChapterPages, expectMangaInfo, expectMangaSearch } from '../unit/helpers/manga-contract';

jest.setTimeout(120000);

// Live: LIVE_TESTS=1 npx jest test/manga/weebcentral.test.ts

const weebCentral = new MANGA.WeebCentral();
// One Piece: over a thousand chapters, so it also covers a long chapter list.
const ONE_PIECE = '01J76XY7E9FNDZ1DBBM6PBJPFK';

test('search: returns titles that follow the manga contract', async () => {
  const data = await weebCentral.search('one piece');

  expectMangaSearch(data);
  expect(data.currentPage).toBe(1);
  expect(data.results).toContainEqual(
    expect.objectContaining({ id: ONE_PIECE, title: 'One Piece', image: expect.stringContaining(ONE_PIECE) })
  );
});

test('search: pages through the results without repeating ids', async () => {
  const [first, second] = [await weebCentral.search('love'), await weebCentral.search('love', 2)];

  expectMangaSearch(first);
  expectMangaSearch(second, 2, new Set(first.results.map((result) => result.id)));
  expect(first.hasNextPage).toBe(true);
  expect(second.currentPage).toBe(2);
});

test('fetchMangaInfo: returns the details and every chapter in reading order', async () => {
  const data = await weebCentral.fetchMangaInfo(ONE_PIECE);

  expectMangaInfo(data);
  expect(data.title).toBe('One Piece');
  expect(data.authors).toContain('ODA Eiichiro');
  expect(data.genres).toContain('Shounen');
  expect(data.status).toBe('Ongoing');
  expect(data.releaseDate).toBe(1997);
  expect(data.description).toBeTruthy();
  expect(data.chapters!.length).toBeGreaterThan(1000);
  expect(data.chapters![0]).toMatchObject({ title: 'Chapter 1', chapterNumber: 1 });
  expect(data.chapters!.at(-1)!.chapterNumber).toBeGreaterThan(1200);
});

test('fetchChapterPages: returns the pages from 1', async () => {
  const info = await weebCentral.fetchMangaInfo(ONE_PIECE);
  const chapter = info.chapters!.at(-1)!;
  const data = await weebCentral.fetchChapterPages(chapter.id);

  expectChapterPages(data);
  expect(data.length).toBeGreaterThan(1);
  // The image host serves the page without a Referer.
  const image = await axios.get(data[0]!.img, { responseType: 'arraybuffer' });
  expect(image.headers['content-type']).toMatch(/^image\//);
});
