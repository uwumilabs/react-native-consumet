import { ProviderManager } from '../../src/utils/ProviderManager';
import { ExtractorManager } from '../../src/utils/ExtractorManager';
import { sha256Hex } from '../../src/utils/extension-integrity';
import { rejectionOf } from './helpers/errors';
import {
  countRuns,
  extensionEntry,
  extractorEntry,
  fetchesOf,
  registryOf,
  resetRuns,
  runsOf,
  serveFiles,
  type FetchSpy,
} from './helpers/registry';

// Entries whose code has the same sha256 (the three NetMirror catalogs share one bundle) run it
// once per manager, so they share its top-level state, such as a session cache.

/** One bundle, three catalogs, like NetMirror's: each factory names its catalog, and `unlock` is shared state. */
const SHARED_CODE = `${countRuns('shared')}
var unlocks = 0;
function create(catalog, ctx, baseUrl) {
  return {
    name: catalog,
    baseUrl: baseUrl,
    unlock: function () { unlocks += 1; return unlocks; },
    search: async () => ({ results: [] }),
    fetchMediaInfo: async () => ({}),
    fetchEpisodeSources: async () => ({ sources: [] }),
    fetchEpisodeServers: async () => [],
  };
}
function createNetflix(ctx, baseUrl) { return create('Netflix', ctx, baseUrl); }
function createPrime(ctx, baseUrl) { return create('Prime', ctx, baseUrl); }
function createDisney(ctx, baseUrl) { return create('Disney', ctx, baseUrl); }
exports.createNetflix = createNetflix;
exports.createPrime = createPrime;
exports.createDisney = createDisney;
`;
const SHARED_URL = 'https://registry.test/registry/extensions/netflix/1.0.0.js';

const catalog = (id: string, factoryName: string, code = SHARED_CODE) =>
  extensionEntry(code, { id, name: id, category: 'movies', factoryName, main: SHARED_URL });
const catalogs = () => [
  catalog('netflix', 'createNetflix'),
  catalog('prime', 'createPrime'),
  catalog('disney', 'createDisney'),
];

let fetch: FetchSpy;
beforeEach(() => {
  resetRuns();
  fetch = serveFiles({ [SHARED_URL]: SHARED_CODE });
});
afterEach(() => jest.restoreAllMocks());

