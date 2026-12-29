# CLAUDE.md

Notes for Claude Code sessions in this repo. [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/](docs/README.md)
describe the full workflow; this file holds the rules and the lessons that aren't written down
there.

Keep it current: when a session learns something that will matter again (a device or runtime
gotcha, a build or release step, a decision the user made), add it to the matching section without
being asked. Check it against the code first, keep it short, leave personal details out (the repo
is public), and say in the final message what was added.

## What this is

- `react-native-consumet`: anime, movie, manga and meta providers for React Native. Native helpers
  (hidden WebView requests, OkHttp/URLSession, a script deobfuscator) live in `android/` and `ios/`;
  their contract is `src/NativeConsumet.ts`, pinned by `test/unit/native-contract.test.ts`.
- Providers and extractors also ship as signed, versioned bundles in a registry
  (`src/extension-registry.json`, files under `registry/`), so a provider fix reaches apps without an
  npm release.
- `apps/` is the example app (workspace `react-native-consumet-example`). Its Anime, Movies and Manga
  tabs use the library source through Metro; the Registry tab loads registry bundles.
- uwumi (`../uwumi`) is the main consumer, but it is not a constraint: prefer one clean, consistent
  API, and record breaking changes in a `BREAKING CHANGE:` footer and
  [docs/migrations/README.md](docs/migrations/README.md).

## Commands

| Command | What it does |
| --- | --- |
| `yarn test` | Builds, then the offline unit tests (`test/unit/`, recorded fixtures) |
| `yarn test:live` | Also the live suites (`test/anime`, `test/manga`, ...), which hit real sites; in band, since jest workers crash serialising axios errors |
| `yarn typecheck` | `tsc` over the library and `apps/src` (ts-jest type-checks the tests as they run) |
| `yarn lint` | ESLint (it ignores `apps/`; lint those files with `npx eslint --no-ignore`) |
| `yarn build` | The registry bundles in `dist/bundles/` (not committed) |
| `yarn build:registry` | `yarn build`, then publish bumped registry versions and rewrite the local dist map (what the hook and release run) |
| `yarn registry:check` | Checks every registry entry against its build and published file |
| `yarn example gen:local-dist` | Regenerates `apps/src/registry/local-dist-map.ts` |
| `cd apps && yarn android --no-packager --active-arch-only` | Builds and starts the example app (Metro already running: `yarn example start`) |

Node 24 (`.nvmrc`): the registry scripts `require` the library's import-free modules (registry
schema, signature format) straight from their `.ts` sources, which Node 20 can't, so nothing is built
or installed before signing.

## Commits

- Messages must pass `commitlint.config.js`: `type(scope): subject`, lower-case scope and subject, a
  subject of at least 10 characters with no trailing period, body lines of at most 100 characters,
  types feat, fix, docs, style, refactor, test, chore, perf, ci. Check a message with
  `npx --no-install commitlint < msgfile`.
- Never add attribution: no `Co-Authored-By`, no "Generated with ...", no mention of Claude.
- A breaking change to public behaviour (ids, return shapes, signatures) gets a `BREAKING CHANGE:`
  footer; release-it then bumps the major version.
- The pre-commit hook runs lint-staged, `yarn typecheck` and `scripts/stage-registry.js`, which runs
  `yarn build:registry` on the staged files and stages new registry/ files, the registry and the
  local dist map. It does not run the tests:
  run `yarn test` first.
- Commit only when asked. Pushing, tagging and releasing are the user's.

## Registry bundles

- `registry/` is committed and generated; `dist/` is built, not committed. Never edit files under
  `registry/` by hand: their bytes are hashed (the folder is in `.prettierignore` for that reason).
- If a change alters a registry bundle, bump that entry's `version` in `src/extension-registry.json`
  before committing, or the hook stops. To find the changed entries, run `yarn build` and compare the
  sha256 of each entry's `distFile` with its `sha256`. The three NetMirror entries share one bundle,
  so they move together.
- Then `yarn build:registry` (or the hook) publishes `registry/<extensions|extractors>/<key>/<version>.js`
  and rewrites `apps/src/registry/local-dist-map.ts`; commit both. A version published only in your
  working tree (never committed) can be deleted and published again.
