import { AnimeParser } from '../../src/models';
import { ProviderManager } from '../../src/utils/ProviderManager';
import { ExtractorManager } from '../../src/utils/ExtractorManager';
import { sha256Hex } from '../../src/utils/extension-integrity';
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

// Code a manager has already verified against an entry's sha256 runs from its compiled copy: a
// load of that entry doesn't download it again (apps run cached code with execute*Code first).

const megaCloudCode = (version: string) =>
  extractorCode('MegaCloud', {
    before: countRuns('megacloud'),
    extract: `async () => ({ sources: [{ url: 'registry ${version}' }] })`,
  });
const probeCode = providerCode({
  before: countRuns('probe'),
  members: `
    play: (url) => ctx.extractors.MegaCloud().extract(url),
    built: baseUrl === 'https://broken.test' ? (() => { throw new Error('no such mirror'); })() : true,`,
});
const PROVIDER_URL = extensionUrl('probe');
const EXTRACTOR_URL = extractorUrl('MegaCloud');

const probe = (overrides: Record<string, unknown> = {}) => extensionEntry(probeCode, overrides);
const megaCloud = (overrides: Record<string, unknown> = {}) => extractorEntry('MegaCloud', megaCloudCode('1'), overrides);

let fetch: FetchSpy;
beforeEach(() => {
  resetRuns();
  fetch = serveFiles({ [PROVIDER_URL]: probeCode, [EXTRACTOR_URL]: megaCloudCode('1') });
});
afterEach(() => jest.restoreAllMocks());

describe('extractors the app already ran', () => {
  it("serves a provider's ctx.extractors.X without downloading X after executeExtractorCode", async () => {
    const providers = new ProviderManager(registryOf([probe()], [megaCloud()]));
    const extractors = providers.getExtractorManager();
    await extractors.executeExtractorCode(megaCloudCode('1'), megaCloud());
    const provider: any = await providers.executeProviderCode(probeCode, probe());

    await expect(provider.play('https://megacloud.test/e/1')).resolves.toEqual({ sources: [{ url: 'registry 1' }] });
    expect(fetchesOf(fetch, EXTRACTOR_URL)).toBe(0);
    expect(runsOf('megacloud')).toBe(1);
  });

  it('builds a new instance from the compiled factory, as a download would', async () => {
    const manager = new ExtractorManager(registryOf([], [megaCloud()]));
    const run = await manager.executeExtractorCode(megaCloudCode('1'), megaCloud());

    const loaded = await manager.loadExtractor('megacloud-hd-1');

    expect(loaded).not.toBe(run);
    expect(await manager.loadExtractor('MegaCloud')).toBe(loaded);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('downloads the registry version when the app ran another version', async () => {
    const manager = new ExtractorManager(registryOf([], [megaCloud()]));
    const newer = megaCloudCode('2');
    await manager.executeExtractorCode(newer, megaCloud({ version: '1.1.0', sha256: sha256Hex(newer) }));

    const loaded = await manager.loadExtractor('MegaCloud');

    await expect(loaded.extract(undefined as any)).resolves.toEqual({ sources: [{ url: 'registry 1' }] });
    expect(fetchesOf(fetch, EXTRACTOR_URL)).toBe(1);
  });

  it('downloads code that ran with skipIntegrity again', async () => {
    const manager = new ExtractorManager(registryOf([], [megaCloud()]));
    await manager.executeExtractorCode(megaCloudCode('1'), megaCloud(), { skipIntegrity: true });

    await manager.loadExtractor('MegaCloud');

    expect(fetchesOf(fetch, EXTRACTOR_URL)).toBe(1);
    expect(runsOf('megacloud')).toBe(2);
  });

  it('downloads unhashed code again (allowUnhashed)', async () => {
    const manager = new ExtractorManager(registryOf([], [megaCloud({ sha256: undefined })]), {}, { allowUnhashed: true });
    await manager.executeExtractorCode(megaCloudCode('1'), megaCloud({ sha256: undefined }));

    await manager.loadExtractor('MegaCloud');

    expect(fetchesOf(fetch, EXTRACTOR_URL)).toBe(1);
  });
});

describe('providers the app already ran', () => {
  it('loads an entry without downloading it after executeProviderCode ran its code', async () => {
    const manager = new ProviderManager(registryOf([probe()]));
    const run = await manager.executeProviderCode(probeCode, probe());

    const loaded: any = await manager.loadExtension('probe');

    expect(loaded).not.toBe(run);
    expect(loaded.baseUrl).toBe('https://probe.test');
    expect(Object.getPrototypeOf(loaded)).toBe(AnimeParser.prototype);
    expect(await manager.getAnimeProvider('Probe')).toBe(loaded);
    expect(fetch).not.toHaveBeenCalled();
    expect(runsOf('probe')).toBe(1);
  });

  it('downloads code that ran with skipIntegrity again', async () => {
    const manager = new ProviderManager(registryOf([probe()]));
    await manager.executeProviderCode(probeCode, probe(), { skipIntegrity: true });

    await manager.loadExtension('probe');

    expect(fetchesOf(fetch, PROVIDER_URL)).toBe(1);
    expect(runsOf('probe')).toBe(2);
  });

  it('keeps the error of a factory that throws', async () => {
    const manager = new ProviderManager(registryOf([probe()]));
    await manager.executeProviderCode(probeCode, probe());

    await expect(manager.loadExtension('probe', { baseUrl: 'https://broken.test' })).rejects.toThrow(
      'Failed to execute provider code: no such mirror'
    );
    expect(fetch).not.toHaveBeenCalled();
  });
});
