import { ProviderManager } from '../../src/utils/ProviderManager';
import { ExtractorManager } from '../../src/utils/ExtractorManager';
import { defaultExtractors } from '../../src/utils/create-extractor-context';
import { sha256Hex } from '../../src/utils/extension-integrity';
import { rejectionOf } from './helpers/errors';
import {
  countRuns,
  extensionEntry,
  extensionUrl,
  extractorCode,
  extractorEntry,
  extractorUrl,
  fetchesOf,
  providerCode,
  registryOf,
  resetRuns,
  runsOf,
  serveFiles,
  type FetchSpy,
} from './helpers/registry';

// A provider's registry extractors start downloading when the provider loads, so its first
// ctx.extractors.X call doesn't wait for X's download.

const extractor = (name: string) =>
  extractorCode(name, { before: countRuns(name), extract: `async () => ({ sources: [{ url: 'registry ${name}' }] })` });
const probeCode = providerCode({ members: `play: (url) => ctx.extractors.MegaCloud().extract(url),` });
const PROVIDER_URL = extensionUrl('probe');
const MEGACLOUD_URL = extractorUrl('MegaCloud');
const KWIK_URL = extractorUrl('Kwik');

const probe = (overrides: Record<string, unknown> = {}) =>
  extensionEntry(probeCode, { extractors: ['MegaCloud', 'Kwik'], ...overrides });
const registry = (extensions = [probe()]) =>
  registryOf(extensions, [extractorEntry('MegaCloud', extractor('MegaCloud')), extractorEntry('Kwik', extractor('Kwik'))]);

let fetch: FetchSpy;
beforeEach(() => {
  resetRuns();
  fetch = serveFiles({ [PROVIDER_URL]: probeCode, [MEGACLOUD_URL]: extractor('MegaCloud'), [KWIK_URL]: extractor('Kwik') });
});
afterEach(() => jest.restoreAllMocks());

/** Lets every pending promise callback (and the served fetches) run. */
const settle = () => new Promise((resolve) => setImmediate(resolve));
const fetchedUrls = () => fetch.mock.calls.map(([url]) => String(url));

describe('loadExtension prefetches its extractors', () => {
  it("downloads the entry's extractors once, right after the provider's code", async () => {
    const manager = new ProviderManager(registry());

    await manager.loadExtension('probe');
    await manager.loadExtension('probe', { baseUrl: 'https://mirror.test' });
    await settle();

    expect(fetchedUrls()).toEqual([PROVIDER_URL, MEGACLOUD_URL, KWIK_URL]);
    expect([runsOf('MegaCloud'), runsOf('Kwik')]).toEqual([1, 1]);
  });

  it('shares the prefetched load with the first ctx.extractors call', async () => {
    let serve!: () => void;
    const served = new Promise<void>((resolve) => (serve = resolve));
    fetch.mockImplementation(async (url: any) => {
      if (String(url) === MEGACLOUD_URL) await served;
      const body = String(url) === MEGACLOUD_URL ? extractor('MegaCloud') : String(url) === KWIK_URL ? extractor('Kwik') : probeCode;
      return { ok: true, status: 200, statusText: 'OK', text: async () => body };
    });
    const manager = new ProviderManager(registry());
    const provider: any = await manager.loadExtension('probe');

    // The prefetch is still downloading MegaCloud.
    const played = provider.play('https://megacloud.test/e/1');
    serve();

    await expect(played).resolves.toEqual({ sources: [{ url: 'registry MegaCloud' }] });
    expect(fetchesOf(fetch, MEGACLOUD_URL)).toBe(1);
    expect(runsOf('MegaCloud')).toBe(1);
  });

  it('prefetches an extractor once per manager, for every provider that lists it', async () => {
    const otherCode = providerCode({ members: 'other: true,' });
    const other = extensionEntry(otherCode, { id: 'other', main: extensionUrl('other'), extractors: ['megacloud-hd-1'] });
    fetch.mockImplementation(async (url: any) => {
      const files: Record<string, string> = {
        [PROVIDER_URL]: probeCode,
        [extensionUrl('other')]: otherCode,
        [MEGACLOUD_URL]: extractor('MegaCloud'),
        [KWIK_URL]: extractor('Kwik'),
      };
      return { ok: true, status: 200, statusText: 'OK', text: async () => files[String(url)] };
    });
    const manager = new ProviderManager(registry([probe(), other]));

    await manager.loadExtension('probe');
    await manager.loadExtension('other');
    await settle();

    expect(fetchesOf(fetch, MEGACLOUD_URL)).toBe(1);
    expect(fetchesOf(fetch, KWIK_URL)).toBe(1);
  });

  it('does not change what loadExtension returns or throws', async () => {
    fetch.mockImplementation(async (url: any) =>
      String(url) === PROVIDER_URL
        ? { ok: false, status: 503, statusText: 'Unavailable', text: async () => '' }
        : { ok: true, status: 200, statusText: 'OK', text: async () => extractor('MegaCloud') }
    );
    const manager = new ProviderManager(registry());

    const error = await rejectionOf(manager.loadExtension('probe'));

    expect((error as Error).message).toBe('Failed to fetch extension: 503 Unavailable');
  });
});

describe('executeProviderCode prefetches its extractors', () => {
  it('starts the downloads once the provider is built', async () => {
    const manager = new ProviderManager(registry());

    await manager.executeProviderCode(probeCode, probe());
    await settle();

    expect(fetchedUrls()).toEqual([MEGACLOUD_URL, KWIK_URL]);
  });

  it('downloads nothing for code that fails its hash', async () => {
    const manager = new ProviderManager(registry());

    await rejectionOf(manager.executeProviderCode(probeCode, probe({ sha256: sha256Hex('other code') })));
    await settle();

    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('ExtractorManager.prefetch', () => {
  it('fails silently, without the bundled fallback, and the next load tries the registry again', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const bundled = jest.spyOn(defaultExtractors, 'MegaCloud');
    fetch.mockResolvedValueOnce({ ok: false, status: 503, statusText: 'Unavailable', text: async () => '' });
    const manager = new ExtractorManager(registry());

    manager.prefetch(['MegaCloud']);
    await settle();

    expect(warn).not.toHaveBeenCalled();
    expect(bundled).not.toHaveBeenCalled();
    const loaded = await manager.loadExtractor('MegaCloud');
    await expect(loaded.extract(undefined as any)).resolves.toEqual({ sources: [{ url: 'registry MegaCloud' }] });
    expect(fetchesOf(fetch, MEGACLOUD_URL)).toBe(2);
  });

  it('skips names the registry lacks and never throws', async () => {
    const manager = new ExtractorManager(registry());

    expect(() => manager.prefetch(['NoSuchHost', 42 as any, 'StreamWish'])).not.toThrow();
    expect(() => manager.prefetch(undefined as any)).not.toThrow();
    await settle();

    expect(fetch).not.toHaveBeenCalled();
  });

  it('prefetches again after invalidate', async () => {
    const manager = new ExtractorManager(registry());
    manager.prefetch(['MegaCloud']);
    await settle();

    manager.invalidate('MegaCloud');
    manager.prefetch(['MegaCloud']);
    await settle();

    expect(fetchesOf(fetch, MEGACLOUD_URL)).toBe(2);
    expect(runsOf('MegaCloud')).toBe(2);
  });
});
