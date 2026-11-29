import { afterEach, beforeEach, expect, jest } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import type * as NetMirrorModule from '../../src/providers/movies/netflixmirror/create-netflixmirror';
import { createProviderContext } from '../../src/utils/create-provider-context';
import { fakeSite, type FakeReply, type Route } from './helpers/fake-site';
import { describeFlows, pinned, type FlowCase } from './helpers/flow-cases';
import { loadProvider } from './helpers/flows';

// NetMirror's flows (the netflixmirror entry; primemirror and disneymirror run the same bundle) on a
// scripted site. The NewTV search, post and episode answers are trimmed recordings
// (test/unit/fixtures/netmirror/, each noting its URL and date). The session pages (home, userver,
// verify2.php) and the session API (search.php, post.php, episodes.php, playlist.php on net52.cc)
// are synthetic: they mirror the fields src/providers/movies/netflixmirror/create-netflixmirror.ts reads.
// The flows run on Jest's fake timers (the unlock waits 2 s between polls), from a fixed clock, and
// with a fixed Math.random, since URLs carry both.
// Goldens: yarn build && RECORD_FLOWS=1 npx jest test/unit/flows-netflixmirror (from the published bundle).

const recorded = (file: string) =>
  JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/netmirror', file), 'utf8')).body;

const BASE = 'https://net52.cc';
const NEWTV = 'https://tv.imgcdn.kim/newtv';
const SERIES = '80057281';
const OTHER = '81398721';
const EPISODE = '81599029';
const NOW = Date.UTC(2026, 10, 27, 12, 0, 0);
const ADDHASH = '9f8e7d6c5b4a';
const RANDOM = 0.42;

// synthetic: the second search result's NewTV post, which the catalog doesn't serve
const UNAVAILABLE_POST = { status: 'n', error: 'Content not available' };

// synthetic: season 2's NewTV episode list, over two pages
const season2Page = (page: number) => ({
  ott: 'nf',
  episodes: [
    {
      id: `8011${page}001`,
      t: page === 1 ? 'Chapter One: MADMAX' : 'Chapter Nine: The Gate',
      ep: page === 1 ? '1' : '9',
      ep_desc: page === 1 ? 'As the town preps for Halloween, a high-scoring rival shakes things up.' : '',
      info: [page === 1 ? 'E1' : 'E9', 'S2', page === 1 ? '48m' : '62m'],
    },
    null,
  ],
  nextPageShow: page === 1 ? 1 : 0,
});

// synthetic: the session API, which the provider falls back to when NewTV fails
const SESSION_SEARCH = { status: 'y', searchResult: [{ id: SERIES, t: 'Stranger Things', y: '2016', r: 'Series' }] };
const SESSION_POST = {
  status: 'y',
  title: 'Stranger Things',
  year: '2016',
  type: 't',
  genre: 'Sci-Fi TV, Teen TV Shows',
  cast: 'Winona Ryder, David Harbour',
  desc: 'When a young boy vanishes, a small town uncovers a mystery.',
  season: [{ s: 'S1', id: '80077209', ep: '8' }],
};
const SESSION_EPISODES = {
  episodes: [{ id: '80077368', t: 'Chapter One: The Vanishing of Will Byers', s: 'S1', ep: 'E1', time: '49m' }],
  nextPageShow: 0,
};

// synthetic: the episode's playlist and its masters; the Low HD master lists audio only
const PLAYLIST = [
  {
    sources: [
      { file: `/hls/${EPISODE}.m3u8?in=f1b2c3::nf`, label: 'Auto', type: 'hls' },
      { file: `/hls/${EPISODE}/1080p.m3u8?in=f1b2c3::nf`, label: 'Full HD', type: 'hls' },
      { file: `/hls/${EPISODE}/720p.m3u8?in=f1b2c3::nf`, label: 'Mid HD', type: 'hls' },
      { file: `/hls/${EPISODE}/480p.m3u8?in=f1b2c3::nf`, label: 'Low HD', type: 'hls' },
    ],
    tracks: [
      { kind: 'captions', file: `//subs.nm-cdn.test/files/${EPISODE}/en.vtt`, label: 'English' },
      { kind: 'captions', file: `https://subs.nm-cdn.test/files/${EPISODE}/hi.vtt`, language: 'Hindi' },
      { kind: 'thumbnails', file: `https://subs.nm-cdn.test/files/${EPISODE}/thumbs.vtt` },
    ],
  },
];
const VIDEO_MASTER = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1200000,RESOLUTION=1280x720\nindex.m3u8\n';
const AUDIO_MASTER = '#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aac",NAME="Hindi",URI="a/hi.m3u8"\n';

