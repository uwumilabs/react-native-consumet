import { jest } from '@jest/globals';
import { nativeMethods } from '../../../src/NativeConsumet';

/**
 * A scripted website for provider flow tests: a fake `axios` and fake WebView requests that answer
 * from `routes`, settled in rounds. Every request made while the flow waits is one round; a request
 * made after an earlier one answered starts the next. `rounds` is therefore the flow's critical path
 * (how many round trips it waits for one after another), and `maxInFlight` its widest round.
 */

export type FakeMethod = 'GET' | 'POST' | 'HEAD' | 'WEBVIEW_GET' | 'WEBVIEW_POST';

export interface FakeRequest {
  method: FakeMethod;
  url: string;
  headers: Record<string, string>;
  body?: unknown;
  /** The round the request was made in (1 for the requests the flow starts with). */
  round: number;
}

export interface FakeReply {
  status?: number;
  /** A string (HTML, text) or a value axios would have parsed from JSON */
  data?: unknown;
  headers?: Record<string, string>;
  /** The final URL after redirects (axios `request.responseURL`, WebView `url`) */
  url?: string;
}

export interface Route {
  method?: FakeMethod | FakeMethod[];
  url: string | RegExp;
  reply: FakeReply | ((request: FakeRequest) => FakeReply);
}

export interface FakeSiteOptions {
  /** Requests it returns true for fail as a network error (no response), e.g. to compare errors. */
  fail?: (request: FakeRequest, index: number) => boolean;
  /** Settle each round's requests in an order shuffled with this seed, one at a time. */
  shuffleSeed?: number;
}

export interface Outcome<T> {
  value?: T;
  error?: unknown;
  rounds: number;
  maxInFlight: number;
}

type Pending = { request: FakeRequest; index: number; settle: () => void };

const AXIOS_METHODS = ['GET', 'POST', 'HEAD'] as const;

function seeded(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const lowerKeys = (headers: Record<string, unknown> = {}) =>
  Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), String(value)]));

