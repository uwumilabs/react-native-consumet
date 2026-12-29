import { readFileSync } from 'fs';
import { join } from 'path';
import { Cineverse } from '../../src/extractors/cineverse';
import { createExtractorContext } from '../../src/utils/create-extractor-context';

// Recorded responses (see each fixture's note), replayed offline.
const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures/cineverse', name), 'utf8');
const embedPage = fixture('embed-tv.html');
const vsembedPage = fixture('proxy-vsembed.html');
const master = fixture('master.txt');

const ORIGIN = 'https://rozgarlelo.modiplay.xyz';
const EMBED = `${ORIGIN}/embed/tmdb/tv?id=95479&s=1&e=1`;
const REFERER = 'https://m1.multimovies.living/';
const PROXY = `${ORIGIN}/proxy.php?p=vsembed&c=zgvpd&title=JUJUTSU+KAISEN+S01E01&site_ref=https%3A%2F%2Fm1.multimovies.living%2F&noredirect=1`;
const MASTER = 'https://s1.primequantdesk.cfd/vchx7x7g/play/sqtn7/master.txt';

/** A proxy page for another server: the active frame's URL with that server's `p` and `c`. */
const proxyFor = (platform: string, code: string) => {
  const url = new URL(PROXY);
  url.searchParams.set('p', platform);
  url.searchParams.set('c', code);
  return url.href;
};

/** Cineverse whose context axios answers from `routes` (by full URL) and fails anything else. */
const cineverse = (routes: Record<string, string | (() => never)>) => {
  const get = jest.fn(async (url: string, _config?: any) => {
    const route = routes[url];
    if (route === undefined) throw new Error(`unexpected request ${url}`);
    return { headers: {}, data: typeof route === 'function' ? route() : route };
  });
  return { extractor: Cineverse({ ...createExtractorContext(), axios: { get } as any }), get };
};

describe('Cineverse', () => {
  it("reads the stream its proxy resolved for the active server, with the host's referer and the subtitles", async () => {
    const { extractor, get } = cineverse({ [EMBED]: embedPage, [PROXY]: vsembedPage, [MASTER]: master });

    const source = await extractor.extract(EMBED, REFERER);

    // The master lists its audio (Hindi, English, Japanese) as separate renditions, so its video-only
    // variants are left out: the master alone, which the player picks quality and language from.
    expect(source.sources).toEqual([{ url: MASTER, isM3U8: true, quality: 'auto' }]);
    expect(source.headers).toEqual({ Referer: 'https://vsembed.com/', Origin: 'https://vsembed.com' });
    expect(source.embedURL).toBe(EMBED);
    // The host's own files, not the site's /api/sub_proxy.php in front of them.
    expect(source.subtitles).toEqual(
      [
        ['hi-forced', 'HI - Forced (2)'],
        ['en-forced', 'EN - Forced'],
        ['en', 'EN - English'],
        ['en-2', 'EN - SDH'],
        ['hi', 'HI - Hindi'],
      ].map(([file, lang]) => ({ url: `https://vsembed.com/img/vchx7x7g/sqtn7/sub/${file}.vtt`, lang }))
    );

    expect(get.mock.calls.map(([url, config]) => [url, config?.headers])).toEqual([
      [EMBED, { Referer: REFERER }],
      [PROXY, { Referer: EMBED }],
      [MASTER, source.headers],
    ]);
  });

  it('lists the qualities when the master carries its audio', async () => {
    const muxed = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=960642,RESOLUTION=1280x720\nindex-s720p.txt\n';
    const { extractor } = cineverse({ [EMBED]: embedPage, [PROXY]: vsembedPage, [MASTER]: muxed });

    const { sources } = await extractor.extract(EMBED);

    expect(sources).toEqual([
      { url: 'https://s1.primequantdesk.cfd/vchx7x7g/play/sqtn7/index-s720p.txt', isM3U8: true, quality: '720p' },
      { url: MASTER, isM3U8: true, quality: 'auto' },
    ]);
  });

  it('moves to the next listed server when the proxy resolves nothing for the active one, skipping StreamHG', async () => {
    const empty = vsembedPage.replace(/var (src|directSrc)="[^"]*";/g, 'var $1="";');
    const relayed = vsembedPage
      .replace(/var (src|directSrc)="[^"]*";/g, 'var $1="";')
      .replace(
        'var src="";',
        `var src="\\/stream_proxy.php?url=${encodeURIComponent('https://cdn.example/hls/master.m3u8')}&ref=${encodeURIComponent('https://multimoviesshg.com/e/hnt3g2oazoek')}&relay=1";`
      );
    const { extractor, get } = cineverse({
      [EMBED]: embedPage,
      [PROXY]: empty,
      [proxyFor('todayfiles', '0n443kcla5p')]: () => {
        throw new Error('Request failed with status code 502');
      },
      [proxyFor('vidara', 'cCK7PhD4iCoRA')]: relayed,
      'https://cdn.example/hls/master.m3u8': '#EXTM3U\n',
    });

    const source = await extractor.extract(EMBED);

    // The relay's query names the stream and the referer the relay sends upstream.
    expect(source.sources).toEqual([{ url: 'https://cdn.example/hls/master.m3u8', isM3U8: true, quality: 'auto' }]);
    expect(source.headers).toEqual({ Referer: 'https://multimoviesshg.com/', Origin: 'https://multimoviesshg.com' });
    expect(get.mock.calls.map(([url]) => new URL(url).searchParams.get('p'))).toEqual([
      null,
      'vsembed',
      'todayfiles',
      'vidara',
      null,
    ]);
  });

  it('fails with what each server answered when none gives a stream', async () => {
    const embedMode = vsembedPage.replace('window.CV_EMBED_MODE=false', 'window.CV_EMBED_MODE=true');
    const failing = () => {
      throw new Error('Request failed with status code 403');
    };
    const { extractor } = cineverse({
      [EMBED]: embedPage,
      [PROXY]: embedMode,
      [proxyFor('todayfiles', '0n443kcla5p')]: failing,
      [proxyFor('vidara', 'cCK7PhD4iCoRA')]: failing,
      [proxyFor('filesunny', 'c2yx')]: failing,
      [proxyFor('vidrift', '95479:tv:1:1')]: failing,
    });

    await expect(extractor.extract(EMBED)).rejects.toThrow(
      'Cineverse: no server gave a stream for https://rozgarlelo.modiplay.xyz/embed/tmdb/tv?id=95479&s=1&e=1 ' +
        '(vsembed: no stream; todayfiles: Request failed with status code 403; ' +
        'vidara: Request failed with status code 403; filesunny: Request failed with status code 403; ' +
        'vidrift: Request failed with status code 403)'
    );
  });

  it('fails when the embed page frames no player', async () => {
    const { extractor } = cineverse({ [EMBED]: '<html><body><p>Not found</p></body></html>' });

    await expect(extractor.extract(EMBED)).rejects.toThrow(`Cineverse: no player in ${EMBED}`);
  });
});
