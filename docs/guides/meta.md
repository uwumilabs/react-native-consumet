<h1 align="center">react-native-consumet</h1>

<h2>META</h2>

Meta providers combine a metadata service (AniList, TMDB, MyAnimeList) with an anime or movie provider: titles, images and episode lists come from the service, and episode servers and sources from the provider you pass in.

Pass a provider explicitly. A meta provider built without one falls back to a bundled class (`ANIME.AniKoto` for `Anilist` and `Myanimelist`, `MOVIES.NetflixMirror` for `TMDB`), which only gets fixes with an npm release; a registry provider gets them without one.

```ts
import { META, MOVIES, ProviderManager, ExtensionRegistry } from 'react-native-consumet';

const manager = new ProviderManager(ExtensionRegistry);

// AniList metadata with episodes from a registry anime provider
const anilist = new META.Anilist(await manager.getAnimeProvider('animepahe'));

// TMDB metadata with episodes from a registry movie provider, using your own TMDB API key
const TMDB_API_KEY = '<your TMDB API key>';
const tmdb = new META.TMDB(TMDB_API_KEY, await manager.getMovieProvider('netflixmirror'));

// MOVIES.MultiStream also calls TMDB: (ctx?, customBaseURL?, apiKey?), so the key is the third argument
const multistream = new MOVIES.MultiStream(manager.getProviderContext(), undefined, TMDB_API_KEY);
```

Get a TMDB API key at [themoviedb.org](https://www.themoviedb.org/settings/api) and pass it as the first argument. Without one (or with a blank one), `META.TMDB` uses a key shared by every app that passes none, which TMDB can rate-limit or revoke at any time, and logs a `console.warn` once. `MOVIES.MultiStream` takes the key as its third argument, as above. The older `new MOVIES.MultiStream(customBaseURL?)` still works, with the shared key. Don't pass the key second, as in `new MOVIES.MultiStream(undefined, key)` (a form that was briefly on `main`): the second argument is the base URL.

`META.Myanimelist` is deprecated: use `META.Anilist`, which has the same anime, gives the MAL id as `malId`, and keys episodes with stable `uniqueId`s. Myanimelist episodes have no `uniqueId`, and the class will be removed in a future major release.

## Errors

Meta providers throw `MetaError` (exported from the package) instead of plain errors.

| Field    | Meaning                                                                                                                             |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `source` | Where it failed: `'anilist'`, `'mal'`, `'tmdb'`, `'provider'` (the anime or movie provider you passed in), or `'github'` (the id list `Anilist.fetchRandomAnime` picks from) |
| `status` | The HTTP status, when there was one                                                                                                 |
| `cause`  | The original error                                                                                                                  |

AniList, TMDB and MAL requests time out after 15 s, and a 429 or 5xx answer is retried once before the error is thrown. `MetaError` extends `Error` and keeps the message, so existing `catch` blocks keep working. Check `status === 429` to tell a rate limit from an outage.

```ts
import { MetaError } from 'react-native-consumet';

try {
  await anilist.fetchAnimeInfo('21');
} catch (error) {
  if (error instanceof MetaError && error.status === 429) {
    // AniList rate limit: try again later
  }
}
```

### Provider errors

When the anime or movie provider fails, the `MetaError` (`source: 'provider'`) has a `ProviderError` as its `cause`. Its `kind` says what went wrong, so an app can word the error and offer the right fix:

| `kind`      | Meaning                                                                               |
| ----------- | ------------------------------------------------------------------------------------- |
| `network`   | The site couldn't be reached: offline, DNS, a timeout, or a gateway error (502, 504, 52x) |
| `blocked`   | The site refused the request: 401, 403, 429, 451, or Cloudflare's 503                 |
| `not-found` | The site has no such title, episode, chapter or server                                |
| `parse`     | The site answered, but not with what the provider expects (its page or API changed)    |

`ProviderError` also has `provider` (the provider's name), `status` (the HTTP status, when there was one) and `cause` (the original error). Providers loaded from the registry throw plain `Error`s with the same fields and `name: 'ProviderError'`, so test with `ProviderError.is(error)`, not `instanceof`. `ProviderError.from(error)` turns any error a provider or extractor throws (an axios error, a `MetaError`, a parser's `Error`) into one, reading its `kind` from the status or network error code.

```ts
import { MetaError, ProviderError } from 'react-native-consumet';

try {
  await anilist.fetchEpisodesListById('21');
} catch (error) {
  const failure = ProviderError.from(error instanceof MetaError ? error.cause : error);
  if (failure.kind === 'network') {
    // offline or the site is down: offer Retry
  }
}
```

## Common Methods

`isNSFW` - bool, `true` if the provider provides NSFW content.

`isWorking` - bool, `false` when the provider is marked as down.

`name` - string, the name of the current provider, example: `name: 'Anilist'`

`baseUrl`, `logo`, `classPath` - protected; read them through `provider.toString`.

## Meta Providers List

This list is in alphabetical order.

- [Anilist](../providers/meta/anilist.md) (`META.Anilist`)
- Myanimelist (`META.Myanimelist`), deprecated in favour of `META.Anilist`
- [TMDB](../providers/meta/tmdb.md) (`META.TMDB`)

See also [Migrating stored episode `uniqueId`s](../migrations/uniqueid.md) and [Migrating to the new TMDB info shape](../migrations/tmdb-info.md).

<p align="end">(<a href="../README.md">back to table of contents</a>)</p>