export function fakeSite(routes: Route[], options: FakeSiteOptions = {}) {
  const log: FakeRequest[] = [];
  const unmatched: FakeRequest[] = [];
  let pending: Pending[] = [];
  let round = 1;

  const routeFor = (request: FakeRequest) =>
    routes.find((route) => {
      const methods = route.method ? ([] as FakeMethod[]).concat(route.method) : undefined;
      if (methods && !methods.includes(request.method)) return false;
      return typeof route.url === 'string' ? route.url === request.url : route.url.test(request.url);
    });

  const replyFor = (request: FakeRequest): FakeReply => {
    const route = routeFor(request);
    if (!route) {
      unmatched.push(request);
      return { status: 404, data: 'Not Found' };
    }
    return typeof route.reply === 'function' ? route.reply(request) : route.reply;
  };

  /** Queues a request; its promise settles when the driver ends the round it was made in. */
  const enqueue = <T>(request: Omit<FakeRequest, 'round'>, answer: (reply: FakeReply) => T): Promise<T> => {
    const entry: FakeRequest = { ...request, round };
    const index = log.push(entry) - 1;
    return new Promise<T>((resolve, reject) => {
      pending.push({
        request: entry,
        index,
        settle: () => {
          if (options.fail?.(entry, index)) {
            reject(Object.assign(new Error(`network error: ${entry.method} ${entry.url}`), { code: 'ERR_NETWORK' }));
            return;
          }
          try {
            resolve(answer(replyFor(entry)));
          } catch (error) {
            reject(error);
          }
        },
      });
    });
  };

  const axiosAnswer =
    (config: any) =>
    (reply: FakeReply): any => {
      const status = reply.status ?? 200;
      let data = reply.data;
      if (config?.responseType === 'text' && data !== undefined && typeof data !== 'string') data = JSON.stringify(data);
      const response = {
        data,
        status,
        statusText: status < 400 ? 'OK' : 'Error',
        headers: lowerKeys(reply.headers),
        config,
        request: { responseURL: reply.url ?? config.url },
      };
      const ok = config?.validateStatus ? config.validateStatus(status) : status >= 200 && status < 300;
      if (!ok) {
        throw Object.assign(new Error(`Request failed with status code ${status}`), { response, isAxiosError: true });
      }
      return response;
    };

  const request = (config: any): Promise<any> => {
    const method = String(config.method || 'GET').toUpperCase() as FakeMethod;
    let url: string = config.url;
    if (config.params) {
      const query = new URLSearchParams(config.params).toString();
      if (query) url += (url.includes('?') ? '&' : '?') + query;
    }
    return enqueue({ method, url, headers: lowerKeys(config.headers), body: config.data }, axiosAnswer({ ...config, url }));
  };

  const axios: any = (configOrUrl: any, config: any = {}) =>
    request(typeof configOrUrl === 'string' ? { ...config, url: configOrUrl } : configOrUrl);
  axios.request = request;
  for (const method of AXIOS_METHODS) {
    const name = method.toLowerCase();
    axios[name] =
      method === 'POST'
        ? (url: string, data?: unknown, config: any = {}) => request({ ...config, method, url, data })
        : (url: string, config: any = {}) => request({ ...config, method, url });
  }
  axios.defaults = { headers: { common: {} } };
  axios.interceptors = { request: { use: () => 0 }, response: { use: () => 0 } };

  jest.spyOn(nativeMethods, 'makeGetRequestWithWebView').mockImplementation((url, headers) =>
    enqueue({ method: 'WEBVIEW_GET', url, headers: lowerKeys(headers) }, (reply) => {
      if ((reply.status ?? 200) >= 400 && reply.data === undefined) {
        throw Object.assign(new Error(`WebView error ${reply.status}`), { code: 'WEBVIEW_ERROR' });
      }
      return { url: reply.url ?? url, html: String(reply.data ?? ''), cookies: '', status: 'success' };
    })
  );
  jest.spyOn(nativeMethods, 'makePostRequestWithWebView').mockImplementation((url, headers, body) =>
    enqueue({ method: 'WEBVIEW_POST', url, headers: lowerKeys(headers), body }, (reply) => ({
      url: reply.url ?? url,
      response: typeof reply.data === 'string' ? reply.data : JSON.stringify(reply.data ?? ''),
      cookies: '',
      status: 'success',
      contentType: typeof reply.data === 'string' ? 'text/html' : 'application/json',
    }))
  );

  const realImmediate: (fn: () => void) => void = jest.requireActual<typeof import('timers')>('timers').setImmediate;
  const tick = () => new Promise<void>((resolve) => realImmediate(resolve));

  /**
   * Runs `flow` to the end, settling its requests round by round. With `fakeTimers`, timers the flow
   * waits on (sleeps, polls) are advanced whenever no request is pending, so they cost no time.
   */
  async function drive<T>(flow: () => Promise<T>, { fakeTimers = false } = {}): Promise<Outcome<T>> {
    const shuffle = options.shuffleSeed === undefined ? undefined : seeded(options.shuffleSeed);
    let done = false;
    let value: T | undefined;
    let error: unknown;
    let rounds = 0;
    let maxInFlight = 0;
    let idle = 0;
    flow().then(
      (v) => {
        value = v;
        done = true;
      },
      (e) => {
        error = e;
        done = true;
      }
    );
    while (!done) {
      await tick();
      if (done) break;
      if (pending.length) {
        idle = 0;
        rounds++;
        maxInFlight = Math.max(maxInFlight, pending.length);
        const batch = pending;
        pending = [];
        round++;
        if (shuffle) {
          for (let i = batch.length - 1; i > 0; i--) {
            const j = Math.floor(shuffle() * (i + 1));
            [batch[i], batch[j]] = [batch[j]!, batch[i]!];
          }
          for (const entry of batch) {
            entry.settle();
            await tick();
          }
        } else {
          batch.forEach((entry) => entry.settle());
        }
        continue;
      }
      if (fakeTimers && jest.getTimerCount() > 0) {
        jest.advanceTimersToNextTimer();
        continue;
      }
      if (++idle > 1000) throw new Error('the flow neither settled nor made a request');
      if (!fakeTimers) await new Promise((resolve) => setTimeout(resolve, 1));
    }
    return { value, error, rounds, maxInFlight };
  }

  return {
    axios,
    log,
    unmatched,
    drive,
    /** Requests the flow made, as `METHOD url` lines, in order */
    requests: () => log.map((r) => `${r.method} ${r.url}`),
  };
}

export type FakeSite = ReturnType<typeof fakeSite>;
