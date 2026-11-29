import { afterEach, expect, jest } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import type { createVegaMovies as CreateVegaMovies } from '../../src/providers/movies/vegamovies/create-vegamovies';
import { createProviderContext } from '../../src/utils/create-provider-context';
import { fakeSite, type FakeRequest, type Route } from './helpers/fake-site';
import { describeFlows, pinned, type FlowCase } from './helpers/flow-cases';

// VegaMovies' flows on a scripted site, with the registry's HubCloud and Gofile extractors.
// The search answer, the movie post and the 1080p nexdrive page are trimmed recordings
// (test/unit/fixtures/vegamovies/, each noting its URL and date). Every other page is synthetic:
// it mirrors the selectors and JSON fields that src/providers/movies/vegamovies/create-vegamovies.ts,
// src/extractors/hubcloud.ts and src/extractors/gofile.ts read.
// Goldens: yarn build && RECORD_FLOWS=1 npx jest test/unit/flows-vegamovies (from the published bundles).

const fixture = (file: string) => fs.readFileSync(path.join(__dirname, 'fixtures/vegamovies', file), 'utf8');

const BASE = 'https://vegamovies.lease';
const MOVIE_ID = 'download-avatar-aang-the-last-airbender-2026-hindi-dubbed-full-movie-480p-720p-1080p-web-dl';
const NEXDRIVE = 'https://nexdrive.beer/genxfm784776498154/';
const NEXDRIVE_720 = 'https://nexdrive.beer/genxfm784776498153/';

// Linked from the recorded 1080p nexdrive page.
const VCLOUD = 'https://vcloud.my/uuremu6plermmud';
const FASTDL = 'https://fastdl.beer/embed.php?download=hFzwpmfJBI2G2CV8aRgAmZk8g';
const FILEPRESS_API = 'https://filebee.xyz/api/file';

// HubCloud: the V-Cloud page's script sends the browser on to this page, which lists the hosts.
const HOSTS_PAGE = 'https://gamerxyt.com/hubcloud.php?host=vcloud&id=uuremu6plermmud&token=TWpBeU5n';
const FILE = 'Avatar.Aang.The.Last.Airbender.2026.1080p.WEB-DL.Hindi-English.x264-Vegamovies.mkv';
const WORKER = `https://pub-8c1d.r2.dev/${FILE}?token=1764400000`;
// The buttons HubCloud follows to their Google Drive file; the second ends at the CF Worker link,
// which a later button lists too, so the first one added keeps it.
const REDIRECTS: Record<string, string> = {
  'https://gpdl.hubcdn.fans/?id=a1b2c3': 'https://gpdl.hubcdn.fans/dl?link=https://video-downloads.googleusercontent.com/ADGPM2n-avatar',
  'https://hubcloud.one/drive/admin?id=d4e5': WORKER,
  'https://hubcloud.one/drive/admin?id=f6g7': 'https://drive.usercontent.google.com/download?id=f6g7&export=download',
};
const GOFILE_PAGES = ['f3aIUP', 'Zx9Yw8', 'Qw3rTy'];

// synthetic: mirrors the selectors in src/extractors/hubcloud.ts (title, #size, gofile links, `var url`)
const VCLOUD_PAGE = `<html><head><title>${FILE}</title></head><body>
  <div class="card"><div class="card-header">${FILE}</div>
    <ul class="list-group"><li class="list-group-item">Size : <i id="size">2.1 GB</i></li></ul>
    <a href="https://gofile.io/d/${GOFILE_PAGES[0]}">Gofile</a> <a href="https://gofile.io/d/${GOFILE_PAGES[1]}">Gofile (2)</a>
  </div>
  <script>var url = 'https://vcloud.my/go?r=${btoa(HOSTS_PAGE)}';</script>
</body></html>`;

// synthetic: mirrors the button selectors and the host cases in src/extractors/hubcloud.ts
const HOSTS_HTML = `<html><head><title>${FILE}</title></head><body><div class="card-body">
  <a class="btn btn-success btn-lg h6" href="https://gpdl.hubcdn.fans/?id=a1b2c3">Download [Server : 10Gbps]</a>
  <a class="btn btn-danger" href="https://hubcloud.one/drive/admin?id=d4e5">Download [Server : 2]</a>
  <a class="btn btn-success btn-lg h6" href="${WORKER}">Download [FSL Server]</a>
  <a class="btn btn-danger" href="https://pixeldrain.dev/u/AbCdEf12">Download [PixelServer : 2]</a>
  <a class="btn btn-secondary" href="https://gofile.io/d/${GOFILE_PAGES[2]}">Gofile</a>
  <a class="btn btn-danger" href="https://avatar.8f2e.r2.cloudflarestorage.com/${FILE}?X-Amz-Signature=5d1f">Download [Server : 1]</a>
  <a class="btn btn-secondary" href="https://fastdl.zip/dl.php?link=https%3A%2F%2Fcdn.fsl-buckets.life%2F${FILE}">Download [FSL]</a>
  <a class="btn btn-success btn-lg h6" href="https://hubcdn.fans/file/9a8b7c">Download [HubCdn]</a>
  <a class="btn btn-secondary" href="https://hubcloud.one/drive/admin?id=f6g7">Download [Server : 3]</a>
</div></body></html>`;