- The registry's `repo` header lists its signing keys, written by `prepare-registry` from `src/registry-signing-keys.json` (`--check` reports drift), so apps that add it as a repository pin them (`parseRepository`). Don't edit `repo.publicKeys` by hand.
- `react-native-consumet/core` (`src/core.ts`) must stay free of provider and extractor code (`test/unit/core-entry.test.ts` checks): the library's defaults (bundled extractors, `META`'s AniKoto, MangaDex and NetflixMirror) are added by the root entry and `src/providers/meta/index.ts`, and `jest.setup.js` adds the extractors for tests. A new export shared by both entries goes in `core.ts`.
- Publishing a new extension version sets its `lastUpdated` (the "updated <date>" apps show), so
  don't edit it by hand.
- Run `npx lint-staged` before building and bumping, because lint-staged rewrites staged sources.
- Removing a provider removes its entry from `src/extension-registry.json` but keeps its files under
  `registry/`, which supported release tags still load. `yarn registry:prune` deletes them once no
  supported release references them.
- After a registry change, `yarn registry:check` reports the signature as stale until the Sign
  registry workflow re-signs on `main`. That is expected.
- A manager runs a bundle once per sha256: entries that share one (the NetMirror catalogs) share its
  top-level state, and `invalidate` on one forgets them all.
- A bundle's `src/models` imports resolve to the app's installed library at runtime, which may be
  older than the bundle. So bundled code uses nothing from `src/models` at runtime that a supported
  older library lacks (a new class, function or enum member): types are fine, and new runtime
  helpers go in `src/providers/common/`, which is inlined (hence `providerError`, a tagged plain
  `Error`, not `new ProviderError`).

## Why it works in jest but not on the device

- **Hermes has no block scoping in runtime-compiled code.** Registry bundles run through
  `new Function` on Hermes, where `let`/`const` act like `var`. `scripts/hermes-safe-dist.js`
  compiles block scoping out of every bundle, and a test asserts none declares `let`/`const`. Stay
  away from syntax older Hermes builds may lack (`??=`, `String.prototype.matchAll`, lookbehind).
- **React Native's cookie jar.** RN's XHR defaults to `withCredentials: true`; on Android OkHttp then
  replaces any `Cookie` header the code sets with the native jar's cookies. A provider that manages
  its own cookies sends `withCredentials: false`.
- **WebView requests and Cloudflare.**
  - `makeGetRequestWithWebView` and `makePostRequestWithWebView` wait past a Cloudflare challenge:
    they poll the page until it is no longer "Just a moment...", within 30 s. They read a JSON or
    `text/plain` document as soon as it loads, any other page 1.5 s later.
  - Don't pass a `User-Agent` to them unless a site needs one. Cloudflare fails a challenge whose
    user agent claims another browser than the engine's client hints, and the `cf_clearance` cookie
    only holds for the user agent that earned it.
  - Known gap: on the iOS simulator, Cloudflare's Turnstile stalls in the hidden WKWebView (WebKit
    blocks its Private Access Token request). Not yet tried on a real iPhone.
- **HLS sources.** Run ffprobe on them: some sites list qualities whose master playlist has no video
  stream, which ExoPlayer rejects as a malformed manifest.
- **Segments disguised as images.** Some servers put a small PNG in front of each MPEG-TS segment
  and serve it as `image/png` from an image CDN (MegaPlay's `?s=tcdn` server, on tiktokcdn).
  ffprobe then sees one `png` video stream and no audio, and ExoPlayer's TS sniffing fails because
  the packets don't line up from the start. Check the first bytes of a segment (`curl -r 0-15`;
  plain TS starts with `0x47`) and prefer servers that serve plain TS. StreamHG (hanerix.com,
  multimoviesshg) does the same, so GdMirror and Cineverse skip it.
- **Playlists and segments with odd names.** Some CDNs serve the HLS master as `.txt` and fMP4
  segments as `.woff`/`.woff2` (Cineverse's VidShared). Players take the type from `isM3U8`;
  ffmpeg needs `-f hls -allowed_extensions ALL -extension_picky 0` to open them.
- **Stream URLs tied to the network.** EarnVids' URLs carry the requester's `asn=`, and some CDNs
  rotate domains within the hour: extract on the device that plays, and never cache stream URLs.
- **Audio in separate renditions.** When a master lists the audio as `#EXT-X-MEDIA:TYPE=AUDIO` with
  a `URI`, its variant playlists are video only. Don't return them as quality sources (apps pick the
  highest quality and play it silent); return the master, as the MegaPlay extractor does. A
  player's `audioTracks: []` on load is the sign.
- **No sound on the emulator** can simply be media volume 0: check `STREAM_MUSIC` in
  `adb shell dumpsys audio` before blaming the stream.
