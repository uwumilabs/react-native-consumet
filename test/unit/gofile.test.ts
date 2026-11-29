import { Gofile } from '../../src/extractors/gofile';
import { PolyURL } from '../../src/utils/url-polyfill';

// Stands in for gofile.io/js/wt.obf.js: its token says which of the app's globals the script saw.
const tokenScript = `
var seen = [typeof fetch, typeof XMLHttpRequest, typeof require, typeof process, typeof nativeModuleProxy].join(',');
var isWindow = [this === window, self === window, globalThis === window].join(',');
function generateWT(token) { return [token, seen, isWindow, navigator.language].join('|'); }
`;

describe('Gofile', () => {
  it("runs the site's token script without the app's globals", async () => {
    const get = jest.fn(async (url: string) => {
      if (url.endsWith('/wt.obf.js')) return { status: 200, data: tokenScript };
      return {
        status: 200,
        data: { status: 'ok', data: { type: 'folder', children: { a: { type: 'file', link: 'https://store1.gofile.io/download/web/a/film.mkv' } } } },
      };
    });
    const post = jest.fn(async () => ({ data: { data: { token: 'guest' } } }));
    const ctx: any = { axios: { get, post }, USER_AGENT: 'test-agent', PolyURL };

    const result = await Gofile(ctx).extract('https://gofile.io/d/abc');

    const contents = get.mock.calls.find(([url]) => url.includes('/contents/abc')) as any;
    expect(contents[1].headers['X-Website-Token']).toBe('guest|undefined,undefined,undefined,undefined,undefined|true,true,true|en-US');
    expect(result.sources[0]!.url).toBe('https://store1.gofile.io/download/web/a/film.mkv');
  });
});

describe('Gofile account token and token script', () => {
  // A fresh module per case: the token and the token script are kept at its top level.
  const freshGofile = (): typeof Gofile => {
    let fresh!: typeof Gofile;
    jest.isolateModules(() => {
      ({ Gofile: fresh } = require('../../src/extractors/gofile'));
    });
    return fresh;
  };
  const folder = { status: 'ok', data: { type: 'folder', children: { a: { type: 'file', link: 'https://store1.gofile.io/a.mkv' } } } };
  const deferred = <T>() => {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  };

  it('loads both at once, and throws the token error when both fail', async () => {
    const token = deferred<any>();
    const script = deferred<any>();
    const get = jest.fn((url: string) => (url.endsWith('/wt.obf.js') ? script.promise : Promise.resolve({ data: folder })));
    const post = jest.fn(() => token.promise);
    const extracting = freshGofile()({ axios: { get, post }, USER_AGENT: 'test-agent', PolyURL } as any).extract(
      'https://gofile.io/d/abc'
    );
    await Promise.resolve();

    expect([post.mock.calls.length, get.mock.calls.length]).toEqual([1, 1]);
    script.reject(new Error('script failed'));
    token.reject(new Error('token failed'));
    await expect(extracting).rejects.toThrow('token failed');
  });

  it('share loads between calls at once, and drop a rejected token only while it is the one kept', async () => {
    const tokens = ['first', 'second'];
    const post = jest.fn(async () => ({ data: { data: { token: tokens.shift() } } }));
    // The API answers in the order the test releases its requests.
    const answers: { token: string; answer: ReturnType<typeof deferred<any>> }[] = [];
    const get = jest.fn((url: string, config: any) => {
      if (url.endsWith('/wt.obf.js')) return Promise.resolve({ data: 'function generateWT(t) { return t; }' });
      const answer = deferred<any>();
      answers.push({ token: config.headers.Authorization, answer });
      return answer.promise;
    });
    const extractor = freshGofile()({ axios: { get, post }, USER_AGENT: 'test-agent', PolyURL } as any);
    const settle = (promise: Promise<unknown>) => promise.then(() => 'ok', (error: Error) => error.message);
    const flush = () => new Promise((resolve) => setImmediate(resolve));

    const a = settle(extractor.extract('https://gofile.io/d/a'));
    const b = settle(extractor.extract('https://gofile.io/d/b'));
    await flush();
    expect([post.mock.calls.length, get.mock.calls.filter(([url]) => url.endsWith('/wt.obf.js')).length]).toEqual([1, 1]);

    // a's token is rejected: it is dropped, and the next call gets another.
    answers[0]!.answer.resolve({ status: 401, data: { status: 'error-auth' } });
    expect(await a).toBe('[Gofile] API returned error-auth');
    const c = settle(extractor.extract('https://gofile.io/d/c'));
    await flush();
    // b, sent with the first token too, is rejected after c got the second: the second stays kept.
    answers[1]!.answer.resolve({ status: 401, data: { status: 'error-auth' } });
    answers[2]!.answer.resolve({ status: 200, data: folder });
    expect([await b, await c]).toEqual(['[Gofile] API returned error-auth', 'ok']);
    const d = settle(extractor.extract('https://gofile.io/d/d'));
    await flush();
    answers[3]!.answer.resolve({ status: 200, data: folder });

    expect(await d).toBe('ok');
    expect(post).toHaveBeenCalledTimes(2);
    expect(answers.map(({ token }) => token)).toEqual(['Bearer first', 'Bearer first', 'Bearer second', 'Bearer second']);
  });
});
