import { afterEach, expect, jest } from '@jest/globals';
import type { createAniKoto as CreateAniKoto } from '../../src/providers/anime/anikoto/create-anikoto';
import { createProviderContext } from '../../src/utils/create-provider-context';
import { fakeSite, type Route } from './helpers/fake-site';
import { describeFlows, pinned, type FlowCase } from './helpers/flow-cases';

// AniKoto's flows on a scripted site. The site isn't reachable from where these were written, so
// every page here is synthetic: it mirrors the selectors and JSON fields that
// src/providers/anime/anikoto/create-anikoto.ts and src/extractors/megaplay.ts read.
// Goldens: RECORD_FLOWS=1 npx jest test/unit/flows-anikoto (from the published bundle).

const BASE = 'https://anikototv.bz';
const ANIME = 'frieren-beyond-journeys-end-18542';
const EP = `${ANIME}$episode$1191`;
const SERVER_LIST = `${BASE}/ajax/server/list?servers=1191`;
const link = (id: string) => `${BASE}/ajax/server?get=${id}`;
const embed = (server: string, lang = 'sub') => `https://megaplay.buzz/stream/${server}/1191/${lang}`;

const card = (slug: string, title: string, jp: string, sub: number, dub: number, rating: string) => `
  <div class="item">
    <div class="poster"><a href="/watch/${slug}"><img src="https://img.anikoto.test/${slug}.jpg"></a></div>
    <div class="meta"><span class="dot">2023</span><span class="right">TV</span></div>
    <span class="ep-status sub">${sub}</span><span class="ep-status dub">${dub}</span>
    <div class="m-item rated"><span>${rating}</span></div>
    <a class="name d-title" href="/watch/${slug}" data-jp="${jp}">${title}</a>
  </div>`;

const SEARCH_PAGE = `<html><body><div class="film_list-wrap">
  ${card(ANIME, "Frieren: Beyond Journey's End", 'Sousou no Frieren', 28, 28, '9.1')}
  ${card('frieren-mini-anime-18999', 'Frieren Mini Anime', 'Sousou no Frieren: Mini Anime', 10, 0, '7.2')}
  ${card('frieren-season-2-20011', "Frieren: Beyond Journey's End Season 2", 'Sousou no Frieren 2nd Season', 4, 2, '')}
  </div>
  <ul class="pagination">
    <li class="page-item active"><a class="page-link">1</a></li>
    <li class="page-item"><a class="page-link" href="/search?keyword=frieren&page=2">2</a></li>
    <li class="page-item"><a class="page-link" href="/search?keyword=frieren&page=3">&raquo;</a></li>
  </ul></body></html>`;

const WATCH_PAGE = `<html><head><meta property="og:image" content="https://img.anikoto.test/og.jpg"></head><body>
  <div id="watch-main" data-id="18542"></div>
  <div id="w-info">
    <div class="poster"><img src="https://img.anikoto.test/${ANIME}.jpg"></div>
    <h1 class="title d-title" data-jp="Sousou no Frieren">Frieren: Beyond Journey's End</h1>
    <div class="names">Frieren; Sousou no Frieren</div>
    <div class="synopsis"><div class="content">After the party of heroes defeated the Demon King, the elf mage Frieren lives on. [more]</div></div>
    <div class="bmeta"><div class="meta">
      <div>Type: <span><a href="/type/tv">TV</a></span></div>
      <div>Premiered: <span><a href="/season/fall-2023">Fall 2023</a></span></div>
      <div>Aired: <span>Sep 29, 2023 to Mar 22, 2024</span></div>
      <div>Status: <span>Finished Airing</span></div>
      <div>Genres: <span><a href="/genre/adventure">Adventure</a>, <a href="/genre/drama">Drama</a>, <a href="/genre/fantasy">Fantasy</a></span></div>
      <div>Studios: <span><a href="/studio/madhouse">Madhouse</a></span></div>
      <div>Producers: <span><a>Aniplex</a>, <a>unknown</a>, <a>Dentsu</a></span></div>
      <div>Duration: <span>24 min</span></div>
      <div>MAL: <span>9.30</span></div>
    </div></div>
  </div></body></html>`;