- **File hosts wrap files in HTML.** FastDL's `dl.php?link=<url>` is a "Download Now" page, not the
  file. Return the file URL, and check that a direct source is media (`curl -r 0-15`, or ffprobe)
  rather than HTML.
- **Cloudflare blocks by client, not only by challenge.** settlar.io (AniPm's player) answers Node,
  curl, and ffmpeg sending the library's desktop-Chrome `USER_AGENT` with a 403 "you have been
  blocked" page, but lets the app's OkHttp and ffmpeg's own User-Agent through. A 403 in jest or
  curl isn't proof the device fails: try it in the app's runtime (`debugger-evaluate`), and leave
  `USER_AGENT` out of the player headers for such hosts.
- **Emulator screenshots can show playing video as black.** An AniPm stream on
  `c2.goldfish.h264.decoder` stayed black in `screencap` and argent screenshots while
  `dumpsys media.metrics` counted frames decoded at playback speed and `dumpsys audio` showed the
  app's AudioTrack `started` (2026-12-09). Check those before blaming the stream for a black frame.

## Testing on devices

- **Argent does all device work, unasked:** running, driving, checking and profiling the example
  app on the emulator and the simulator. Before the first argent step of a kind in a session, load
  its skill yourself:

  | Task | Skill |
  |---|---|
  | Start, reload or debug the app; Metro; JS logs, evaluate JS, component tree, network | `argent-metro-debugger` |
  | Boot or connect an emulator, simulator or device; SDK/AVD trouble | `argent-targets` |
  | Tap, type, screenshot; check a change on screen; screenshot diff; screen video; permissions | `argent-ui-testing` |
  | Record a replayable flow or e2e test | `argent-create-e2e` |
  | Perf: re-renders, JS CPU, native CPU, hangs, memory, launch time | `argent-profiler` |
  | Design variants for the user to pick | `argent-lens` |

  - When the `mcp__argent__*` tools aren't loaded, call the same tools through the CLI:
    `argent run <tool> --udid <id> --x 0.5 --y 0.5` or `--args '<json>'`.
    `argent tools describe <tool>` lists a tool's flags. The skills' steps apply unchanged.
  - Use argent rather than raw `adb input`, `simctl` or osascript for taps and gestures. adb stays
    for what argent has no tool for: logcat, `reverse`, `forward`, installs.
- **Android (emulator):**
  - A hung quickboot snapshot leaves the emulator `offline` in `adb devices` while its process
    runs. Stop it with `adb -s emulator-5554 emu kill` (not `kill -9`) and boot without the
    snapshot: argent's `boot-device` (it passes `-no-snapshot-load`; add `--sound true` for audio)
    or `emulator -avd Pixel_10 -no-snapshot-load`. Never wipe its data to fix a boot.
  - The example app (`consumet.example`) loads its JS from Metro. If the emulator can't reach
    `10.0.2.2:8081`, run `adb reverse tcp:8081 tcp:8081` and set the app's debug host to
    `localhost:8081` (dev menu, or `debug_http_host` in its shared preferences).
  - Drive it with argent (`describe`, `gesture-tap`). With 3-button navigation the system bar
    covers the bottom 126 px, so taps there hit Home. Check you are still in the app with
    `adb shell dumpsys activity activities | grep topResumedActivity`.
  - Inspect a hidden WebView over DevTools:
    `adb forward tcp:9222 localabstract:webview_devtools_remote_<pid>`, then `http://localhost:9222/json`.
- **The app's JS runtime:** use `argent-metro-debugger` (`debugger-evaluate`). Without argent,
  reach it through Metro's inspector (`http://localhost:8081/json/list`), which rejects WebSocket
  clients that don't send `Origin: http://localhost:8081`. Native modules are at
  `globalThis.nativeModuleProxy.Consumet`.
  - To run the library on the device without the UI (WebView providers such as AnimePahe only
    work there), find its module in a dev bundle: the entry of `__r.getModules()` whose
    `verboseName` is `../src/index.tsx`, then `__r(id).META`, `.ANIME`. Start long calls in the
    background, store the result on `globalThis`, and poll it.
  - Code given to `debugger-evaluate` is compiled at runtime: write it with plain `function`s and
    `.then`. An `async` arrow with rest parameters there returned `undefined`.
  - To play a stream in the app's player without the UI: walk the fiber roots of
    `__REACT_DEVTOOLS_GLOBAL_HOOK__` for a `PlayerModal`'s `player` prop and call
    `player.show({ url, headers, isM3U8 })` (then `player.close()`). The log shows
    `[<tab>] video loaded` or `video error`; confirm frames with `dumpsys media.metrics`
    (`latency.n`, width) and the app's AudioTrack `started` in `dumpsys audio`.
  - AniList allows 30 requests a minute at present: don't run node live tests and device checks
    against it at the same time.
- **Debugging a registry bundle on the device:** put an instrumented copy into
  `apps/src/registry/local-dist-map.ts`, load it in the Registry tab with Local dist and Run
  unverified, read `adb logcat ReactNativeJS`, then regenerate the map.
- **iOS:**
  - Xcode 27 replaced Simulator.app with DeviceHub. Open DeviceHub before `yarn ios`, or the CLI
    fails at `open devices://...`.
  - After an Xcode update, the first build can fail on a stale module cache in DerivedData.
- **Sharing devices:** one session drives the emulator at a time. If the user is using it, or the Mac
  (iOS taps are global mouse events), stop driving it.

## Providers

- **Supported versions:** only the two newest major versions (4.x and 5.x now), every release of
  each, the user's standing rule. They are what `yarn registry:prune` keeps registry files for
  (`SUPPORTED_MAJORS` in `scripts/registry-retention.js`), so after a major release, pruning drops
  the files only older majors load, without asking. Note it in docs/migrations/README.md.
- **Parked providers:** the user chose to keep ReAnime exported with `isWorking: false` (its streams
  don't play: see `src/providers/anime/reanime/reanime.md`). The PROV-3 test lists parked
  providers in `PARKED` with the reason; any other exported provider must be working.
- **Shape:** every anime and movie provider is a factory `createX(ctx, customBaseURL?)`; bundled
  classes are generated from it with `providerClass(Base, createX)` (`src/providers/provider-class.ts`),
  so a new method needs no wrapper change. Every extractor is a function `X(ctx)` returning `{ extract }`,
  listed once in `src/extractors/index.ts` (which types `ctx.extractors`). Helpers several providers
  share live in `src/providers/common/` (`emptySearch`, `toMediaStatus`, `serverName`, `pickServer`,
  `ENC_DEC_API`); server names are `<extractor>-<label>`, built with `serverName`.

- **Manga:** every provider returns one shape (see "What every manga provider returns" in
  [docs/guides/manga.md](docs/guides/manga.md)).
  - The checks are plain functions in `test/contracts/manga.ts` (no jest, so Metro bundles it):
    `test/unit/helpers/manga-contract.ts` wraps them for unit tests (recorded responses from
    `test/unit/fixtures/manga/<provider>/`) and live suites (`test/manga/`), and the example app's
    Manga tab runs them on the device.
- **Anime and movie live suites** check results with `test/unit/helpers/media-contract.ts` (search
  page, info with episodes, servers, sources).
- **Fixtures:** trimmed real responses, each noting the request URL and when it was recorded.
- **Flow tests** (`test/unit/flows-<provider>.test.ts`) run a registry provider on a scripted site
  (`test/unit/helpers/fake-site.ts`) and compare its output, requests and errors with golden files
  recorded from the *published* bundle (`yarn build && RECORD_FLOWS=1 npx jest test/unit/flows-<provider>`),
  and pin its round trips. Record them before changing a provider, never after. When a change adds
  output on purpose (new fields), update only the value goldens (`<flow>.json`,
  `<flow>.failures.json`) to the build's output, and check their diff adds nothing else.
- **A site's domain moves** (VegaMovies, MultiMovies and the NetMirror trio on 2026-12-29): the factory's default, the registry entry's `baseUrl` and `logo`, then the domain everywhere in `test/unit`, including the flow tests' route regexes, which escape the dot (`net90\.cc`) so a plain find and replace misses them. Flow tests run `dist/bundles`, so `yarn build` before `jest`. Check where the old domain's 301 chain ends (`curl -I`), and what host the new pages link to (VegaMovies' download pages moved from `nexdrive.fit` to `nexdrive.beer` with it).
- **Tests:** `test/` is outside ESLint (it reads `.prettierignore`); rules about the source, such as
  providers importing axios only for types, are ESLint rules, not tests. TypeScript 6 adds no
  `@types` globals, so helpers outside `*.test.ts` (checked by `yarn typecheck`) import `jest` and
  `expect` from `@jest/globals`. Shared helpers: `test/unit/helpers/` (registry entries and a
  `fetch` that serves them, fake providers for the meta tests, `rejectionOf`). A loaded provider
  prefetches its registry extractors with `fetch`, so a unit test that loads an entry listing
  `extractors` stubs `fetch` (`serveFiles`), or it reaches the network.
  Provider files keep page caches at module level (they outlive an instance, as apps need), so
  unit tests whose cases reuse a URL load the module fresh per case (`jest.isolateModules`).
- **Site etiquette:**
  - Fetch only the pages a fix and its tests need. Don't bulk-download a site to study it.
  - If a site's robots.txt blocks AI agents, don't disguise the requests: report it to the user.
  - The user has decided to keep FlameScans and MangaKakalot's search-box endpoint despite their
    robots.txt, so don't raise those again.
- **Seeing what a site's page requests** (when its API or player changed): drive a real browser with
  puppeteer-core, installed outside the repo, and record the page's responses. Use LibreWolf
  (`/Applications/LibreWolf.app`), which the user has set up to block ads and trackers; Chrome works
  too. Steps and a capture script: `src/providers/anime/reanime/reanime.md`. Use a throwaway
  profile, and for a page that needs an account a throwaway one (disposable inbox, random
  username), never personal details; commit none of it.
- **Live tests** hit real sites: run them once, not in loops. Cloudflare escalates after repeated
  challenges from one IP.

## Writing fast providers

Scrapers spend their time waiting on the network, so new provider and extractor code is written to
wait for as few round trips as possible, with the output a one-at-a-time version would give.

- **Requests that don't depend on each other go out together**, with `mapLimit(items, limit, fn)`
  (`src/providers/common/concurrency.ts`, limit 3 or 4): results come back in input order, and a
  failure rejects with the lowest failing index, the error a sequential loop would throw. Collect
  results, then add them in the original order, so dedupe winners, sort input and the last value
  written (headers) don't change. Start independent steps at once (`Promise.allSettled`) and assemble
  them in the order the code always used.
- **Pages a later call reads again are cached** with `ttlCache` (`src/providers/common/ttl-cache.ts`,
  `PAGE_TTL_MS`, 5 minutes), created at the **module top level**: apps build a provider instance per
  query, so a cache in the factory closure is never reused. Key by the full URL plus anything else
  that changes the answer (catalog, sub/dub); store plain HTML or URLs and parse per call; cap entries
  (8–32); use `keep` so error pages and empty answers aren't kept. Never cache stream or file URLs (they
  expire and are IP-bound) or links apps retry to get a fresh one (HubCloud's `token=` URL).
- **Shared tokens and scripts** (Gofile's account token and `generateWT`) share one in-flight load,
  forgotten when it fails, and an auth error drops the token only if it is the one that request used.
  Before reading several pages in parallel with a kept token, read one alone until the token is known
  to work (VegaMovies' `resolveGofiles`), or an expired token fails all of them.
- **WebView sites behind Cloudflare** (AnimePahe): one load to an origin goes alone until a load from
  it has come back, then loads go in parallel (`mapCleared`), and the cleared state expires
  (`CLEARANCE_MS`), so Cloudflare never gets several challenges at once.
- **Timing on the WebView:** it reads JSON and `text/plain` pages at once and HTML pages 1.5 s after
  they load, so an HTML page in the critical path costs more than several JSON ones.
- **Prove it with flow tests** (see Providers): record goldens from the published bundle *before*
  the change, write each flow with `describeFlows` and `pinned([published, build])` round and request
  counts (`test/unit/helpers/flow-cases.ts`), and keep output, error messages and request headers
  identical. A request that ran alone and now shares a load fails with the others on a transient
  error; say so when that matters. Flows whose URLs carry the time or `Math.random` fix both
  (`jest.setSystemTime`, a `Math.random` spy), as `flows-netflixmirror.test.ts` does.
- **Measure on the device** with the published bundle and the new build in alternating order: the
  WebView and OkHttp caches make whichever runs second look faster.

## Larger changes in parallel

The user may ask for several agents at once. Give each lane a git worktree under
`.claude/worktrees/<lane>`, created from local HEAD (main is often ahead of origin), with
`node_modules` and `apps/node_modules` symlinked from the main checkout. Each lane owns its files and
commits with `--no-verify`. Merge each lane with `git cherry-pick -n`, apply the registry steps above,
and commit through the hook. Git ignores `.claude/worktrees/`, and jest, tsc and ESLint skip
`.claude/`.
