import { afterEach, expect, jest } from '@jest/globals';
import type { createAnimePahe as CreateAnimePahe } from '../../src/providers/anime/animepahe/create-animepahe';
import { createProviderContext } from '../../src/utils/create-provider-context';
import { fakeSite, type FakeReply, type Route } from './helpers/fake-site';
import { describeFlows, pinned, type FlowCase } from './helpers/flow-cases';

// AnimePahe's flows on a scripted site. Every request goes through the hidden WebView, so rounds
// are what the flows wait for (about 2 s each on a device). The site isn't reachable from where
// these were written, so every page here is synthetic: it mirrors the selectors and JSON fields
// that src/providers/anime/animepahe/create-animepahe.ts and src/extractors/kwik.ts read.
// Goldens: RECORD_FLOWS=1 npx jest test/unit/flows-animepahe (from the published bundle).

const BASE = 'https://animepahe.pw';
const ANIME = '6a3f1c2e';
const EPISODE = `${ANIME}/e01f2a3b`;
const PAGES = 5;
const episodePage = (page: number) => `${BASE}/api?m=release&id=${ANIME}&sort=episode_asc&page=${page}`;

/** A WebView capture of a JSON answer: the browser shows it in a <pre>. */
const json = (value: unknown) => `<html><head></head><body><pre>${JSON.stringify(value)}</pre></body></html>`;
const CHALLENGE = '<html><head><title>Just a moment...</title></head><body>Checking your browser</body></html>';

const SEARCH = {
  total: 2,
  data: [
    {
      id: 5205,
      title: 'Sousou no Frieren',
      type: 'TV',
      episodes: 28,
      status: 'Finished Airing',
      season: 'Fall',
      year: 2023,
      score: 9.3,
      poster: 'https://i.animepahe.test/posters/frieren.jpg',
      session: ANIME,
    },
    {
      id: 6120,
      title: 'Sousou no Frieren 2nd Season',
      type: 'TV',
      episodes: 4,
      status: 'Currently Airing',
      season: 'Winter',
      year: 2026,
      score: null,
      poster: 'https://i.animepahe.test/posters/frieren-2.jpg',
      session: '0b1c2d3e',
    },
  ],
};

const ANIME_PAGE = `<html><head><title>Sousou no Frieren :: animepahe</title></head><body>
  <div class="anime-cover" data-src="//i.animepahe.test/covers/frieren.jpg"></div>
  <div class="anime-poster"><a href="https://i.animepahe.test/posters/frieren.jpg"><img src="https://i.animepahe.test/posters/frieren.th.jpg"></a></div>
  <div class="title-wrapper"><h1><span>Sousou no Frieren</span> <span class="japanese">葬送のフリーレン</span></h1></div>
  <div class="anime-summary">
    The adventure is over but life goes on for an elf mage just beginning to learn what living is all about.
  </div>
  <div class="anime-info">
    <p><strong>Type:</strong> <a href="/anime/type/tv" title="TV">TV</a></p>
    <p><strong>Episodes:</strong> 10</p>
    <p><strong>Status:</strong> <a href="/anime/finished" title="Finished Airing">Finished Airing</a></p>
    <p><strong>Aired:</strong> Sep 29, 2023 to Mar 22, 2024</p>
    <p><strong>Season:</strong> <a href="/anime/season/fall-2023">Fall 2023</a></p>
    <p><strong>Studio:</strong> Madhouse</p>
  </div>
  <div class="anime-genre"><ul>
    <li><a href="/anime/genre/adventure" title="Adventure">Adventure</a></li>
    <li><a href="/anime/genre/drama" title="Drama">Drama</a></li>
    <li><a href="/anime/genre/fantasy" title="Fantasy">Fantasy</a></li>
  </ul></div>
  <div class="anime-relation"><div class="row">
    <div class="col-sm-6"><h4><span>Sequel</span></h4><div class="row">
      <div class="col-2"><a href="/anime/0b1c2d3e" title="Sousou no Frieren 2nd Season"><img src="https://i.animepahe.test/posters/frieren-2.th.jpg"></a></div>
      <div class="col-9"><a href="/anime/0b1c2d3e">TV - 4 Episodes (Winter 2026)</a><strong>Currently Airing</strong></div>
    </div></div>
  </div></div>
  <div class="anime-recommendation"><div class="row">
    <div class="col-sm-6"><div class="row">
      <div class="col-2"><a href="/anime/7d8e9f0a" title="Mushoku Tensei"><img data-src="https://i.animepahe.test/posters/mushoku.th.jpg"></a></div>
      <div class="col-9"><a href="/anime/7d8e9f0a">TV - 11 Episodes (Winter 2021)</a><strong>Finished Airing</strong></div>
    </div></div>
    <div class="col-sm-6"><div class="row">
      <div class="col-2"><a href="/anime/8e9f0a1b" title="Made in Abyss"><img src="https://i.animepahe.test/posters/abyss.th.jpg"></a></div>
      <div class="col-9"><a href="/anime/8e9f0a1b">TV - 13 Episodes (Summer 2017)</a><strong>Finished Airing</strong></div>
    </div></div>
  </div></div>
</body></html>`;