const EPISODE_LIST = {
  status: true,
  result: `<div class="ep-range"><ul>
    <li title="The Journey's End"><a data-ids="1191" data-num="1" data-sub="1" data-dub="1"><b>1</b><span class="d-title">The Journey's End</span></a></li>
    <li><a data-ids="1192" data-num="2" data-sub="1" data-dub="1"><b>2</b><span class="d-title">It Didn't Have to Be Magic...</span></a></li>
    <li><a class="filler" data-ids="1193" data-num="3" data-sub="1" data-dub="0"><b>3</b></a></li>
  </ul></div>`,
};

// Four sub servers, one of which answers without an embed URL, and one dub server.
const SERVERS = {
  status: true,
  result: `<div class="servers">
    <div class="type" data-type="sub"><label>SUB:</label><ul>
      <li data-link-id="sub-hd1">HD-1</li>
      <li data-link-id="sub-hd2">HD-2</li>
      <li data-link-id="sub-vid">Vidstreaming</li>
      <li data-link-id="sub-hd3">HD 3</li>
    </ul></div>
    <div class="type" data-type="dub"><label>DUB:</label><ul>
      <li data-link-id="dub-hd1">HD-1</li>
    </ul></div>
  </div>`,
};

const EMBEDS: Record<string, string> = {
  'sub-hd1': embed('s-2'),
  'sub-hd2': '',
  'sub-vid': embed('s-3'),
  'sub-hd3': embed('s-4'),
  'dub-hd1': embed('s-2', 'dub'),
};
const MEDIA_IDS: Record<string, string> = {
  's-2/1191/sub': '9001',
  's-3/1191/sub': '9002',
  's-4/1191/sub': '9003',
  's-2/1191/dub': '9004',
};

const MASTER = (id: string) => `https://cdn.megap.test/anime/${id}/master.m3u8`;
const MUXED_MASTER = `#EXTM3U
#EXT-X-STREAM-INF:PROGRAM-ID=1,BANDWIDTH=2657674,RESOLUTION=1920x1080,CODECS="avc1.640032,mp4a.40.2"
index-f1-v1-a1.m3u8
#EXT-X-STREAM-INF:PROGRAM-ID=1,BANDWIDTH=1257674,RESOLUTION=1280x720,CODECS="avc1.640032,mp4a.40.2"
index-f2-v1-a1.m3u8
`;

const ROUTES: Route[] = [
  { url: `${BASE}/search?keyword=frieren&page=1`, reply: { data: SEARCH_PAGE } },
  { url: `${BASE}/watch/${ANIME}`, reply: { data: WATCH_PAGE } },
  { url: `${BASE}/ajax/episode/list/18542`, reply: { data: EPISODE_LIST } },
  { url: SERVER_LIST, reply: { data: SERVERS } },
  {
    url: /^https:\/\/anikototv\.bz\/ajax\/server\?get=([\w-]+)$/,
    reply: (request) => ({ data: { status: true, result: { url: EMBEDS[request.url.split('get=')[1]!] } } }),
  },
  {
    url: /^https:\/\/megaplay\.buzz\/stream\/s-\d\/1191\/(sub|dub)$/,
    reply: (request) => ({
      data: `<html><body><div id="megaplay-player" data-id="${MEDIA_IDS[request.url.split('/stream/')[1]!]}"></div></body></html>`,
      headers: { 'Set-Cookie': 'mp_session=f00d; Path=/; HttpOnly' },
    }),
  },
  {
    url: /^https:\/\/megaplay\.buzz\/stream\/getSources\?id=\d+$/,
    reply: (request) => {
      const id = request.url.split('id=')[1]!;
      return {
        data: {
          sources: { file: MASTER(id) },
          tracks: [{ file: `https://cdn.megap.test/subs/${id}/eng.vtt`, label: 'English', kind: 'captions' }],
          intro: { start: 0, end: 89 },
          outro: { start: 1325, end: 1414 },
        },
      };
    },
  },
  { url: /^https:\/\/megaplay\.buzz\/stream\/getSourcesNew\?id=\d+$/, reply: { status: 404, data: 'Not Found' } },
  { url: /^https:\/\/cdn\.megap\.test\/anime\/\d+\/master\.m3u8$/, reply: { data: MUXED_MASTER } },
];