// synthetic: a 720p nexdrive page (as the recorded 1080p one) whose FastDL and FilePress mirrors
// give no file, and whose HubCloud page lists its one host itself.
const NEXDRIVE_720_PAGE = `<html><body><div class="entry-inner"><p style="text-align: center;">
  <a href="https://fastdl.beer/embed.php?download=Q720"><button class="btn btn-sm btn-outline">G-Direct [Instant]</button></a>
  <a href="https://vcloud.my/v720page"><button class="btn btn-sm btn-outline">V-Cloud [Resumable]</button></a>
  <a href="https://filebee.xyz/file/f720"><button class="btn btn-sm btn-outline" style="background:linear-gradient(135deg,rgb(252,185,0) 0%,rgb(0,0,0));">Filepress [G-Drive]</button></a>
</p></div></body></html>`;
const VCLOUD_720_PAGE = `<html><head><title>Avatar.Aang.720p.mkv</title></head><body>
  <a class="btn btn-danger" href="https://avatar.8f2e.r2.cloudflarestorage.com/Avatar.Aang.720p.mkv?X-Amz-Signature=7a">Download [Server : 1]</a>
</body></html>`;

// synthetic: stands in for gofile.io/js/wt.obf.js, which defines generateWT
const WT_SCRIPT = `function generateWT(token) { return 'wt.' + token + '.' + navigator.language; }`;

/**
 * Gofile's API. Its guest token stops working when `expire` is called (as an old one does), until
 * the next /accounts call: the provider's module keeps the token from one call to the next.
 */
let gofile = { valid: false };
const expireGofileToken = () => {
  gofile.valid = false;
};

const routes = (): Route[] => {
  gofile = { valid: false };
  return [
    { url: `${BASE}/search.php?q=avatar&page=1`, reply: { data: JSON.parse(fixture('search-avatar.json')).body } },
    { url: `${BASE}/${MOVIE_ID}`, reply: { data: fixture('movie-avatar-aang.html') } },
    { url: NEXDRIVE, reply: { data: fixture('nexdrive-avatar-aang-1080p.html') } },
    { url: NEXDRIVE_720, reply: { data: NEXDRIVE_720_PAGE } },
    {
      url: FASTDL,
      // synthetic: the page's script hands the file to the browser in `var reurl`
      reply: { data: `<script>var reurl = "https://fastdl.beer/dl.php?link=https%3A%2F%2Fcdn.fsl-lover.buzz%2F${FILE}%3Ftoken%3D9f";</script>` },
    },
    { url: 'https://fastdl.beer/embed.php?download=Q720', reply: { data: '<html><body>File not found</body></html>' } },
    // synthetic: FilePress's two-step API (a download token, then the file)
    {
      method: 'POST',
      url: `${FILEPRESS_API}/downlaod/`,
      reply: (request: FakeRequest) =>
        (request.body as any)?.id === 'f720'
          ? { data: { status: false, statusText: 'File not found' } }
          : { data: { status: true, data: 'fp-dl-7c1e' } },
    },
    { method: 'POST', url: `${FILEPRESS_API}/downlaod2/`, reply: { data: { status: true, data: [`https://new2.filepress.wiki/download/${FILE}`] } } },
    { url: VCLOUD, reply: { data: VCLOUD_PAGE } },
    { url: HOSTS_PAGE, reply: { data: HOSTS_HTML } },
    { url: 'https://vcloud.my/v720page', reply: { data: VCLOUD_720_PAGE } },
    ...Object.entries(REDIRECTS).map(([url, to]) => ({ url, reply: { url: to, data: '' } })),
    {
      method: 'POST',
      url: 'https://api.gofile.io/accounts',
      reply: () => {
        gofile.valid = true;
        return { data: { status: 'ok', data: { token: 'GuestT0ken' } } };
      },
    },
    { url: 'https://gofile.io/js/wt.obf.js', reply: { data: WT_SCRIPT } },
    {
      url: /^https:\/\/api\.gofile\.io\/contents\/(\w+)\?/,
      reply: (request: FakeRequest) => {
        if (!gofile.valid) return { status: 401, data: { status: 'error-auth', data: {} } };
        const id = /contents\/(\w+)/.exec(request.url)![1]!;
        const link = `https://store-eu-par-3.gofile.io/download/web/${id}-c1/${FILE}`;
        return { data: { status: 'ok', data: { id, type: 'folder', children: { c1: { id: `${id}-c1`, type: 'file', link } } } } };
      },
    },
  ];
};