/** Page `page` of the episode list: two episodes a page; the last episodes have a dub. */
const EPISODE_PAGE = (page: number) => ({
  total: PAGES * 2,
  per_page: 2,
  current_page: page,
  last_page: PAGES,
  data: [page * 2 - 1, page * 2].map((n) => ({
    id: 70000 + n,
    anime_id: 5205,
    episode: n,
    title: n === 1 ? "The Journey's End" : '',
    snapshot: `https://i.animepahe.test/snapshots/${n}.jpg`,
    disc: '',
    audio: n > 8 ? 'eng' : 'jpn',
    duration: '00:24:10',
    session: `e${String(n).padStart(2, '0')}f2a3b`,
    filler: 0,
    created_at: `2023-10-${String(n).padStart(2, '0')} 16:47:31`,
  })),
});

// Four sub players (two fansubs) and two dub players, on Kwik: one of them on its other host, so
// the headers are the last player's.
const PLAYERS = [
  ['SubsPlease', '360', 'jpn', 'k360sp'],
  ['SubsPlease', '720', 'jpn', 'k720sp'],
  ['SubsPlease', '1080', 'jpn', 'k1080sp'],
  ['Erai-raws', '1080', 'jpn', 'k1080er'],
  ['Yameii', '720', 'eng', 'k720ym'],
  ['Yameii', '1080', 'eng', 'k1080ym'],
] as const;
const kwik = (id: string) => (id === 'k1080er' ? `https://kwik.cx/e/${id}` : `https://kwik.si/e/${id}`);
const PLAY_PAGE = `<html><head><title>Sousou no Frieren Ep. 1 :: animepahe</title></head><body>
  <div id="resolutionMenu">
    ${PLAYERS.map(
      ([fansub, resolution, audio, id]) =>
        `<button data-src="${kwik(id)}" data-fansub="${fansub}" data-resolution="${resolution}" data-audio="${audio}" class="dropdown-item">${fansub} · ${resolution}p${audio === 'eng' ? ' <span class="badge">eng</span>' : ''}</button>`
    ).join('\n    ')}
  </div>
  <div id="pickDownload">
    ${PLAYERS.map(
      ([fansub, resolution, audio, id]) =>
        `<a href="https://pahe.win/${id}" class="dropdown-item">${fansub} · ${resolution}p (${audio})</a>`
    ).join('\n    ')}
  </div>
</body></html>`;

/** A Kwik embed whose packed player script sets the stream URL. */
const KWIK_PAGE = (id: string) =>
  `<html><head><title>AnimePahe_Sousou_no_Frieren_-_01_${id}.mp4</title></head><body><script>` +
  `eval(function(p,a,c,k,e,d){return p}('const source=\\'https://vault-01.uwucdn.test/stream/01/${id}/uwu.m3u8\\';',62,0,''.split('|')))` +
  `</script></body></html>`;

/** Answers `reply` from the second request to a URL on; the first fails with `first`. */
const failingOnce = (first: () => FakeReply, reply: FakeReply) => {
  let calls = 0;
  return () => (calls++ ? reply : first());
};

