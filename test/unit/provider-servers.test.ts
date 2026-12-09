import { SubOrDub } from '../../src/models';
import type { createAniKoto as CreateAniKoto } from '../../src/providers/anime/anikoto/create-anikoto';
import type { createReanime as CreateReanime } from '../../src/providers/anime/reanime/create-reanime';
import { createMultiMovies } from '../../src/providers/movies/multimovies/create-multimovies';
import { createVegaMovies } from '../../src/providers/movies/vegamovies/create-vegamovies';
import { createProviderContext } from '../../src/utils/create-provider-context';

describe('AniKoto servers', () => {
  const aniKoto = (serverList: string) => {
    const get = jest.fn(async (url: string) => {
      if (url.includes('/ajax/server/list')) return { data: { result: serverList } };
      const linkId = /get=([^&]+)/.exec(url)?.[1];
      if (linkId) return { data: { result: { url: `https://megaplay.example/stream/${linkId}` } } };
      throw new Error(`unexpected request ${url}`);
    });
    // A fresh module for each case: AniKoto keeps server lists in module-level caches, keyed by
    // URL, and these cases ask for the same episode with different lists.
    let createAniKoto!: typeof CreateAniKoto;
    jest.isolateModules(() => {
      ({ createAniKoto } = require('../../src/providers/anime/anikoto/create-anikoto'));
    });
    return createAniKoto({ ...createProviderContext(), axios: { get } as any });
  };

  it('lists no dub servers when the dub group is empty, rather than the sub ones', async () => {
    const provider = aniKoto(`<div class="servers">
      <div class="type" data-type="sub"><ul><li data-link-id="s1">Server 1</li></ul></div>
      <div class="type" data-type="dub"><ul></ul></div>
    </div>`);
    expect(await provider.fetchEpisodeServers('show$episode$1', SubOrDub.DUB)).toEqual([]);
    expect(await provider.fetchEpisodeServers('show$episode$1', SubOrDub.SUB)).toEqual([
      { name: 'megaplay-server-1', url: 'https://megaplay.example/stream/s1', label: 'Server 1', isDub: false },
    ]);
  });

  it('labels each server with the text the site shows, and the dub group as the dub', async () => {
    const provider = aniKoto(`<div class="servers">
      <div class="type" data-type="sub"><ul><li data-link-id="s1">
        HD-1
      </li></ul></div>
      <div class="type" data-type="dub"><ul><li data-link-id="d1">Vidstreaming</li></ul></div>
    </div>`);
    expect(await provider.fetchEpisodeServers('show$episode$1', SubOrDub.DUB)).toEqual([
      { name: 'megaplay-vidstreaming', url: 'https://megaplay.example/stream/d1', label: 'Vidstreaming', isDub: true },
    ]);
    expect(await provider.fetchEpisodeServers('show$episode$1', SubOrDub.SUB)).toEqual([
      { name: 'megaplay-hd-1', url: 'https://megaplay.example/stream/s1', label: 'HD-1', isDub: false },
    ]);
  });

  it('lists every server of a list without language groups, without saying which is the dub', async () => {
    const provider = aniKoto('<div class="servers"><ul><li data-link-id="s1">HD 1</li><li data-link-id="s2">HD 2</li></ul></div>');
    const servers = await provider.fetchEpisodeServers('show$episode$1', SubOrDub.DUB);
    expect(servers.map((s) => s.name)).toEqual(['megaplay-hd-1', 'megaplay-hd-2']);
    expect(servers.map((s) => [s.label, s.isDub])).toEqual([
      ['HD 1', undefined],
      ['HD 2', undefined],
    ]);
  });
});

