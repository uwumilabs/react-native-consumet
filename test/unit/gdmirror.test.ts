import { readFileSync } from 'fs';
import { join } from 'path';
import { GdMirror } from '../../src/extractors/gdmirror';
import { createExtractorContext } from '../../src/utils/create-extractor-context';

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures/gdmirror', name), 'utf8');
/** The recorded answer of a JSON fixture. */
const body = (name: string) => JSON.parse(fixture(name)).body;

const KEY = 'e11a7debaaa4f5d25b671706ffe4d2acb56efbd4';
const TV_EMBED = `https://streams.theneozen.com/embed/tv/95479/1/1?key=${KEY}`;
const MOVIE_EMBED = `https://streams.theneozen.com/embed/movie/tt14331144?key=${KEY}`;
const SERIES_API = `https://streams.theneozen.com/myseriesapi?tmdbid=95479&season=1&epname=1&key=${KEY}`;
const HELPER = 'https://pro.theneozen.com/embedhelper2.php';
const EARNVIDS_PAGE = fixture('earnvids-15tca2110ijs.html');
const MASTER =
  'https://2zo6SB3mYz7fApC.acek-cdn.com/hls2/01/07744/60eqvk57ltyy_,l,n,h,.urlset/master.m3u8?t=3wNh-wprVplllOfgTSqbmSZfJJ6arsNyTr-tYUnWfxI&s=1797248486&e=129600&f=38751803&srv=yBYPq7qTAXaZkdT2&i=0.4&sp=500&p1=yBYPq7qTAXaZkdT2&p2=yBYPq7qTAXaZkdT2&asn=00000';

/**
 * A site that answers GET `url` with `pages[url]` and the helper's POST with `helpers[sid]`; any
 * other request fails, as the network would in a unit test.
 */
function site(pages: Record<string, unknown>, helpers: Record<string, unknown>) {
  const get = jest.fn(async (url: string, _config?: any) => {
    if (url in pages) return { data: pages[url] };
    if (url.includes('acek-cdn.com/') && url.includes('master.m3u8')) return { data: fixture('earnvids-master.m3u8') };
    throw Object.assign(new Error(`unexpected GET ${url}`), { response: { status: 404 } });
  });
  const post = jest.fn(async (url: string, data: string, _config?: any) => {
    const sid = new URLSearchParams(data).get('sid') ?? '';
    if (url === HELPER && sid in helpers) return { data: helpers[sid] };
    throw Object.assign(new Error(`unexpected POST ${url} ${data}`), { response: { status: 404 } });
  });
  return { get, post, ctx: createExtractorContext({ axios: { get, post } as any }) };
}

const episodeSite = (earnvids: Record<string, string>) =>
  site(
    {
      [SERIES_API]: body('series-95479-1-1.json'),
      [TV_EMBED]: fixture('embed-tv-95479-1-1.html'),
      'https://morencius.com/v/15tca2110ijs': earnvids.qdisvl7,
      'https://morencius.com/v/52x28ai7sy75': earnvids.ggdu99z,
    },
    { qdisvl7: body('helper-qdisvl7.json'), ggdu99z: body('helper-ggdu99z.json') }
  );