const baseRoutes = (overrides: Route[] = []): Route[] => [
  ...overrides,
  { url: BASE, reply: { data: '<html><head><title>animepahe :: okay-ish anime website</title></head></html>' } },
  { url: `${BASE}/api?m=search&q=frieren`, reply: { data: json(SEARCH) } },
  { url: `${BASE}/anime/${ANIME}`, reply: { data: ANIME_PAGE } },
  ...Array.from({ length: PAGES }, (_, i) => ({ url: episodePage(i + 1), reply: { data: json(EPISODE_PAGE(i + 1)) } })),
  { url: `${BASE}/play/${EPISODE}`, reply: { data: PLAY_PAGE } },
  { url: /^https:\/\/kwik\.(si|cx)\/e\/\w+$/, reply: (request) => ({ data: KWIK_PAGE(request.url.split('/e/')[1]!) }) },
];

const ROUTES = () => baseRoutes();
// Episode page 2 answers the challenge page once (asked again after 800 ms), page 4 a QUIC error once.
const RETRY_ROUTES = () =>
  baseRoutes([
    { url: episodePage(2), reply: failingOnce(() => ({ data: CHALLENGE }), { data: json(EPISODE_PAGE(2)) }) },
    {
      url: episodePage(4),
      reply: failingOnce(
        () => {
          throw new Error('net::ERR_QUIC_PROTOCOL_ERROR');
        },
        { data: json(EPISODE_PAGE(4)) }
      ),
    },
  ]);
// The site's challenge load fails once; the next search loads it again.
const CHALLENGE_ONCE_ROUTES = () =>
  baseRoutes([
    {
      url: BASE,
      reply: failingOnce(
        () => {
          throw new Error('WebView request timed out');
        },
        { data: '<html><head><title>animepahe</title></head></html>' }
      ),
    },
  ]);

const count = (requests: string[], line: string) => requests.filter((r) => r === line).length;
const PLAY = `WEBVIEW_GET ${BASE}/play/${EPISODE}`;
const settled = (promise: Promise<unknown>) => promise.catch((error: Error) => ({ error: error.message }));

// Rounds (one per step) and requests of each flow: [published 1.3.1, this build].
const FLOWS: Record<string, FlowCase> = {
  'search': { steps: [(p) => p.search('frieren')], rounds: [[2], [2]], requests: [2, 2] },
  // Cold: the anime page first, alone (nothing else clears the challenge), then the episode pages.
  'info': { steps: [(p) => p.fetchAnimeInfo(ANIME)], rounds: [[6], [4]], requests: [6, 6] },
  // After a search, the site is cleared: the anime page and episode page 1 load at once.
  'search-then-info': {
    steps: [(p) => p.search('frieren'), (p) => p.fetchAnimeInfo(ANIME)],
    rounds: [
      [2, 6],
      [2, 3],
    ],
    requests: [8, 8],
  },
  'search-then-info-page': {
    steps: [(p) => p.search('frieren'), (p) => p.fetchAnimeInfo(ANIME, 3)],
    rounds: [
      [2, 2],
      [2, 1],
    ],
    requests: [4, 4],
  },
  // The challenge load is the search's own: an info before it doesn't make it unneeded.
  'info-then-search': {
    steps: [(p) => p.fetchAnimeInfo(ANIME), (p) => p.search('frieren')],
    rounds: [
      [6, 2],
      [4, 2],
    ],
    requests: [8, 8],
  },
  // Page 2's retry waits 800 ms, page 4's none; the other pages load meanwhile.
  'info-retries': {
    steps: [(p) => p.search('frieren'), (p) => p.fetchAnimeInfo(ANIME)],
    rounds: [
      [2, 8],
      [2, 4],
    ],
    requests: [10, 10],
  },
  'challenge-retried': {
    steps: [(p) => settled(p.search('frieren')), (p) => p.search('frieren')],
    rounds: [
      [1, 2],
      [1, 2],
    ],
    requests: [3, 3],
  },
  'servers': { steps: [(p) => p.fetchEpisodeServers(EPISODE)], rounds: [[1], [1]], requests: [1, 1] },
  'servers-dub': { steps: [(p) => p.fetchEpisodeServers(EPISODE, 'dub')], rounds: [[1], [1]], requests: [1, 1] },
  // Kwik's first player loads alone (its challenge), then the others three at a time.
  'sources': { steps: [(p) => p.fetchEpisodeSources(EPISODE)], rounds: [[5], [3]], requests: [5, 5] },
  'sources-named': {
    steps: [(p) => p.fetchEpisodeSources(EPISODE, 'kwik-subsplease')],
    rounds: [[4], [3]],
    requests: [4, 4],
  },
  'sources-both': {
    steps: [(p) => p.fetchEpisodeSources(EPISODE, undefined, 'both')],
    rounds: [[7], [4]],
    requests: [7, 7],
  },
  'servers-then-sources': {
    steps: [(p) => p.fetchEpisodeServers(EPISODE), (p) => p.fetchEpisodeSources(EPISODE)],
    rounds: [
      [1, 5],
      [1, 2],
    ],
    requests: [6, 5],
    check: (requests) => expect(count(requests, PLAY)).toBe(pinned([2, 1])),
  },
  // The second call finds the play page loaded and Kwik cleared.
  'sources-then-dub-sources': {
    steps: [(p) => p.fetchEpisodeSources(EPISODE), (p) => p.fetchEpisodeSources(EPISODE, undefined, 'dub')],
    rounds: [
      [5, 3],
      [3, 1],
    ],
    requests: [8, 7],
    check: (requests) => expect(count(requests, PLAY)).toBe(pinned([2, 1])),
  },
};

