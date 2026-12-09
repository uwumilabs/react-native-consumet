# ReAnime: how the site works and how to fix the provider

Notes for whoever fixes `create-reanime.ts` next. Last checked 2026-12-09.

**Status: parked.** Search, info and servers work; sources come back but don't play (see "Known
issue" below), so ReAnime is `isWorking: false`, still exported as `ANIME.ReAnime`, and listed in
`PARKED` in `test/unit/providers-working.test.ts`. To unpark it, serve the playlists from the
library: fetch the master and media playlists from enc-dec.app's `parse-flixcloud` (its README says
it "does not host/proxy": it returns decrypted text for the caller to serve), make `key.bin` and
other relative links absolute against FlixCloud's real playlist URL, and hand the player URLs it can
load: a small local HTTP server in the native module (Android and iOS), or `data:` URLs (Android's
ExoPlayer only; iOS's AVPlayer won't play HLS from them). Then set `isWorking: true`, drop it from
`PARKED`, and check playback with ffmpeg as below.

## The site

- **reanime.cz**, a SvelteKit app. `reanime.to` answers every path with a 301 to reanime.cz, so a
  dead base URL looks like a 301 page instead of JSON. robots.txt allows everything.
- Everything the provider needs is JSON from plain HTTP requests: no Cloudflare challenge, no
  WebView, no sign-in.
- The watch page's HTML says "No streaming servers available" even for an episode that plays. The
  browser fetches the servers after the page loads (`/api/flix`, below), so don't read servers from
  the HTML.

## What each function asks for

| Function | Request | Notes |
| --- | --- | --- |
| `search` | `GET /api/v1/search?q=<query>&limit=<n>&offset=<n>` | `results[]`: `anime_id`, `title.{english,romaji,native}`, `cover_image`, `format`, `status`, `subbed`, `dubbed`; `total` for paging |
| `fetchAnimeInfo` | `GET /api/v1/anime/<anime id>` | `episodes_total`, `anilist_id`, `mal_id`, `banner_image`, `studios[]` (`is_main`) |
| | `GET /api/v1/anime/<anime id>/episodes?page=<n>&limit=100` | `data[]`: `episode_number`, `title`, `description`, `thumbnail`, `aired`, `is_filler`, `subbed`, `dubbed`; `totalPages` |
| `fetchEpisodeServers` | `GET /api/flix/<anilist id>/<episode number>?mal=<mal id>` | `servers[]`: `serverName` (`HD-1`, `HD-2`), `dataLink` (`https://flixcloud.cc/e/<id>?v=N`), `dataType` (`sub`, `dub`). Sent with the watch page as `Referer` |
| `fetchEpisodeSources` | the picked server's `dataLink` | the `FlixCloud` extractor (`src/extractors/flixcloud.ts`), which decrypts through enc-dec.app |

- Episode ids are `<anime id>/<episode number>`. The flix API wants the AniList and MAL ids, so
  `fetchAnimeInfo` keeps them in a module-level cache for the servers call that follows. Without
  it, servers load `/api/v1/anime/<anime id>` first.
- **Dub:** the sub and dub servers share one `dataLink`. The site asks FlixCloud for the dub with
  `&a=1` on it, and so does the provider. Both give the same HLS master, which lists a Japanese
  (default) and an English audio rendition: a player shows the dub by picking the English track.
- **Streams:** FlixCloud's playlists on `fetch*.flixcloud.cc` are themselves encrypted (a base64
  blob that the player's WebAssembly `w_payload` decrypts), so players can't load them directly; the
  extractor returns enc-dec.app's `parse-flixcloud` URLs, which serve them decrypted. Segments
  (`lostdreamland.cc`, named `.png`/`.webp`, served as images) are AES-128 and need
  `Referer: https://flixcloud.cc/`; decrypted, they are plain MPEG-TS (`0x47`). Subtitles
  (`.ass`/`.srt` on lostdreamland.cc or fernbucket.cc: full, signs and songs, an AI "dubtitle")
  need the same `Referer` (404 without it).
- **Known issue (2026-12-09), video doesn't play:** the media playlists enc-dec.app serves keep
  `#EXT-X-KEY:METHOD=AES-128,URI="key.bin"` relative, so players resolve the key to
  `https://enc-dec.app/api/key.bin`, a 404, and can't decrypt. The real key is next to the real
  playlist (the `url=` parameter of the parse URL): `<that playlist's folder>/key.bin`, 16 bytes,
  with the `Referer`. Checked with ffmpeg: from a local copy of the master
  (`ffmpeg -protocol_whitelist file,http,https,tcp,tls,crypto -allowed_extensions ALL -extension_picky 0 -headers $'Referer: https://flixcloud.cc/\r\n' -i master.m3u8 -t 8 -f null -`)
  it fails on the key; a segment decrypted with `openssl enc -d -aes-128-cbc -K <key hex> -iv <IV>`
  is plain TS with AAC audio. ffmpeg also won't open the parse URL itself (no `.m3u8` extension),
  which players that are told it's HLS don't mind.

## When it breaks

1. **Domain:** `curl -sI https://reanime.cz/` (and the old `.to`). A `301` to a new host means the
   site moved: change `createCustomBaseUrl(...)` and `logo` in `create-reanime.ts`.