interface RouteOptions {
  /** Simulated time the userver GET takes, in ms (it advances the fake clock while it answers) */
  userverLatency?: number;
  /** Called with each verify2.php poll */
  onPoll?: () => void;
}

const routes = ({ userverLatency = 0, onPoll }: RouteOptions = {}): Route[] => {
  // verify2.php reports the session verified (its cookie) on the second poll.
  let polls = 0;
  const poll = (): FakeReply => {
    onPoll?.();
    return ++polls < 2
      ? { data: { statusup: 'Pending' } }
      : { data: { statusup: 'All Done' }, headers: { 'Set-Cookie': 't_hash_t=7c1d%3A%3Averified; path=/' } };
  };
  return [
    { url: `${NEWTV}/search.php?s=stranger%20things`, reply: { data: recorded('newtv-search-stranger-things.json') } },
    { url: `${NEWTV}/post.php?id=${SERIES}`, reply: { data: recorded('newtv-post-80057281.json') } },
    { url: `${NEWTV}/post.php?id=${OTHER}`, reply: { data: UNAVAILABLE_POST } },
    {
      url: `${NEWTV}/episodes.php?id=80077209&series=${SERIES}&page=1`,
      reply: { data: recorded('newtv-episodes-80077209-1.json') },
    },
    ...[1, 2].map((page) => ({
      url: `${NEWTV}/episodes.php?id=80117715&series=${SERIES}&page=${page}`,
      reply: { data: season2Page(page) },
    })),
    {
      url: `${BASE}/mobile/home?app=1`,
      reply: {
        data: `<html><body class="home" data-addhash="${ADDHASH}"><div id="sponsor"></div></body></html>`,
        headers: { 'Set-Cookie': 't_hash_t=0%3A%3A99; path=/' },
      },
    },
    {
      url: `https://userver.net52.cc/?hee5=${ADDHASH}&a=y&t=${RANDOM}`,
      reply: () => {
        if (userverLatency) jest.advanceTimersByTime(userverLatency);
        return { status: 302, data: '' };
      },
    },
    { method: 'POST', url: `${BASE}/mobile/verify2.php`, reply: poll },
    { url: /^https:\/\/net52\.cc\/mobile\/search\.php\?s=stranger%20things&t=\d+$/, reply: { data: SESSION_SEARCH } },
    { url: /^https:\/\/net52\.cc\/mobile\/post\.php\?id=80057281&t=\d+$/, reply: { data: SESSION_POST } },
    { url: /^https:\/\/net52\.cc\/mobile\/episodes\.php\?s=80077209&series=80057281&t=\d+&page=1$/, reply: { data: SESSION_EPISODES } },
    { url: /^https:\/\/net52\.cc\/mobile\/playlist\.php\?id=81599029&t=x&tm=\d+$/, reply: { data: PLAYLIST } },
    {
      url: /^https:\/\/net52\.cc\/hls\/81599029(\/\d+p)?\.m3u8\?in=f1b2c3::nf$/,
      reply: (request) => ({ data: request.url.includes('/480p.') ? AUDIO_MASTER : VIDEO_MASTER }),
    },
  ];
};

/** `step`, run from the fixed clock (the flows' fake timers start at the real time). */
const fromNow =
  (step: (provider: any) => Promise<unknown>) =>
  (provider: any): Promise<unknown> => {
    jest.setSystemTime(NOW);
    return step(provider);
  };

const count = (requests: string[], line: string) => requests.filter((r) => r === line).length;
const POST = (id: string) => `GET ${NEWTV}/post.php?id=${id}`;