describe('entries with the same sha256', () => {
  it('run the code once, each with its own factory, and download it once', async () => {
    const manager = new ProviderManager(registryOf(catalogs()));

    const netflix: any = await manager.loadExtension('netflix');
    const prime: any = await manager.loadExtension('prime');
    const disney: any = await manager.loadExtension('disney');

    expect([netflix.name, prime.name, disney.name]).toEqual(['Netflix', 'Prime', 'Disney']);
    expect(runsOf('shared')).toBe(1);
    expect(fetchesOf(fetch, SHARED_URL)).toBe(1);
  });

  it("share the code's top-level state", async () => {
    const manager = new ProviderManager(registryOf(catalogs()));
    const netflix: any = await manager.loadExtension('netflix');
    const prime: any = await manager.loadExtension('prime');

    expect(netflix.unlock()).toBe(1);
    expect(prime.unlock()).toBe(2);
  });

  it('share it through executeProviderCode too', async () => {
    const manager = new ProviderManager(registryOf(catalogs()));
    const [netflix, prime] = catalogs();

    await manager.executeProviderCode(SHARED_CODE, netflix);
    const run: any = await manager.executeProviderCode(SHARED_CODE, prime);
    const loaded: any = await manager.loadExtension('disney');

    expect([run.name, loaded.name]).toEqual(['Prime', 'Disney']);
    expect(runsOf('shared')).toBe(1);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('still check each call against its own sha256', async () => {
    const manager = new ProviderManager(registryOf(catalogs()));
    await manager.loadExtension('netflix');

    const error = await rejectionOf(manager.executeProviderCode(`${SHARED_CODE}\n// changed`, catalogs()[1]));

    expect((error as any).code).toBe('INTEGRITY_MISMATCH');
  });

  it('never share code run with skipIntegrity', async () => {
    const manager = new ProviderManager(registryOf(catalogs()));
    const [netflix, prime] = catalogs();

    await manager.executeProviderCode(SHARED_CODE, netflix, { skipIntegrity: true });
    await manager.executeProviderCode(SHARED_CODE, prime, { skipIntegrity: true });
    await manager.loadExtension('disney');

    expect(runsOf('shared')).toBe(3);
    expect(fetchesOf(fetch, SHARED_URL)).toBe(1);
  });

  it('keep the lookup order for each name: the top-level declaration, then the exports', async () => {
    // What Hermes did to esbuild's export getters: an export can point at another factory.
    const code = SHARED_CODE.replace(
      'exports.createPrime = createPrime;',
      'exports.createPrime = createNetflix; exports.createOnlyExported = createDisney;'
    );
    const manager = new ProviderManager(
      registryOf([catalog('netflix', 'createNetflix', code), catalog('prime', 'createPrime', code), catalog('other', 'createOnlyExported', code)])
    );
    fetch.mockImplementation(async () => ({ ok: true, status: 200, statusText: 'OK', text: async () => code }));

    const names = [];
    for (const id of ['netflix', 'prime', 'other']) names.push(((await manager.loadExtension(id)) as any).name);

    expect(names).toEqual(['Netflix', 'Prime', 'Disney']);
    expect(runsOf('shared')).toBe(1);
  });

  it('fail on a factory the code lacks with the same error, without breaking the others', async () => {
    const manager = new ProviderManager(registryOf([...catalogs(), catalog('apple', 'createApple')]));

    const netflix: any = await manager.loadExtension('netflix');
    const error = await rejectionOf(manager.loadExtension('apple'));
    const prime: any = await manager.loadExtension('prime');

    expect((error as Error).message).toBe(
      "Failed to execute provider code: Factory function 'createApple' not found in extension"
    );
    expect([netflix.name, prime.name]).toEqual(['Netflix', 'Prime']);
    expect(runsOf('shared')).toBe(1);
  });

  it("don't let a factory name that can't be referenced break the others", async () => {
    // `class` passes the identifier rule but can't be read as a variable.
    const manager = new ProviderManager(registryOf([...catalogs(), catalog('broken', 'class')]));

    const netflix: any = await manager.loadExtension('netflix');
    const error = await rejectionOf(manager.loadExtension('broken'));

    expect(netflix.name).toBe('Netflix');
    expect((error as Error).message).toMatch(/^Failed to execute provider code: Failed to parse provider code: /);
  });
});

describe('invalidate with entries that share code', () => {
  it('forgets the shared run and the other entries, so they all load and run again', async () => {
    const manager = new ProviderManager(registryOf(catalogs()));
    const netflix: any = await manager.loadExtension('netflix');
    const prime: any = await manager.loadExtension('prime');
    netflix.unlock();

    manager.invalidate('Prime');

    const reloaded: any = await manager.loadExtension('netflix');
    const reprimed: any = await manager.loadExtension('prime');
    expect(reloaded).not.toBe(netflix);
    expect(reprimed).not.toBe(prime);
    expect(reprimed.unlock()).toBe(1);
    expect(runsOf('shared')).toBe(2);
    expect(fetchesOf(fetch, SHARED_URL)).toBe(2);
  });

  it('leaves entries with other code alone', async () => {
    const otherCode = SHARED_CODE.replace('var unlocks = 0;', 'var unlocks = 100;');
    const other = extensionEntry(otherCode, {
      id: 'other',
      category: 'movies',
      factoryName: 'createNetflix',
      main: 'https://registry.test/other.js',
    });
    fetch = serveFiles({ [SHARED_URL]: SHARED_CODE, 'https://registry.test/other.js': otherCode });
    const manager = new ProviderManager(registryOf([...catalogs(), other]));
    const kept = await manager.loadExtension('other');
    await manager.loadExtension('netflix');

    manager.invalidate('netflix');

    expect(await manager.loadExtension('other')).toBe(kept);
    expect(sha256Hex(otherCode)).not.toBe(sha256Hex(SHARED_CODE));
  });
});

describe('extractors with the same sha256', () => {
  const code = `${countRuns('hosts')}
var calls = 0;
function host(name) { return function (ctx) { return { extract: async () => { calls += 1; return { name: name, calls: calls }; } }; }; }
var StreamA = host('a');
var StreamB = host('b');
`;
  const entries = () => [
    extractorEntry('StreamA', code, { main: 'https://registry.test/hosts.js' }),
    extractorEntry('StreamB', code, { main: 'https://registry.test/hosts.js' }),
  ];

  it('run the code once, each with its own function, and share its state', async () => {
    fetch = serveFiles({ 'https://registry.test/hosts.js': code });
    const manager = new ExtractorManager(registryOf([], entries()));

    const a = await manager.loadExtractor('StreamA');
    const b = await manager.loadExtractor('StreamB');

    await expect(a.extract(undefined as any)).resolves.toEqual({ name: 'a', calls: 1 });
    await expect(b.extract(undefined as any)).resolves.toEqual({ name: 'b', calls: 2 });
    expect(runsOf('hosts')).toBe(1);
    expect(fetchesOf(fetch, 'https://registry.test/hosts.js')).toBe(1);
  });

  it('are forgotten together', async () => {
    fetch = serveFiles({ 'https://registry.test/hosts.js': code });
    const manager = new ExtractorManager(registryOf([], entries()));
    const b = await manager.loadExtractor('StreamB');
    await manager.loadExtractor('StreamA');

    manager.invalidate('StreamA');

    expect(await manager.loadExtractor('StreamB')).not.toBe(b);
    expect(runsOf('hosts')).toBe(2);
  });
});