describe('GdMirror', () => {
  it("plays each of an episode's files through its EarnVids mirror, labelled by resolution and release", async () => {
    // Both files' mirrors answer with the recorded EarnVids page.
    const { get, post, ctx } = episodeSite({ qdisvl7: EARNVIDS_PAGE, ggdu99z: EARNVIDS_PAGE });

    const source = await GdMirror(ctx).extract(TV_EMBED, 'https://m1.multimovies.living/');

    // One master per file: the files list their audio languages as separate renditions.
    expect(source.sources).toEqual([
      { url: MASTER, isM3U8: true, quality: '1080p AMZN WEB-DL', server: 'earnvids', size: 352405422 },
      { url: MASTER, isM3U8: true, quality: '1080p BDRip x265', server: 'earnvids', size: 327575142 },
    ]);
    expect(source.headers).toEqual({ Referer: 'https://morencius.com/' });
    expect(source.embedURL).toBe(TV_EMBED);
    // The player's caption tracks, once although both files list them; unlabelled ones by language code.
    expect(source.subtitles).toHaveLength(13);
    expect(source.subtitles).toContainEqual({
      lang: 'English',
      url: 'https://yBYPq7qTAXaZkdT2.acek-cdn.com/vtt/01/07744/15tca2110ijs_eng.vtt',
    });
    expect(source.subtitles).toContainEqual({
      lang: 'deu',
      url: 'https://yBYPq7qTAXaZkdT2.acek-cdn.com/vtt/01/07744/15tca2110ijs_deu.vtt',
    });

    // The API answers only with its embed as the Referer; the embed page gets the site's.
    expect(get).toHaveBeenCalledWith(SERIES_API, expect.objectContaining({ headers: expect.objectContaining({ Referer: TV_EMBED }) }));
    expect(get).toHaveBeenCalledWith(TV_EMBED, { headers: { Referer: 'https://m1.multimovies.living/' } });
    expect(post.mock.calls.map(([url, data]) => [url, new URLSearchParams(data).get('sid')])).toEqual([
      [HELPER, 'qdisvl7'],
      [HELPER, 'ggdu99z'],
    ]);
    expect(new URLSearchParams(post.mock.calls[0]![1]).get('currentDomain')).toBe(
      '["streams.theneozen.com","pro.theneozen.com"]'
    );
    // StreamHG's segments are PNG-wrapped, so its mirror is never read.
    expect(get.mock.calls.some(([url]) => url.includes('hanerix.com'))).toBe(false);
  });

  it('leaves out a file whose mirror was deleted', async () => {
    const { ctx } = episodeSite({ qdisvl7: EARNVIDS_PAGE, ggdu99z: fixture('earnvids-deleted.html') });

    const source = await GdMirror(ctx).extract(TV_EMBED);

    expect(source.sources.map((video) => video.quality)).toEqual(['1080p AMZN WEB-DL']);
  });

  it('throws the first file\'s error when no file plays', async () => {
    const deleted = fixture('earnvids-deleted.html');
    const { ctx } = episodeSite({ qdisvl7: deleted, ggdu99z: deleted });

    await expect(GdMirror(ctx).extract(TV_EMBED)).rejects.toMatchObject({
      message: 'GdMirror: qdisvl7 did not play',
      cause: expect.objectContaining({ message: 'VidHide: the file was deleted' }),
    });
  });

  it("reads a movie's files by its IMDb id", async () => {
    const api = `https://streams.theneozen.com/mymovieapi?imdbid=tt14331144&key=${KEY}`;
    const { ctx } = site(
      { [api]: body('movie-tt14331144.json'), 'https://morencius.com/v/vf8625bsp515': EARNVIDS_PAGE },
      { wmaa2h9: body('helper-wmaa2h9.json') }
    );

    const source = await GdMirror(ctx).extract(MOVIE_EMBED);

    // The embed page wasn't served, so the helper is on the default player host.
    expect(source.sources).toEqual([
      { url: MASTER, isM3U8: true, quality: '1080p', server: 'earnvids', size: 2437393940 },
    ]);
  });

  it('posts to the player host the embed page names', async () => {
    const page = fixture('embed-tv-95479-1-1.html').replace('https://pro.theneozen.com', 'https://pro.example.test');
    const { post, ctx } = site({ [SERIES_API]: body('series-95479-1-1.json'), [TV_EMBED]: page }, {});

    await expect(GdMirror(ctx).extract(TV_EMBED)).rejects.toThrow();
    expect(post.mock.calls[0]![0]).toBe('https://pro.example.test/embedhelper2.php');
  });

  it("plays one file from its player URL, without the embed's API", async () => {
    const { get, ctx } = site(
      { 'https://morencius.com/v/15tca2110ijs': EARNVIDS_PAGE },
      { qdisvl7: body('helper-qdisvl7.json') }
    );

    const source = await GdMirror(ctx).extract('https://pro.theneozen.com/evid/qdisvl7');

    expect(source.sources).toEqual([{ url: MASTER, isM3U8: true, quality: 'auto', server: 'earnvids' }]);
    expect(get.mock.calls.some(([url]) => url.includes('streams.theneozen.com'))).toBe(false);
  });

  it('runs the mirror through the context’s extractors when a provider passes them', async () => {
    const extract = jest.fn(async () => ({ sources: [{ url: 'https://cdn.test/master.m3u8', isM3U8: true, quality: 'auto' }] }));
    const VidHide = jest.fn(() => ({ extract }));
    const { ctx } = site({}, { qdisvl7: body('helper-qdisvl7.json') });

    const source = await GdMirror({ ...ctx, extractors: { VidHide } } as any).extract(
      'https://pro.theneozen.com/evid/qdisvl7'
    );

    expect(extract).toHaveBeenCalledWith('https://morencius.com/v/15tca2110ijs', 'https://pro.theneozen.com/');
    expect(source.sources).toEqual([
      { url: 'https://cdn.test/master.m3u8', isM3U8: true, quality: 'auto', server: 'earnvids' },
    ]);
  });

  it('reports an episode the API has no files for as not found', async () => {
    const embed = `https://streams.theneozen.com/embed/tv/95479/1/99?key=${KEY}`;
    const api = `https://streams.theneozen.com/myseriesapi?tmdbid=95479&season=1&epname=99&key=${KEY}`;
    const { post, ctx } = site({ [api]: body('series-95479-1-99.json') }, {});

    await expect(GdMirror(ctx).extract(embed)).rejects.toMatchObject({
      name: 'ProviderError',
      kind: 'not-found',
      message: `GdMirror: no files for ${embed} (Invalid ID or no results found)`,
    });
    expect(post).not.toHaveBeenCalled();
  });

  it('reports a request the API refuses as blocked', async () => {
    const { ctx } = site({ [SERIES_API]: body('series-no-referer.json') }, {});

    await expect(GdMirror(ctx).extract(TV_EMBED)).rejects.toMatchObject({
      kind: 'blocked',
      message: 'GdMirror: the API refused the request (Invalid dg)',
    });
  });

  it('names the hosts when a file has no mirror it can play', async () => {
    const helper = body('helper-qdisvl7.json');
    delete helper.sources.flls;
    const { ctx } = site({}, { qdisvl7: helper });

    await expect(GdMirror(ctx).extract('https://pro.theneozen.com/evid/qdisvl7')).rejects.toMatchObject({
      kind: 'not-found',
      message: 'GdMirror: no supported mirror for qdisvl7 (hosts: streamhg)',
    });
  });

  it('rejects a URL that is neither an embed nor a player', async () => {
    const { ctx } = site({}, {});

    await expect(GdMirror(ctx).extract('https://streams.theneozen.com/embed/tv/95479?key=1')).rejects.toThrow(
      'GdMirror: not a GD mirror embed URL'
    );
  });
});