const count = (requests: string[], line: string) => requests.filter((r) => r === line).length;

// Rounds (one per step) and requests of each flow: [published 1.2.1, this build].
const FLOWS: Record<string, FlowCase> = {
  'search': { steps: [(p) => p.search('frieren')], rounds: [[1], [1]], requests: [1, 1] },
  'info': { steps: [(p) => p.fetchAnimeInfo(ANIME)], rounds: [[2], [2]], requests: [2, 2] },
  'servers': { steps: [(p) => p.fetchEpisodeServers(EP)], rounds: [[5], [2]], requests: [5, 5] },
  'servers-dub': { steps: [(p) => p.fetchEpisodeServers(EP, 'dub')], rounds: [[2], [2]], requests: [2, 2] },
  'sources': { steps: [(p) => p.fetchEpisodeSources(EP)], rounds: [[8], [5]], requests: [9, 6] },
  'sources-dub': { steps: [(p) => p.fetchEpisodeSources(EP, undefined, 'dub')], rounds: [[5], [5]], requests: [6, 6] },
  'sources-named': { steps: [(p) => p.fetchEpisodeSources(EP, 'megaplay-hd-3')], rounds: [[8], [5]], requests: [9, 6] },
  // HD-2's link has no embed URL, so it is not a server: the error lists the others.
  'sources-unresolved-server': {
    steps: [(p) => p.fetchEpisodeSources(EP, 'megaplay-hd-2')],
    rounds: [[5], [3]],
    requests: [5, 6],
  },
  'sources-unknown-server': {
    steps: [(p) => p.fetchEpisodeSources(EP, 'streamtape')],
    rounds: [[5], [2]],
    requests: [5, 5],
  },
  'sources-embed': { steps: [(p) => p.fetchEpisodeSources(embed('s-3'))], rounds: [[3], [3]], requests: [4, 4] },
  'servers-then-sources': {
    steps: [(p) => p.fetchEpisodeServers(EP), (p) => p.fetchEpisodeSources(EP, 'megaplay-vidstreaming')],
    rounds: [
      [5, 8],
      [2, 3],
    ],
    requests: [14, 9],
    check: (requests) => {
      // Sources reuses the server list and the link servers resolved: [published, this build].
      expect(count(requests, `GET ${SERVER_LIST}`)).toBe(pinned([2, 1]));
      expect(count(requests, `GET ${link('sub-vid')}`)).toBe(pinned([2, 1]));
    },
  },
};

describe('AniKoto flows', () => {
  describeFlows('anikoto', () => ROUTES, FLOWS);
});

// Apps build a provider instance per query (uwumi does), so what one call loaded must outlive its
// instance. The registry flows above run on one instance; this runs the source module's factory
// twice, in a fresh module.
describe('AniKoto instances from one module', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('share server lists and embed URLs: servers on one, then sources on another', async () => {
    const site = fakeSite(ROUTES);
    let createAniKoto!: typeof CreateAniKoto;
    jest.isolateModules(() => {
      ({ createAniKoto } = require('../../src/providers/anime/anikoto/create-anikoto'));
    });
    const ctx = createProviderContext({ axios: site.axios });

    await site.drive(() => createAniKoto(ctx).fetchEpisodeServers(EP));
    const sources = await site.drive(() => createAniKoto(ctx).fetchEpisodeSources(EP, 'megaplay-vidstreaming'));

    expect(sources.error).toBeUndefined();
    // MegaPlay's embed page, getSources (both at once), then the master playlist.
    expect(sources.rounds).toBe(3);
    expect(site.requests().filter((r) => r === `GET ${SERVER_LIST}`)).toHaveLength(1);
    expect(site.requests().filter((r) => r === `GET ${link('sub-vid')}`)).toHaveLength(1);
  });
});
