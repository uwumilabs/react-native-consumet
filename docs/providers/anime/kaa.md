<h1>Kaa</h1>

```ts
const kaa = new ANIME.Kaa();
```

The constructor takes an optional provider context and base URL, `new ANIME.Kaa(ctx?, customBaseURL?)`. See the [anime guide](../../guides/anime.md).

Kaa is a Nuxt app over a small JSON API at `kaa.al` (formerly `kaa.lt`, which is a mirror of the same catalogue). It needs no sign-in and no captcha, and serves soft subtitles. Its episode embeds live on `krussdomi.com`, read by the [Krussdomi](../../../src/extractors/krussdomi.ts) extractor.

<details>
<summary>What the provider reads</summary>

| Step    | Request                                                     | What it gives                                                                                  |
| ------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| search  | `GET /api/anime`                                            | the whole catalogue in one answer, filtered in the provider                                     |
| info    | `GET /api/show/<slug>`                                      | the title, its poster and banner, genres, season and dates                                       |
| info    | `GET /api/show/<slug>/language`                             | the audio the site offers (`ja-JP`, and `en-US` when there's a dub)                              |
| info    | `GET /api/show/<slug>/episodes?ep=1&lang=<locale>`          | the episode list                                                                                 |
| servers | `GET /<slug>/ep-<number>-<hash>`                            | the episode page, which server-renders its servers                                               |
| sources | the Krussdomi extractor over the chosen server's embed URL  | the HLS master playlist, its renditions and the subtitle files                                   |

`/api/anime` ignores its query string: `q`, `search`, `page` and `slug` all answer the same 38 KB document. So the provider fetches it once (kept for ten minutes) and filters it here. A search is therefore a substring match over the site's titles, English titles and original titles.

</details>

<h2>Methods</h2>

- [search](#search)
- [fetchAnimeInfo](#fetchanimeinfo)
- [fetchEpisodeServers](#fetchepisodeservers)
- [fetchEpisodeSources](#fetchepisodesources)

### search

> Note: This method is a subclass of the [`BaseParser`](../../../src/models/base-parser.ts) class, meaning it is available across most categories.

<h4>Parameters</h4>

| Parameter | Type     | Description                                                            |
| --------- | -------- | ---------------------------------------------------------------------- |
| query     | `string` | query to search for. (_In this case, We're searching for `Oshi no Ko`_) |
| page      | `number` | optional, counts from 1. The catalogue is filtered whole, so every page holds the same results |

```ts
kaa.search('Oshi no Ko').then((data) => {
  console.log(data);
});
```

returns a promise which resolves into an array of anime. (_[`Promise<ISearch<IAnimeResult[]>>`](../../../src/models/types.ts)_)\
output:

```js
{
  currentPage: 1,
  hasNextPage: false,
  totalResults: 2,
  results: [
    {
      id: 'oshi-no-ko-38b7',
      title: 'Oshi no Ko',
      url: 'https://kaa.al/oshi-no-ko-38b7',
      image: 'https://kaa.al/image/poster/oshi-no-ko-3d13-hq.jpg',
      type: 'TV',
      status: 'Completed',
      releaseDate: '2023'
    },
    {
      id: 'oshi-no-ko-season-2-dd22',
      title: 'Oshi no Ko 2nd Season',
      url: 'https://kaa.al/oshi-no-ko-season-2-dd22',
      image: 'https://kaa.al/image/poster/oshi-no-ko-season-2-6c40-hq.jpg',
      type: 'TV',
      status: 'Completed',
      releaseDate: '2024'
    }
  ]
}
```

The site decorates some titles with quotes (`"Oshi no Ko"`) and brackets (`[Oshi No Ko]`); the provider strips them, so a title matches what an app would show.

### fetchAnimeInfo

<h4>Parameters</h4>

| Parameter | Type     | Description                                                                                               |
| --------- | -------- | --------------------------------------------------------------------------------------------------------- |
| id        | `string` | takes the anime id as a parameter. (_the show slug, found in the search results or the anime info object_) |

```ts
kaa.fetchAnimeInfo('oshi-no-ko-38b7').then((data) => {
  console.log(data);
});
```

returns a promise which resolves into an anime info object (including the episodes). (_[`Promise<IAnimeInfo>`](../../../src/models/types.ts)_)\
output:

```js
{
  id: 'oshi-no-ko-38b7',
  title: 'Oshi no Ko',
  japaneseTitle: '【推しの子】',
  url: 'https://kaa.al/oshi-no-ko-38b7',
  image: 'https://kaa.al/image/poster/oshi-no-ko-3d13-hq.jpg',
  cover: 'https://kaa.al/image/banner/oshi-no-ko-6d8d-hq.jpg',
  type: 'TV',
  status: 'Completed',
  releaseDate: '2023',
  totalEpisodes: 11,
  description: 'In the entertainment world, celebrities often show exaggerated versions of themselves...',
  season: 'SPRING',
  startDate: { year: 2023, month: 4, day: 12 },
  endDate: { year: 2023, month: 6, day: 28 },
  duration: 30, // minutes
  genres: [ 'Drama', 'Reincarnation', 'Seinen', 'Showbiz', 'Supernatural' ],
  sub: 11,
  dub: 0,
  hasSub: true,
  hasDub: false,
  episodes: [
    {
      id: 'oshi-no-ko-38b7/ep-1-a9fa61',
      number: 1,
      title: 'Mother and Children',
      image: 'https://kaa.al/image/thumbnail/642602539d33f3e832425d4b/ep-1-2ac1-hq.jpg',
      url: 'https://kaa.al/oshi-no-ko-38b7/ep-1-a9fa61'
    },
    {
      id: 'oshi-no-ko-38b7/ep-2-209155',
      number: 2,
      title: 'The Third Option',
      image: 'https://kaa.al/image/thumbnail/642602539d33f3e832425d4b/ep-2-2ab7-hq.jpg',
      url: 'https://kaa.al/oshi-no-ko-38b7/ep-2-209155'
    }
    // ...
  ]
}
```

The images are names rather than links, and each kind has its own route: a poster is `/image/poster/<name>.jpg`, a banner `/image/banner/<name>.jpg` and an episode's thumbnail `/image/thumbnail/<name>.jpg`. A name under the wrong route answers 404.

The episode id is `<show slug>/ep-<number>-<hash>`, the site's own episode path, so it is reversible: `fetchEpisodeServers` and `fetchEpisodeSources` read the show and the episode's hash back out of it.

`hasDub` is true when the site lists more than one audio for the title. The episodes are the same for both, so `sub` and `dub` count the same list.

### fetchEpisodeServers

<h4>Parameters</h4>

| Parameter | Type      | Description                                                                           |
| --------- | --------- | ------------------------------------------------------------------------------------- |
| episodeId | `string`  | takes the episode id as a parameter. (_episode id can be found in the anime info object_) |
| subOrDub  | `SubOrDub` | accepted for the provider contract; the site lists one server per audio itself         |

```ts
kaa.fetchEpisodeServers('oshi-no-ko-38b7/ep-1-a9fa61').then((data) => {
  console.log(data);
});
```

returns a promise which resolves into an array of episode servers. (_[`Promise<IEpisodeServer[]>`](../../../src/models/types.ts)_)\
output:

```js
[
  {
    name: 'krussdomi-vidstreaming',
    url: 'https://krussdomi.com/cat-player/player?id=64931e11976b2a4a65a2a20c&source=vidstream&ln=ja-JP',
    label: 'VidStreaming'
  },
  {
    name: 'krussdomi-birdstream',
    url: 'https://krussdomi.com/cat-player/player?id=MjU1ZjBmYTQ4NjRhZDkwNThkMzMzZTdlYzA0NzNkODE6YzIzN2M2ZDIxNjA2MjczYzAyODZiZjMzMDA0MThiMzg&type=dash',
    label: 'BirdStream'
  }
]
```

The page server-renders its servers as `servers:[{name:"VidStreaming",shortName:"Vid",src:"…"}]`, with the slashes of each `src` escaped as `\u002F`. The provider unescapes them and names each server after its extractor, `<extractor>-<label>`, as the library's other providers do.

### fetchEpisodeSources

<h4>Parameters</h4>

| Parameter | Type      | Description                                                                                     |
| --------- | --------- | ----------------------------------------------------------------------------------------------- |
| episodeId | `string`  | takes the episode id as a parameter                                                              |
| server    | `string`  | optional, a server name from `fetchEpisodeServers` (or the start of one); the first server when omitted |
| subOrDub  | `SubOrDub` | accepted for the provider contract                                                              |

In this example, we're getting the sources for the first episode of Oshi no Ko.

```ts
kaa.fetchEpisodeSources('oshi-no-ko-38b7/ep-1-a9fa61', 'krussdomi-vidstreaming').then((data) => {
  console.log(data);
});
```

returns a promise which resolves into the episode's sources. (_[`Promise<ISource>`](../../../src/models/types.ts)_)\
output:

```js
{
  sources: [
    {
      quality: 'auto',
      url: 'https://hls.krussdomi.com/manifest/64931e11976b2a4a65a2a20c/master.m3u8',
      isM3U8: true
    }
  ],
  subtitles: [
    {
      url: 'https://subst.krussdomi.com/64931e11976b2a4a65a2a20c/64abae666844d65271b705e8.vtt',
      lang: 'Chinese'
    },
    {
      url: 'https://subst.krussdomi.com/64931e11976b2a4a65a2a20c/64abae076844d65271b70502.vtt',
      lang: 'English'
    }
    // ...
  ],
  headers: {
    Referer: 'https://krussdomi.com/cat-player/player?id=64931e11976b2a4a65a2a20c&source=vidstream&ln=ja-JP',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
  }
}
```

The master playlist lists its audio as a separate rendition rather than as a set of qualities, so `sources` holds the master alone (a player picks the rendition itself). Make sure to pass the `headers` property to your player: the manifest and the subtitle files are served only with that `Referer`.

The `BirdStream` server is a DASH embed (`type=dash`). Its page names a DASH manifest (`…/mpd/<id>/master.mpd`), but the host answers `404 {"error":"not found"}` for it and the site's own player never requests it, so it has no playable sources: `fetchEpisodeSources` throws `Krussdomi: the manifest … didn't answer` rather than handing a player a dead URL. Play `VidStreaming`. A DASH manifest that does answer is returned as a single source with `isDASH: true`.

<p align="end">(<a href="../../guides/anime.md">back to anime providers list</a>)</p>