const count = (requests: string[], line: string) => requests.filter((r) => r === line).length;
const GOFILE_TOKEN = 'POST https://api.gofile.io/accounts';
const contents = (id: string) =>
  `GET https://api.gofile.io/contents/${id}?contentFilter=&page=1&pageSize=1000&sortField=name&sortDirection=1`;

// Rounds (one per step) and requests of each flow: [published 1.4.1 with HubCloud 1.2.2 and Gofile 1.1.1, this build].
const FLOWS: Record<string, FlowCase> = {
  'search': { steps: [(p) => p.search('avatar')], rounds: [[1], [1]], requests: [1, 1] },
  'info': { steps: [(p) => p.fetchMediaInfo(MOVIE_ID)], rounds: [[1], [1]], requests: [1, 1] },
  'servers': { steps: [(p) => p.fetchEpisodeServers(NEXDRIVE)], rounds: [[6], [4]], requests: [6, 6] },
  'sources': { steps: [(p) => p.fetchEpisodeSources(NEXDRIVE)], rounds: [[14], [7]], requests: [14, 14] },
  'sources-named': {
    steps: [(p) => p.fetchEpisodeSources(NEXDRIVE, undefined, 'hubcloud-gofile')],
    rounds: [[14], [7]],
    requests: [14, 14],
  },
  // No mirror gives a file, so a HubCloud page that fails is the flow's error.
  'sources-no-mirrors': { steps: [(p) => p.fetchEpisodeSources(NEXDRIVE_720)], rounds: [[4], [2]], requests: [4, 4] },
  'servers-then-sources': {
    steps: [(p) => p.fetchEpisodeServers(NEXDRIVE), (p) => p.fetchEpisodeSources(NEXDRIVE)],
    rounds: [
      [6, 14],
      [4, 6],
    ],
    requests: [20, 19],
    // Sources reuses the nexdrive page servers loaded: [published, this build].
    check: (requests) => expect(count(requests, `GET ${NEXDRIVE}`)).toBe(pinned([2, 1])),
  },
  // Gofile's token and token script are kept from the first call.
  'sources-twice': {
    steps: [(p) => p.fetchEpisodeSources(NEXDRIVE), (p) => p.fetchEpisodeSources(NEXDRIVE)],
    rounds: [
      [14, 12],
      [7, 5],
    ],
    requests: [26, 25],
    check: (requests) => {
      expect(count(requests, GOFILE_TOKEN)).toBe(1);
      expect(count(requests, `GET ${NEXDRIVE}`)).toBe(pinned([2, 1]));
    },
  },
  // The token Gofile kept has expired: the first page read with it fails (and drops it), the next
  // pages get a new one.
  'sources-expired-gofile-token': {
    steps: [
      (p) => p.fetchEpisodeSources(NEXDRIVE),
      (p) => {
        expireGofileToken();
        return p.fetchEpisodeSources(NEXDRIVE);
      },
    ],
    rounds: [
      [14, 13],
      [7, 6],
    ],
    requests: [27, 26],
    check: (requests) => {
      expect(count(requests, GOFILE_TOKEN)).toBe(2);
      expect(count(requests, contents(GOFILE_PAGES[0]!))).toBe(2);
    },
  },
};

describe('VegaMovies flows', () => {
  describeFlows('vegamovies', routes, FLOWS);
});

// Apps build a provider instance per query (uwumi does), so what one call loaded must outlive its
// instance. The registry flows above run on one instance; this runs the source module's factory
// twice, in a fresh module.
describe('VegaMovies instances from one module', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('share the nexdrive page: servers on one, then sources on another', async () => {
    const site = fakeSite(routes());
    let createVegaMovies!: typeof CreateVegaMovies;
    jest.isolateModules(() => {
      ({ createVegaMovies } = require('../../src/providers/movies/vegamovies/create-vegamovies'));
    });
    const ctx = createProviderContext({ axios: site.axios });

    await site.drive(() => createVegaMovies(ctx).fetchEpisodeServers(NEXDRIVE));
    const sources = await site.drive(() => createVegaMovies(ctx).fetchEpisodeSources(NEXDRIVE));

    expect(sources.error).toBeUndefined();
    expect(site.requests().filter((r) => r === `GET ${NEXDRIVE}`)).toHaveLength(1);
  });
});