describe('AnimePahe flows', () => {
  const { 'info-retries': retries, 'challenge-retried': challenge, ...plain } = FLOWS;
  describeFlows('animepahe', ROUTES, plain, { fakeTimers: true });
  describeFlows('animepahe', RETRY_ROUTES, { 'info-retries': retries! }, { fakeTimers: true });
  describeFlows('animepahe', CHALLENGE_ONCE_ROUTES, { 'challenge-retried': challenge! }, { fakeTimers: true });
});

// Apps build a provider instance per query (uwumi does), so what one call loaded must outlive its
// instance. The registry flows above run on one instance; these run the source module's factory
// twice, in a fresh module.
describe('AnimePahe instances from one module', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  const twoInstances = () => {
    const site = fakeSite(ROUTES());
    let createAnimePahe!: typeof CreateAnimePahe;
    jest.isolateModules(() => {
      ({ createAnimePahe } = require('../../src/providers/anime/animepahe/create-animepahe'));
    });
    const ctx = createProviderContext({ axios: site.axios });
    return { site, first: createAnimePahe(ctx), second: createAnimePahe(ctx) };
  };

  it("share the challenge load: the second instance's search loads only the search", async () => {
    const { site, first, second } = twoInstances();

    expect((await site.drive(() => first.search('frieren'))).rounds).toBe(2);
    const outcome = await site.drive(() => second.search('frieren'));

    expect(outcome.error).toBeUndefined();
    expect(outcome.rounds).toBe(1);
    expect(site.requests().filter((r) => r === `WEBVIEW_GET ${BASE}`)).toHaveLength(1);
  });

  it("share the play page and Kwik's clearance: servers on one, then sources on another", async () => {
    const { site, first, second } = twoInstances();

    await site.drive(() => first.fetchEpisodeServers(EPISODE));
    const sources = await site.drive(() => second.fetchEpisodeSources(EPISODE));
    const dubSources = await site.drive(() => first.fetchEpisodeSources(EPISODE, undefined, 'dub' as any));

    expect([sources.error, dubSources.error]).toEqual([undefined, undefined]);
    // Kwik's first player alone, then the other three at once; then both dub players at once.
    expect([sources.rounds, dubSources.rounds]).toEqual([2, 1]);
    expect(site.requests().filter((r) => r === PLAY)).toHaveLength(1);
  });

  it('let a clearance lapse: 15 minutes on, the first Kwik player loads alone again', async () => {
    const { site, first, second } = twoInstances();

    await site.drive(() => first.fetchEpisodeSources(EPISODE));
    const start = site.log.length;
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 16 * 60 * 1000);
    const dubSources = await site.drive(() => second.fetchEpisodeSources(EPISODE, undefined, 'dub' as any));

    expect(dubSources.error).toBeUndefined();
    // Both dub players are on kwik.si: one round each, where a cleared origin would take one.
    const kwikRounds = site.log.slice(start).filter((r) => r.url.startsWith('https://kwik.si/')).map((r) => r.round);
    expect(kwikRounds).toHaveLength(2);
    expect(new Set(kwikRounds).size).toBe(2);
  });
});
