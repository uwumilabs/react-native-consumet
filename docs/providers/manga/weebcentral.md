<h1> WeebCentral </h1>

```ts
const weebCentral = new MANGA.WeebCentral();
```

The constructor takes an optional provider context, `new MANGA.WeebCentral(ctx?)`, whose axios makes every request (default: `createProviderContext()`). Results follow the shape every manga provider returns; see [What every manga provider returns](../../guides/manga.md#what-every-manga-provider-returns).

<details>
<summary>What the provider reads</summary>

| Step   | Request                                                                 | What it gives                                                             |
| ------ | ----------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| search | `GET /search/data?limit=32&offset=…&text=<query>&display_mode=Minimal…`  | a page of result cards (title, type, year, status, tags)                   |
| info   | `GET /series/<manga id>`                                                 | the title, its cover, authors, tags, status, year and synopsis             |
| info   | `GET /series/<manga id>/full-chapter-list`                               | every chapter, newest first, with its id and date                          |
| pages  | `GET /chapters/<chapter id>/images?…&reading_style=long_strip`            | the chapter's page images                                                  |

A search card carries no picture, so its `image` is built from the id, which is where the site serves a title's cover (`https://temp.compsci88.com/cover/fallback/<id>.jpg`). The image host answers without a `Referer`, so no page carries `headerForImage`.

The search endpoint is the one the site's own search page loads over HTMX, so requests send `HX-Request: true`; it takes an offset rather than a page number, 32 titles a page. A manga's id is its ULID (`01J76XY7E9FNDZ1DBBM6PBJPFK`), which the series page answers to with or without its slug.

`full-chapter-list` answers with every chapter in one page, which is 2 MB for a title of One Piece's length, so `fetchMangaInfo` on such a title costs two requests and a few seconds.

</details>

<h2>Methods</h2>

- [search](#search)
- [fetchMangaInfo](#fetchmangainfo)
- [fetchChapterPages](#fetchchapterpages)

### search

> Note: This method is a subclass of the [`BaseParser`](../../../src/models/base-parser.ts) class, meaning it is available across most categories.

<h4>Parameters</h4>

| Parameter       | Type     | Description                                                            |
| --------------- | -------- | ---------------------------------------------------------------------- |
| query           | `string` | query to search for. (_In this case, we're searching for `one piece`_) |
| page (optional) | `number` | page number (default: `1`); the site lists 32 titles a page            |

```ts
weebCentral.search('one piece').then((data) => {
  console.log(data);
});
```

returns a promise which resolves into a page of manga. (_[`Promise<ISearch<IMangaResult>>`](../../../src/models/types.ts)_)\
output:

```js
{
  currentPage: 1,
  hasNextPage: false,
  results: [
    {
      id: '01J76XY7E9FNDZ1DBBM6PBJPFK',
      title: 'One Piece',
      image: 'https://temp.compsci88.com/cover/fallback/01J76XY7E9FNDZ1DBBM6PBJPFK.jpg',
      url: 'https://weebcentral.com/series/01J76XY7E9FNDZ1DBBM6PBJPFK',
      status: 'Ongoing', // MediaStatus.ONGOING
      releaseDate: 1997,
      genres: ['Action', 'Adventure', 'Comedy', 'Drama', 'Fantasy', 'Shounen']
    }
    // ...
  ]
}
```

### fetchMangaInfo

<h4>Parameters</h4>

| Parameter | Type     | Description                                                                        |
| --------- | -------- | ---------------------------------------------------------------------------------- |
| mangaId   | `string` | takes the manga id as a parameter. (_found in the search results or the manga info_) |

```ts
weebCentral.fetchMangaInfo('01J76XY7E9FNDZ1DBBM6PBJPFK').then((data) => {
  console.log(data);
});
```

returns a promise which resolves into the manga's details and its chapters, first chapter first. (_[`Promise<IMangaInfo>`](../../../src/models/types.ts)_)\
output:

```js
{
  id: '01J76XY7E9FNDZ1DBBM6PBJPFK',
  title: 'One Piece',
  image: 'https://temp.compsci88.com/cover/fallback/01J76XY7E9FNDZ1DBBM6PBJPFK.jpg',
  url: 'https://weebcentral.com/series/01J76XY7E9FNDZ1DBBM6PBJPFK',
  description: 'As a child, Monkey D. Luffy dreamed of becoming the King of the Pirates...',
  status: 'Ongoing', // MediaStatus.ONGOING
  releaseDate: 1997,
  authors: ['ODA Eiichiro'],
  genres: ['Action', 'Adventure', 'Comedy', 'Drama', 'Fantasy', 'Shounen'],
  chapters: [
    {
      id: '01J76XYYR7VK2XCSHBZT8BZ4C2',
      title: 'Chapter 1',
      chapterNumber: 1,
      url: 'https://weebcentral.com/chapters/01J76XYYR7VK2XCSHBZT8BZ4C2',
      releaseDate: '1997-07-19T00:00:00.000Z'
    }
    // ...
  ]
}
```

A chapter's `title` is the site's label, `Chapter <number>`, or the label it puts after the number when it has one.

### fetchChapterPages

<h4>Parameters</h4>

| Parameter | Type     | Description                                                                            |
| --------- | -------- | -------------------------------------------------------------------------------------- |
| chapterId | `string` | takes the chapter id as a parameter. (_found in the chapters of the manga info object_) |

```ts
weebCentral.fetchChapterPages('01MAS7GABF1F71E6XZN7RB6ZFB').then((data) => {
  console.log(data);
});
```

returns a promise which resolves into the chapter's pages, numbered from 1. (_[`Promise<IMangaChapterPage[]>`](../../../src/models/types.ts)_)\
output:

```js
[
  {
    img: 'https://temp.compsci88.com/manga/One-Piece/1203-001.png',
    page: 1
  },
  {
    img: 'https://temp.compsci88.com/manga/One-Piece/1203-002.png',
    page: 2
  }
  // ...
]
```

<p align="end">(<a href="../../guides/manga.md">back to manga providers list</a>)</p>
