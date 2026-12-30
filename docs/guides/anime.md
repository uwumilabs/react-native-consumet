<h1 align="center">react-native-consumet</h1>

<h2>ANIME</h2>

Anime providers let you search for anime, get the anime information, and get the anime episodes with streaming links. Load them from the extension registry (recommended, see [Extension Integration](../extension-integration.md)), or construct a bundled class from the `ANIME` namespace.

```ts
import { ANIME, ProviderManager, ExtensionRegistry } from 'react-native-consumet';

// From the registry, by registry id
const manager = new ProviderManager(ExtensionRegistry);
const animepahe = await manager.getAnimeProvider('animepahe');

// Or a bundled class from the list below. Without a context it uses createProviderContext()
const reanime = new ANIME.ReAnime();

// With a context, its requests and extractors use that context's axios, proxy and user agent
const anikoto = new ANIME.AniKoto(manager.getProviderContext());
```

Bundled classes take an optional provider context and base URL, `new ANIME.AniKoto(ctx?, customBaseURL?)`, in the order of the factories they are built from. The older `new ANIME.AniKoto(customBaseURL?)` still works.

## Common Methods

`languages` - string, the language of the current provider, return language code, example: `languages: 'en'`

`isNSFW` - bool, `true` if the provider provides NSFW content.

`isWorking` - bool, `false` when the provider is marked as down. Most providers leave it `true`; the registry `status` is a better signal.

`isDubAvailableSeparately` - bool, `true` if `fetchEpisodeServers` and `fetchEpisodeSources` take a `SubOrDub` argument that picks the audio (sub by default), so an app can offer a sub/dub toggle. Sub and dub share the same episode ids.

`name` - string, the name of the current provider, example: `name: 'AnimePahe'`

`baseUrl` - string, url to the base URL of the current provider

`logo` - string, url to the logo image of the current provider

`classPath` - string, the provider's place in the library, example: `classPath: 'ANIME.AnimePahe'`

`capabilities` - object (optional), what `META.Anilist` may assume about the provider's episodes (`aniZipEpisodes`)

On bundled classes, `languages`, `baseUrl`, `logo` and `classPath` are protected; read them through `provider.toString`.

## Servers

`fetchEpisodeServers` returns `IEpisodeServer`s, the same for anime and movie providers:

- `name`: `<extractor>-<label>` (`megaplay-hd-1`, `kwik-subsplease-1080`). Pass it, or its start, to `fetchEpisodeSources` to pick the server.
- `url`: the server's embed or file URL.
- `label` (optional): the site's own name for the server, as it shows it (`HD-1`, `SubsPlease · 1080p`). AnimePahe, AniKoto, ReAnime, VegaMovies (HubCloud's hosts), the NetMirror catalogs and MultiMovies set it.
- `isDub` (optional): whether the server plays the dub. AnimePahe, AniKoto and ReAnime set it.

To show a server in a list, use `serverDisplayName(name, label?)`: the extractor or host with the label, or the rest of the name made readable when there is no label.

```ts
import { serverDisplayName } from 'react-native-consumet';

const servers = await anikoto.fetchEpisodeServers(episodeId);
servers.map((server) => serverDisplayName(server.name, server.label)); // ['MegaPlay · HD-1', 'MegaPlay · HD-2', ...]
serverDisplayName('hubcloud-cf-storage'); // 'HubCloud · CF Storage'
```

## Anime Providers List

| Provider  | Bundled class     | Registry id (status)    | Docs                                         |
| --------- | ----------------- | ----------------------- | -------------------------------------------- |
| AniKoto   | `ANIME.AniKoto`   | `anikoto` (stable)      |                                              |
| AnimePahe | `ANIME.AnimePahe` | `animepahe` (stable)    | [AnimePahe](../providers/anime/animepahe.md) |
| AniPm     | `ANIME.AniPm`     | `anipm` (beta)          |                                              |
| AniSuge   | `ANIME.AniSuge`   | `anisuge` (beta)        | [AniSuge](../providers/anime/anisuge.md)     |
| Kaa       | `ANIME.Kaa`       | `kaa` (beta)            | [Kaa](../providers/anime/kaa.md)             |
| ReAnime   | `ANIME.ReAnime`   | not in the registry     | parked: its streams don't play yet ([notes](../../src/providers/anime/reanime/reanime.md)) |

AnimeKai, AnimeUnity, Anify, AnimeDrive, Marin and KickAssAnime were removed: their sites or APIs are gone. Zoro and AniNeko were removed after 4.0.0 (see [Migrations](../migrations/README.md)).

<p align="end">(<a href="../README.md">back to table of contents</a>)</p>
