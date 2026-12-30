<h1>AniSuge</h1>

```ts
const anisuge = new ANIME.AniSuge();
```

The constructor takes an optional provider context and base URL, `new ANIME.AniSuge(ctx?, customBaseURL?)`. See the [anime guide](../../guides/anime.md).

AniSuge is `anisuge.tv`, a hianime-style site (the template AniKoto uses) with sub and dub servers listed apart. It needs no sign-in and no captcha, and serves soft subtitles. Its episode embeds are [MegaPlay](../../../src/extractors/megaplay.ts) players on two hosts, `megaplay.buzz` and `vidtube.site`, so no new extractor is needed.

<details>
<summary>What the provider reads</summary>

| Step    | Request                                                             | What it gives                                                                      |
| ------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| search  | `GET /filter?keyword=<query>`                                        | one page of result cards                                                            |
| info    | `GET /anime/<slug>`                                                  | the title, its poster, synopsis, genres, studios and airing dates                   |
| info    | `GET /ajax/episode/list/<site anime id>`                             | the episodes, each with the encrypted `data-ids` blob its servers are fetched by    |
| servers | `GET /ajax/server/list?servers=<the episode's data-ids blob>`        | the servers, grouped by audio (`sub`, `dub`)                                        |
| servers | `GET /ajax/server?get=<link id>`                                     | each server's embed URL                                                             |
| sources | the MegaPlay extractor over the chosen server's embed URL            | the HLS renditions and the subtitle files                                          |

`/ajax/server/list` accepts nothing but the episode's `data-ids` blob: its own episode id, `episodeId`, `ep` and `id` all answer `{"status":500,"result":"Bad request"}`. The blob is in the episode list and nowhere else, so the provider keeps that list (by the site's anime id, for five minutes) and reads the blob back out of it. It is large: One Piece's is 850 KB.

The search is a substring match over the site's titles, which include their own original titles, and it answers one page of about 28 results whatever the page number; asking for a later page returns an empty one. The site also renames some titles to dodge takedowns ("My Star Season 3" for *Oshi no Ko*'s third season), so a title is passed through as the site spells it.

</details>

<h2>Methods</h2>

