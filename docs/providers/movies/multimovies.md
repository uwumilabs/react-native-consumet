<h1>MultiMovies</h1>

```ts
const multimovies = new MOVIES.MultiMovies();
```

The constructor takes an optional provider context and base URL, `new MOVIES.MultiMovies(ctx?, customBaseURL?)`; the older `new MOVIES.MultiMovies(customBaseURL?)` still works. See the [movies guide](../../guides/movies.md).

MultiMovies (m1.multimovies.living) lists movies and series from TMDB. Ids are the site's page paths: `movie/<slug>-<id>`, `series/<slug>-<id>`, and for an episode `series/<slug>-<id>/season/<n>/episode/<n>`. Its players are third-party embeds; the provider lists the ones the library has an extractor for: **GD mirror** (`GdMirror`, plain HLS through EarnVids, tried first) and **Cineverse** (`Cineverse`, HLS with separate audio tracks).

<h2>Methods</h2>

- [search](#search)
- [fetchMediaInfo](#fetchmediainfo)
- [fetchEpisodeServers](#fetchepisodeservers)
- [fetchEpisodeSources](#fetchepisodesources)
- [fetchPopular](#fetchpopular)
- [fetchByGenre](#fetchbygenre)

### search

<h4>Parameters</h4>

| Parameter       | Type     | Description                                                                         |
| --------------- | -------- | ----------------------------------------------------------------------------------- |
| query           | `string` | query to search for                                                                 |
| page (optional) | `number` | page number (default: 1). The site answers a search with one page; later pages are empty |

```ts
multimovies.search('jujutsu kaisen').then((data) => {
  console.log(data);
});
```

returns a promise which resolves into an array of movies and series. (_[`Promise<ISearch<IMovieResult>>`](../../../src/models/types.ts)_)\
output:

```js
{
  currentPage: 1,
  hasNextPage: false,
  totalResults: 4,
  results: [
    {
      id: 'series/jujutsu-kaisen-5069',
      title: 'Jujutsu Kaisen',
      url: 'https://m1.multimovies.living/series/jujutsu-kaisen-5069',
      image: 'https://image.tmdb.org/t/p/w500/aIyREVCO5FqS2vPpk35ofW32YPx.jpg',
      releaseDate: '2026',
      rating: 8.6,
      type: 'TV Series'
    },
    {...},
  ]
}
```

### fetchMediaInfo

<h4>Parameters</h4>

| Parameter | Type     | Description                                    |
| --------- | -------- | ---------------------------------------------- |
| mediaId   | `string` | a media id from the search results, or its URL |

```ts
multimovies.fetchMediaInfo('series/jujutsu-kaisen-5069').then((data) => {
  console.log(data);
});
```

returns a promise which resolves into an object of media info, with every season's episodes (a movie is its own single episode). (_[`Promise<IMovieInfo>`](../../../src/models/types.ts)_)\
output:

```js
{
  id: 'series/jujutsu-kaisen-5069',
  title: 'Jujutsu Kaisen',
  url: 'https://m1.multimovies.living/series/jujutsu-kaisen-5069',
  image: 'https://image.tmdb.org/t/p/original/aIyREVCO5FqS2vPpk35ofW32YPx.jpg',
  cover: 'https://image.tmdb.org/t/p/w780/3wymoL9HYpllpFrcD8VCvemktGg.jpg',
  description: '...',
  type: 'TV Series',
  releaseDate: '2026',
  genres: ['Animation', 'Anime'],
  rating: 8.6,
  trailer: { id: 'f8JWhakG2Pc', url: 'https://www.youtube.com/embed/f8JWhakG2Pc' },
  episodes: [
    {
      id: 'series/jujutsu-kaisen-5069/season/1/episode/1',
      season: 1,
      number: 1,
      title: 'Ryomen Sukuna',
      description: 'After visiting his beloved grandfather in the hospital, ...',
      url: 'https://m1.multimovies.living/series/jujutsu-kaisen-5069/season/1/episode/1',
      image: 'https://image.tmdb.org/t/p/w500/3wymoL9HYpllpFrcD8VCvemktGg.jpg',
      duration: '24m'
    },
    {...}, // seasons 1 to 3, 59 episodes
  ]
}
```

### fetchEpisodeServers

<h4>Parameters</h4>

| Parameter | Type     | Description                                          |
| --------- | -------- | ---------------------------------------------------- |
| episodeId | `string` | an episode id from `fetchMediaInfo`, or a movie's id |

```ts
multimovies.fetchEpisodeServers('series/jujutsu-kaisen-5069/season/1/episode/1').then((data) => {
  console.log(data);
});
```

returns a promise which resolves into the episode's servers, GD mirror first. (_[`Promise<IEpisodeServer[]>`](../../../src/models/types.ts)_)\
output:

```js
[
  {
    name: 'gdmirror-gd-mirror',
    url: 'https://streams.theneozen.com/embed/tv/95479/1/1?key=e11a7debaaa4f5d25b671706ffe4d2acb56efbd4',
    label: 'GD mirror'
  },
  {
    name: 'cineverse-cineverse',
    url: 'https://rozgarlelo.modiplay.xyz/embed/tmdb/tv?id=95479&s=1&e=1',
    label: 'Cineverse'
  }
]
```

### fetchEpisodeSources

<h4>Parameters</h4>

| Parameter          | Type     | Description                                                                                             |
| ------------------ | -------- | ------------------------------------------------------------------------------------------------------- |
| episodeId          | `string` | an episode id from `fetchMediaInfo`, or a movie's id                                                    |
| mediaId (optional) | `string` | not used                                                                                                |
| server (optional)  | `string` | a server name from `fetchEpisodeServers` (`gdmirror`, `cineverse`), or the start of one. _default: the first server_ |

```ts
multimovies.fetchEpisodeSources('series/jujutsu-kaisen-5069/season/1/episode/1').then((data) => {
  console.log(data);
});
```

returns a promise which resolves into the episode's sources and subtitles. (_[`Promise<ISource>`](../../../src/models/types.ts)_) Stream URLs expire and are tied to the network that asked for them: extract on the device that plays.\
output (GD mirror: one source per file the site has, each an HLS master whose audio tracks are listed in it):

```js
{
  headers: { Referer: 'https://morencius.com/' },
  sources: [
    {
      url: 'https://<cdn>.acek-cdn.com/hls2/01/07744/60eqvk57ltyy_,l,n,h,.urlset/master.m3u8?t=...',
      isM3U8: true,
      quality: '1080p AMZN WEB-DL',
      server: 'earnvids',
      size: 352404316
    }
  ],
  subtitles: [{ url: 'https://.../60eqvk57ltyy_eng.vtt', lang: 'English' }, ...],
  embedURL: 'https://streams.theneozen.com/embed/tv/95479/1/1?key=...'
}
```

Cineverse answers with one HLS master (`master.txt`, its segments named `.woff2`), its audio tracks (Hindi, English, Japanese) in separate renditions, and VTT subtitles; set the player's type from `isM3U8`.

### fetchPopular

```ts
multimovies.fetchPopular().then((data) => {
  console.log(data);
});
```

returns a promise which resolves into a page of the site's trending titles, 30 a page, in the shape `search` gives. (_[`Promise<ISearch<IMovieResult>>`](../../../src/models/types.ts)_)

### fetchByGenre

<h4>Parameters</h4>

| Parameter       | Type     | Description                       |
| --------------- | -------- | --------------------------------- |
| genre           | `string` | a genre slug, e.g. `action`       |
| page (optional) | `number` | page number (default: 1)          |

```ts
multimovies.fetchByGenre('action', 2).then((data) => {
  console.log(data);
});
```

returns a promise which resolves into a page of the genre's titles, 30 a page, in the shape `search` gives. (_[`Promise<ISearch<IMovieResult>>`](../../../src/models/types.ts)_)

<p align="end">(<a href="../../guides/movies.md">back to movie providers list</a>)</p>