describe('ReAnime servers', () => {
  // Shaped like reanime.cz's answers on 2026-12-09: /api/v1/anime/<id> and /api/flix/<anilist>/<ep>.
  const ANIME = { anime_id: 'show', anilist_id: 154587, mal_id: 52991 };
  const FLIX = {
    success: true,
    servers: [
      { serverName: 'HD-1', dataLink: 'https://flixcloud.example/e/abc?v=1', dataType: 'sub' },
      { serverName: 'HD-1', dataLink: 'https://flixcloud.example/e/abc?v=1', dataType: 'dub' },
      { serverName: 'HD-2', dataLink: 'https://flixcloud.example/e/abc?v=2', dataType: 'sub' },
    ],
  };
  const reanime = () => {
    const get = jest.fn(async (url: string) => {
      if (url === 'https://reanime.cz/api/v1/anime/show') return { data: ANIME };
      if (url === 'https://reanime.cz/api/flix/154587/1?mal=52991') return { data: FLIX };
      throw new Error(`unexpected request ${url}`);
    });
    // A fresh module for each case: ReAnime keeps ids and server lists in module-level caches.
    let createReanime!: typeof CreateReanime;
    jest.isolateModules(() => {
      ({ createReanime } = require('../../src/providers/anime/reanime/create-reanime'));
    });
    return { get, provider: createReanime({ ...createProviderContext(), axios: { get } as any }) };
  };

  it("lists the flix API's servers for the audio asked for, by the anime's AniList and MAL ids", async () => {
    const { provider } = reanime();
    expect(await provider.fetchEpisodeServers('show/1', SubOrDub.SUB)).toEqual([
      { name: 'flixcloud-hd-1', url: 'https://flixcloud.example/e/abc?v=1', label: 'HD-1', isDub: false },
      { name: 'flixcloud-hd-2', url: 'https://flixcloud.example/e/abc?v=2', label: 'HD-2', isDub: false },
    ]);
  });

  it('asks FlixCloud for the dub with &a=1, as the site does', async () => {
    const { provider } = reanime();
    expect(await provider.fetchEpisodeServers('show/1', SubOrDub.DUB)).toEqual([
      { name: 'flixcloud-hd-1', url: 'https://flixcloud.example/e/abc?v=1&a=1', label: 'HD-1', isDub: true },
    ]);
  });

  it('looks the ids and the server list up once for servers, then the other audio', async () => {
    const { get, provider } = reanime();
    await provider.fetchEpisodeServers('show/1', SubOrDub.SUB);
    await provider.fetchEpisodeServers('show/1', SubOrDub.DUB);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('rejects an id that is not <anime id>/<episode number>', async () => {
    const { get, provider } = reanime();
    await expect(provider.fetchEpisodeServers('show', SubOrDub.SUB)).rejects.toThrow('Not an episode id');
    expect(get).not.toHaveBeenCalled();
  });
});

describe('MultiMovies servers', () => {
  it("labels each mirror with the name the site's embed helper gives its host", async () => {
    const get = jest.fn(async () => ({
      data: '<li id="player-option-1" data-post="7" data-nume="1" data-type="movie"></li>',
    }));
    const post = jest.fn(async (url: string) => {
      if (url.endsWith('/wp-admin/admin-ajax.php')) {
        return { data: { embed_url: '<iframe src="https://mirrors.example/embed/abc"></iframe>' } };
      }
      const paths = { ew: '/v/abc', sw: '/e/abc' };
      return {
        data: {
          mresult: Buffer.from(JSON.stringify(paths)).toString('base64'),
          siteUrls: { ew: 'https://earnvids.example', sw: 'https://streamhg.example' },
          siteFriendlyNames: { ew: 'EarnVids', sw: 'StreamHG' },
        },
      };
    });
    const provider = createMultiMovies({ ...createProviderContext(), axios: { get, post } as any });

    expect(await provider.fetchEpisodeServers('movies/film')).toEqual([
      { name: 'vidhide-earnvids', url: 'https://earnvids.example/v/abc', label: 'EarnVids' },
      { name: 'streamwish-streamhg', url: 'https://streamhg.example/e/abc', label: 'StreamHG' },
    ]);
  });
});

describe('VegaMovies servers', () => {
  const PAGE = 'https://hubcloud.example/drive/abc';
  const GOFILE_PAGE = 'https://gofile.io/d/abc';
  const GOFILE_FILE = 'https://store1.gofile.io/download/web/abc/film.mkv';
  const PIXELDRAIN = 'https://pixeldrain.example/api/file/x?download';

  const vegaMovies = () => {
    const hubCloud = jest.fn(async () => ({
      sources: [
        { url: PIXELDRAIN, server: 'Pixeldrain', quality: '1080p', isM3U8: false },
        { url: GOFILE_PAGE, server: 'Gofile', quality: '1080p', isM3U8: false, size: 5 },
      ],
      headers: { Referer: 'https://hubcloud.example' },
    }));
    const gofile = jest.fn(async () => ({ sources: [{ url: GOFILE_FILE, quality: 'auto', isM3U8: false }] }));
    const ctx = createProviderContext({
      extractors: { HubCloud: () => ({ extract: hubCloud }), Gofile: () => ({ extract: gofile }) },
    });
    return { provider: createVegaMovies(ctx), gofile };
  };

  it("names a HubCloud page's servers after it, labelled with their hosts, without reading the Gofile page", async () => {
    const { provider, gofile } = vegaMovies();
    expect(await provider.fetchEpisodeServers(PAGE)).toEqual([
      { name: 'hubcloud-pixeldrain', url: PIXELDRAIN, label: 'Pixeldrain' },
      { name: 'hubcloud-gofile', url: GOFILE_PAGE, label: 'Gofile' },
      { name: 'hubcloud', url: PAGE },
    ]);
    expect(gofile).not.toHaveBeenCalled();
  });

  it('reads Gofile pages with the Gofile extractor and lists the server asked for first', async () => {
    const { provider } = vegaMovies();
    const { sources, headers } = await provider.fetchEpisodeSources(PAGE, undefined, 'hubcloud-gofile');
    expect(sources).toEqual([
      { url: GOFILE_FILE, server: 'hubcloud-gofile', quality: '1080p', isM3U8: false, size: 5 },
      { url: PIXELDRAIN, server: 'hubcloud-pixeldrain', quality: '1080p', isM3U8: false },
    ]);
    expect(headers).toEqual({ Referer: 'https://hubcloud.example' });
  });
});

describe('MultiMovies search', () => {
  const BASE = 'https://multimovies.center';
  const result = (path: string) =>
    `<div class="result-item"><article><div class="thumbnail"><a href="${BASE}/${path}/"></a></div>` +
    `<div class="details"><div class="title"><a>${path}</a></div></div></article></div>`;
  const season = (n: number) =>
    `<div class="se-c"><span class="se-t">${n}</span><ul class="episodios"><li><div class="numerando">${n} - 1</div>` +
    `<div class="episodiotitle"><a href="${BASE}/episodes/show-${n}x1/">E1</a></div></li></ul></div>`;

  it("counts only series' seasons, and a page that fails leaves the count out", async () => {
    const get = jest.fn(async (url: string) => {
      if (url.includes('?s=')) {
        return { data: `<div class="search-page">${result('tvshows/good')}${result('tvshows/broken')}${result('movies/film')}</div>` };
      }
      if (url === `${BASE}/tvshows/good`) return { data: `<div id="seasons">${season(1)}${season(2)}</div>` };
      throw new Error(`unexpected request ${url}`);
    });
    const provider = createMultiMovies({ ...createProviderContext(), axios: { get } as any });

    const { results } = await provider.search('query');

    expect(results.map((r) => [r.id, r.seasons])).toEqual([
      ['tvshows/good', 2],
      ['tvshows/broken', undefined],
      ['movies/film', undefined],
    ]);
    expect(get.mock.calls.map(([url]) => url)).not.toContain(`${BASE}/movies/film`);
  });
});