2. **API answers:** check each request in the table with curl, for example
   `curl -s 'https://reanime.cz/api/v1/search?q=frieren&limit=2&offset=0'` and
   `curl -s -H 'Referer: https://reanime.cz/watch/frieren-beyond-journey-s-end-yw2a3j?ep=1&lang=sub' 'https://reanime.cz/api/flix/154587/1?mal=52991'`.
   A renamed field usually shows up as an empty or zero value in the provider's output.
3. **The live suite:** `yarn build && LIVE_TESTS=1 npx jest test/anime/reanime.test.ts` (search,
   then info, servers and sources for Frieren, sub and dub). Run it once, not in a loop.
4. **The player:** run the FlixCloud extractor on a `dataLink` (as the live suite does). If it
   fails at enc-dec.app's token or stream step, the embed page or FlixCloud's scheme changed; the
   steps are in the comment at the top of `flixcloud.ts`.
5. **If the requests themselves changed**, capture what the watch page asks for in a real browser
   (next section) and match the provider to it.

## Capturing what the watch page requests

Use **LibreWolf** (`/Applications/LibreWolf.app`): it is set up to block ads, trackers and popups,
which keeps the capture to the site's own calls. Chrome works too but records ad traffic as well.
LibreWolf over WebDriver BiDi worked for the AniPm capture (2026-12-09), with two catches: in
puppeteer's BiDi mode `req.resourceType()` and `req.postData()` throw (filter by URL and content type
instead), and a script that crashes leaves its session open until LibreWolf restarts.

1. Install puppeteer-core somewhere outside the repo:
   `mkdir -p /tmp/rea && cd /tmp/rea && npm init -y && npm i puppeteer-core`.
2. Start the browser with remote debugging and a throwaway profile:
   - LibreWolf (Firefox-based; puppeteer talks WebDriver BiDi to it):
     `/Applications/LibreWolf.app/Contents/MacOS/librewolf --remote-debugging-port=9222 --profile /tmp/rea/profile https://reanime.cz/`,
     then connect with
     `puppeteer.connect({ browserWSEndpoint: 'ws://127.0.0.1:9222/session', protocol: 'webDriverBiDi' })`.
   - Chrome:
     `open -na "Google Chrome" --args --user-data-dir=/tmp/rea/profile --remote-debugging-port=9333 --no-first-run https://reanime.cz/`,
     then `puppeteer.connect({ browserURL: 'http://127.0.0.1:9333' })`.
3. Open a watch page and record every response, as in this script (`node capture.js <watch url>`):

   ```js
   const puppeteer = require('puppeteer-core');
   (async () => {
     const browser = await puppeteer.connect({ browserURL: 'http://127.0.0.1:9333', defaultViewport: null });
     const page = await browser.newPage();
     const log = [];
     page.on('response', async (res) => {
       // resourceType() throws over WebDriver BiDi (LibreWolf): filter by URL there instead.
       const type = (() => { try { return res.request().resourceType(); } catch { return 'unknown'; } })();
       if (['image', 'stylesheet', 'font', 'media'].includes(type)) return;
       const entry = { status: res.status(), type, url: res.url(), frame: res.request().frame()?.url() };
       if (/json|mpegurl/.test(res.headers()['content-type'] || '')) entry.body = (await res.text().catch(() => '')).slice(0, 4000);
       log.push(entry);
     });
     await page.goto(process.argv[2], { waitUntil: 'networkidle2' });
     await new Promise((r) => setTimeout(r, 10000));
     const iframes = await page.evaluate(() => [...document.querySelectorAll('iframe')].map((f) => f.src));
     require('fs').writeFileSync('capture.json', JSON.stringify({ iframes, log }, null, 2));
     await browser.disconnect();
   })();
   ```

4. In `capture.json`, look for the call whose answer lists the servers (in 2026-12-09:
   `/api/flix/...`), the player iframe's URL (`flixcloud.cc/e/...`, and what the dub page adds to
   it), and the player's own calls (`flixcloud.cc/api/m3u8/<token>`, then the `master.m3u8`). Capture
   the sub and the dub page (`&lang=dub`) and compare them.

**If a page needs an account:** make a throwaway one with a disposable inbox (for example mail.tm's
API) and a random username and password; never a personal address. The sign-up form (Sign In →
Create Account) asks for an email, a username and a password twice, and in 2026-12-09 it signed in
at once without an email code. Signing in turned out not to be needed for anything the provider
does. Keep the account in the throwaway profile and never commit its details.

## How the 2026-12-09 fix was worked out

1. `reanime.to` returned 301s: the site had moved to `reanime.cz`.
2. The `/api/v1` search, anime and episodes calls still answered on the new host. Only the
   episode count had moved, to `episodes_total`.
3. The old servers source, `episode_links` in `/api/v1/watch/<id>`, was gone (it returns
   `folder` and watch progress now), and the watch page's HTML showed no servers.
4. A browser capture (above, in Chrome, signed in with a throwaway account) showed the page asking
   `/api/flix/<anilist id>/<episode>?mal=<mal id>` for the servers, and `&a=1` on the dub iframe.
5. curl showed `/api/flix` answers without signing in, and the existing FlixCloud extractor played
   both servers, so the WebView fallbacks (watch API through the WebView, then the watch page's
   HTML) were removed.