- [search](#search)
- [fetchAnimeInfo](#fetchanimeinfo)
- [fetchEpisodeServers](#fetchepisodeservers)
- [fetchEpisodeSources](#fetchepisodesources)

### search

> Note: This method is a subclass of the [`BaseParser`](../../../src/models/base-parser.ts) class, meaning it is available across most categories.

<h4>Parameters</h4>

| Parameter | Type     | Description                                                                         |
| --------- | -------- | ----------------------------------------------------------------------------------- |
| query     | `string` | query to search for. (_In this case, We're searching for `Oshi no Ko`_)              |
| page      | `number` | optional, counts from 1. The site answers one page, and an empty one past it         |

```ts
anisuge.search('Oshi no Ko').then((data) => {
  console.log(data);
});
```

returns a promise which resolves into an array of anime. (_[`Promise<ISearch<IAnimeResult[]>>`](../../../src/models/types.ts)_)\
output:

```js
{
  currentPage: 1,
  hasNextPage: false,
  totalResults: 28,
  results: [
    {
      id: 'oshi-no-ko-season-3-w4eee',
      title: 'My Star Season 3',
      japaneseTitle: '[Oshi no Ko] 3rd Season',
      url: 'https://anisuge.tv/anime/oshi-no-ko-season-3-w4eee',
      image: 'https://cdn.anipixcdn.co/thumbnail/7f2f505d40f3598bf177325a7fb53f4f.jpg',
      type: 'TV',
      sub: 11,
      dub: 11,
      totalEpisodes: 11
    }
    // ...
  ]
}
```

### fetchAnimeInfo

<h4>Parameters</h4>

| Parameter | Type     | Description                                                                                                 |
| --------- | -------- | ----------------------------------------------------------------------------------------------------------- |
| id        | `string` | takes the anime id as a parameter. (_the show slug, found in the search results or the anime info object_)   |

```ts
anisuge.fetchAnimeInfo('oshi-no-ko-season-3-w4eee').then((data) => {
  console.log(data);
});
```

returns a promise which resolves into an anime info object (including the episodes). (_[`Promise<IAnimeInfo>`](../../../src/models/types.ts)_)\
output:

```js
{
  id: 'oshi-no-ko-season-3-w4eee',
  title: 'My Star Season 3',
  japaneseTitle: '[Oshi no Ko] 3rd Season',
  url: 'https://anisuge.tv/anime/oshi-no-ko-season-3-w4eee',
  image: 'https://cdn.anipixcdn.co/thumbnail/7f2f505d40f3598bf177325a7fb53f4f.jpg',
  type: 'TV',
  status: 'Completed',
  rating: 8.6,
  season: 'WINTER',
  startDate: { year: 2026, month: 1, day: 14 },
  duration: 23, // minutes
  description: 'Satisfied with his investigation of Lala Lai Theatrical Company...',
  genres: [ 'Seinen', 'Drama' ],
  studios: [ 'Doga Kobo' ],
  producers: [ 'Shueisha', 'Kadokawa' ],
  malId: '60058',
  totalEpisodes: 11,
  sub: 11,
  dub: 11,
  hasSub: true,
  hasDub: true,
  episodes: [
    {
      id: '8564$episode$129998',
      number: 1,
      title: 'Episode 1',
      url: 'https://anisuge.tv/anime/oshi-no-ko-season-3-w4eee/ep-1',
      isSubbed: true,
      isDubbed: true
    },
    {
      id: '8564$episode$130228',
      number: 2,
      title: 'Episode 2',
      url: 'https://anisuge.tv/anime/oshi-no-ko-season-3-w4eee/ep-2',
      isSubbed: true,
      isDubbed: true
    }
    // ...
  ]
}
```

The episode id is `<site anime id>$episode$<site episode id>`, the library's hianime-style id. The first part is the site's own numeric anime id, which is what its episode list is fetched by: `fetchEpisodeServers` and `fetchEpisodeSources` read the episode list back (from the provider's cache) to find the episode's server blob.

An episode's title is the site's `data-num`, which for many titles is just `Episode 1`; for others it is the episode's real title. The `Aired:` row gives only a start date for a running title (`Oct 20, 1999 to ?`), so `endDate` stays unset until the site knows it.

### fetchEpisodeServers

<h4>Parameters</h4>

| Parameter | Type       | Description                                                                    |
| --------- | ---------- | -------------------------------------------------------------------------------- |
| episodeId | `string`   | takes the episode id as a parameter. (_episode id can be found in the anime info object_) |
| subOrDub  | `SubOrDub` | which audio's servers to list; the site lists each audio's servers apart          |

```ts
anisuge.fetchEpisodeServers('8564$episode$129998', SubOrDub.SUB).then((data) => {
  console.log(data);
});
```

returns a promise which resolves into an array of episode servers. (_[`Promise<IEpisodeServer[]>`](../../../src/models/types.ts)_)\
output:

```js
[
  {
    name: 'megaplay-vidstream-2',
    url: 'https://megaplay.buzz/stream/s-2/163293/sub',
    label: 'Vidstream-2',
    isDub: false
  },
  {
    name: 'megaplay-hd-2',
    url: 'https://megaplay.buzz/stream/s-2/163293/sub?s=bcdn',
    label: 'HD-2',
    isDub: false
  },
  {
    name: 'megaplay-vidplay',
    url: 'https://vidtube.site/stream/s-2/163293/sub',
    label: 'VidPlay',
    isDub: false
  }
]
```

Each server is named after its extractor, `<extractor>-<label>`. `VidPlay` lives on `vidtube.site`, which runs the same player as `megaplay.buzz`, so MegaPlay reads it too. A title with one audio lists one group of servers; asking for the other audio still returns what the site has, with `isDub` as the site groups it.

### fetchEpisodeSources

<h4>Parameters</h4>

| Parameter | Type       | Description                                                                                     |
| --------- | ---------- | ------------------------------------------------------------------------------------------------- |
| episodeId | `string`   | takes the episode id as a parameter                                                              |
| server    | `string`   | optional, a server name from `fetchEpisodeServers` (or the start of one); the first server when omitted |
| subOrDub  | `SubOrDub` | optional, default `SubOrDub.SUB`                                                                 |

In this example, we're getting the sources for the first episode of Oshi no Ko's third season.

```ts
anisuge.fetchEpisodeSources('8564$episode$129998', 'megaplay-vidstream-2').then((data) => {
  console.log(data);
});
```

returns a promise which resolves into the episode's sources. (_[`Promise<ISource>`](../../../src/models/types.ts)_)\
output:

```js
{
  sources: [
    {
      url: 'https://fetch1.nexabloom.top/anime/7f2f505d40f3598bf177325a7fb53f4f/6bb5494931d7c033043ee7ce5a6e7112/index-f1-v1-a1.m3u8',
      isM3U8: true,
      quality: '1080p'
    },
    {
      url: 'https://fetch1.nexabloom.top/anime/7f2f505d40f3598bf177325a7fb53f4f/6bb5494931d7c033043ee7ce5a6e7112/index-f2-v1-a1.m3u8',
      isM3U8: true,
      quality: '720p'
    },
    {
      url: 'https://fetch1.nexabloom.top/anime/7f2f505d40f3598bf177325a7fb53f4f/6bb5494931d7c033043ee7ce5a6e7112/index-f3-v1-a1.m3u8',
      isM3U8: true,
      quality: '360p'
    },
    {
      url: 'https://fetch1.nexabloom.top/anime/7f2f505d40f3598bf177325a7fb53f4f/6bb5494931d7c033043ee7ce5a6e7112/master.m3u8',
      isM3U8: true,
      quality: 'auto'
    }
  ],
  subtitles: [
    {
      url: 'https://hc6kp.mysubsplay.com/anime/7f2f505d40f3598bf177325a7fb53f4f/6bb5494931d7c033043ee7ce5a6e7112/subtitles/383ffb79a64cb45337afde530c0e2413.vtt',
      lang: 'English'
    },
    {
      url: 'https://yaf6t.emeralddrift.world/anime/7f2f505d40f3598bf177325a7fb53f4f/6bb5494931d7c033043ee7ce5a6e7112/preview/thumbnails.vtt',
      lang: 'thumbnails'
    }
  ],
  headers: {
    Referer: 'https://megaplay.buzz/',
    Origin: 'https://megaplay.buzz',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
  },
  intro: { start: 322, end: 422 },
  embedURL: 'https://megaplay.buzz/stream/s-2/163293/sub'
}
```

Make sure to pass the `headers` property to your player: the renditions and the subtitle files are served only with that `Referer`. The `thumbnails` subtitle is the player's seek-preview track, not a caption track.

The site lists skip times with each server, but always as `[0, 0]`; the extractor's own `intro` and `outro` are used instead, and a range that skips nothing is left out.

<p align="end">(<a href="../../guides/anime.md">back to anime providers list</a>)</p>