// Rounds (one per step) and requests of each flow: [published 1.0.5, this build].
const FLOWS: Record<string, FlowCase> = {
  // Search starts the session unlock in the background: its home page and userver requests go out meanwhile.
  'search': { steps: [fromNow((p) => p.search('stranger things'))], rounds: [[2], [2]], requests: [5, 5] },
  'info': { steps: [fromNow((p) => p.fetchMediaInfo(SERIES))], rounds: [[3], [3]], requests: [6, 6] },
  // Info reads the post search loaded.
  'search-then-info': {
    steps: [fromNow((p) => p.search('stranger things')), (p) => p.fetchMediaInfo(SERIES)],
    rounds: [
      [2, 3],
      [2, 2],
    ],
    requests: [9, 8],
    check: (requests) => expect(count(requests, POST(SERIES))).toBe(pinned([2, 1])),
  },
  // A post whose status isn't ok is asked again.
  'search-twice': {
    steps: [fromNow((p) => p.search('stranger things')), (p) => p.search('stranger things')],
    rounds: [
      [2, 2],
      [2, 2],
    ],
    requests: [8, 7],
    check: (requests) => {
      expect(count(requests, POST(SERIES))).toBe(pinned([2, 1]));
      expect(count(requests, POST(OTHER))).toBe(2);
    },
  },
  'servers': { steps: [fromNow((p) => p.fetchEpisodeServers(EPISODE))], rounds: [[0], [0]], requests: [0, 0] },
  // The unlock (home, userver, two verify2 polls 2 s apart), the playlist, then each quality's master.
  'sources': { steps: [fromNow((p) => p.fetchEpisodeSources(EPISODE))], rounds: [[6], [6]], requests: [9, 9] },
};

describe('NetMirror flows', () => {
  beforeEach(() => {
    jest.spyOn(Math, 'random').mockReturnValue(RANDOM);
  });

  describeFlows('netflixmirror', () => routes(), FLOWS, { fakeTimers: true });
});

describe('NetMirror session unlock', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("waits its first 2 s from the userver request's start, not its answer", async () => {
    jest.useFakeTimers();
    jest.spyOn(Math, 'random').mockReturnValue(RANDOM);
    jest.setSystemTime(NOW);
    const polls: number[] = [];
    // The userver request takes 1.5 s.
    const site = fakeSite(routes({ userverLatency: 1500, onPoll: () => polls.push(Date.now() - NOW) }));
    const provider = await loadProvider('netflixmirror', site);

    const outcome = await site.drive(() => provider.fetchEpisodeSources(EPISODE), { fakeTimers: true });

    expect(outcome.error).toBeUndefined();
    // When each verify2.php poll went out, in ms from the start: [published, this build].
    expect(polls).toEqual(pinned([
      [3500, 5500],
      [2000, 4000],
    ]));
  });
});

// Apps build a provider instance per query (uwumi does), so what one call loaded must outlive its
// instance; the three catalogs share the module, so what one loaded must not answer another.
describe('NetMirror instances from one module', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("share a catalog's NewTV posts, but not another catalog's", async () => {
    jest.useFakeTimers();
    jest.spyOn(Math, 'random').mockReturnValue(RANDOM);
    jest.setSystemTime(NOW);
    const site = fakeSite(routes());
    let module!: typeof NetMirrorModule;
    jest.isolateModules(() => {
      module = require('../../src/providers/movies/netflixmirror/create-netflixmirror');
    });
    const ctx = createProviderContext({ axios: site.axios });

    await site.drive(() => module.createNetflixMirror(ctx).search('stranger things'), { fakeTimers: true });
    const prime = await site.drive(() => module.createPrimeMirror(ctx).fetchMediaInfo(SERIES), { fakeTimers: true });
    const netflix = await site.drive(() => module.createNetflixMirror(ctx).fetchMediaInfo(SERIES), { fakeTimers: true });

    expect([prime.error, netflix.error]).toEqual([undefined, undefined]);
    const posts = site.log.filter((r) => `${r.method} ${r.url}` === POST(SERIES)).map((r) => r.headers.ott);
    expect(posts).toEqual(['nf', 'pv']);
  });
});
