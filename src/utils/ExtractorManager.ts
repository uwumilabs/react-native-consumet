import type { ExtractorContext, ExtractorFactory, IVideoExtractor } from '../models';
import type { BundledRegistry, ExtensionRegistryData, ExtractorInfo } from '../models/extension-manifest';
import { createExtractorContext, defaultExtractors, type ExtractorContextConfig } from './create-extractor-context';
import type { ExecuteCodeOptions, IntegrityOptions } from './extension-integrity';
import { CompiledCodeCache, deleteEntriesOf, extensionGlobals, fetchEntryCode, memoiseLoad } from './extension-modules';
import { assertCompatibleEntry, validateRegistry } from './registry-schema';

type LoadedExtractor = { factory: ExtractorFactory; instance: IVideoExtractor };

export class ExtractorManager {
  // Loads by `${extractor name}|${sha256}` (`|bundled` for extractors the registry lacks), see load
  private loads = new Map<string, Promise<LoadedExtractor>>();
  // Lowercased names of the extractors prefetch has started loading
  private prefetched = new Set<string>();
  private compiled: CompiledCodeCache;
  private registry = new Map<string, ExtractorInfo>();
  // Bundled extractors by lowercased name
  private bundled = new Map<string, ExtractorFactory>();
  private context: ExtractorContext;

  // Server name alias -> extractor name, from registry `aliases`
  private aliases = new Map<string, string>();

  /**
   * @throws RegistryError if the registry is invalid or uses a newer schema than this library reads
   */
  constructor(
    registry: ExtensionRegistryData | BundledRegistry,
    extractorConfig: ExtractorContextConfig = {},
    integrityOptions: IntegrityOptions = {}
  ) {
    const { extractors } = validateRegistry(registry);
    this.context = createExtractorContext(extractorConfig);
    this.compiled = new CompiledCodeCache(integrityOptions);
    for (const [name, factory] of Object.entries(defaultExtractors)) {
      this.bundled.set(name.toLowerCase(), factory as ExtractorFactory);
    }
    for (const extractor of extractors) {
      const name = extractor.name.toLowerCase();
      this.registry.set(name, { ...extractor });
      for (const alias of extractor.aliases ?? []) this.aliases.set(alias.toLowerCase(), name);
    }
  }

  /**
   * The registry entry for a server name or extractor name, case-insensitive: 'MegaCloud',
   * 'megacloud-hd-1', or one of the entry's registry aliases.
   */
  getExtractorMetadata(extractorId: string): ExtractorInfo | undefined {
    const lower = extractorId.toLowerCase();
    const exact = this.registry.get(this.aliases.get(lower) ?? lower);
    if (exact) return exact;
    const base = this.extractBaseExtractorName(extractorId);
    return base ? this.registry.get(base) : undefined;
  }

  /**
   * Resolve a server name to its extractor name, lowercased: the longest registry extractor name or
   * alias the server name starts with (bundled extractor names are a fallback). 'megacloud-hd-1' ->
   * 'megacloud', and 'newhost-hd-1' -> 'newhost' (or an alias's extractor) when the registry has NewHost.
   */
  public extractBaseExtractorName(serverName: string): string | null {
    const lowerName = serverName.toLowerCase();

    // Ordered so that on equal length a registry name beats an alias, and an alias beats a bundled name.
    const candidates: Array<[prefix: string, extractor: string]> = [
      ...Array.from(this.registry.keys(), (name): [string, string] => [name, name]),
      ...Array.from(this.aliases.entries()),
      ...Array.from(this.bundled.keys(), (name): [string, string] => [name, name]),
    ];

    let best: [string, string] | undefined;
    for (const candidate of candidates) {
      if (lowerName.startsWith(candidate[0]) && (!best || candidate[0].length > best[0].length)) {
        best = candidate;
      }
    }
    return best ? best[1] : null;
  }

  /**
   * An extractor for a server or extractor name, built with this manager's context: the registry
   * version, or the bundled one when the registry has none or its entry can't be used (it needs a
   * newer extension context, or its code fails to download or verify). Loads are shared by every
   * name the extractor serves ('megacloud-hd-1', 'MegaCloud').
   *
   * @throws RegistryError when the entry needs a newer extension context and nothing is bundled
   */
  async loadExtractor(extractorId: string): Promise<IVideoExtractor> {
    return (await this.load(extractorId)).instance;
  }

  /** The factory loadExtractor builds its instance with, to build an extractor with another context. */
  async loadExtractorFactory(extractorId: string): Promise<ExtractorFactory> {
    return (await this.load(extractorId)).factory;
  }

  /**
   * Start loading the registry versions of `extractorIds` (extractor or server names) in the
   * background, so the first loadExtractor of each shares a load already under way. Each extractor
   * is prefetched once per manager. Names the registry lacks are skipped, nothing falls back to the
   * bundled extractor, and failures are ignored: a failed load is forgotten as usual, so the next
   * loadExtractor tries the registry again. Never throws.
   */
  prefetch(extractorIds: readonly string[]): void {
    try {
      if (!Array.isArray(extractorIds)) return;
      for (const extractorId of extractorIds) {
        if (typeof extractorId !== 'string') continue;
        const metadata = this.getExtractorMetadata(extractorId);
        if (!metadata) continue;
        const name = metadata.name.toLowerCase();
        if (this.prefetched.has(name)) continue;
        this.prefetched.add(name);
        this.registryLoad(name, metadata).catch(() => {});
      }
    } catch {
      // A prefetch is only a head start.
    }
  }

  /**
   * Forget a loaded extractor and its compiled code, so the next load fetches and runs it again.
   * Takes the same names as loadExtractor ('megacloud-hd-1', 'MegaCloud'). Extractors whose code has
   * the same sha256 share one compiled copy, so forgetting one forgets the others' loads and
   * compiled code too.
   */
  invalidate(extractorId: string): void {
    const name = this.nameOf(extractorId);
    const forgotten = new Set([name, ...this.compiled.forget(name)]);
    const sha256 = this.registry.get(name)?.sha256;
    if (sha256) for (const sibling of this.siblingsOf(sha256)) forgotten.add(sibling.name.toLowerCase());
    for (const id of forgotten) {
      deleteEntriesOf(this.loads, id);
      this.compiled.forget(id);
      this.prefetched.delete(id);
    }
  }

  /**
   * Run registry code for an extractor and build it with this manager's context. The code must match
   * `metadata.sha256` unless `options.skipIntegrity` is set.
   *
   * @throws RegistryError before running anything if the entry needs a newer extension context
   * @throws IntegrityError before running anything if the hash or extractor name is invalid
   */
  public async executeExtractorCode(
    code: string,
    metadata: ExtractorInfo,
    options: ExecuteCodeOptions = {}
  ): Promise<IVideoExtractor> {
    return this.compileExtractor(code, metadata, options)(this.context);
  }

  private nameOf(extractorId: string): string {
    return (
      this.getExtractorMetadata(extractorId)?.name ??
      this.extractBaseExtractorName(extractorId) ??
      extractorId
    ).toLowerCase();
  }

  private load(extractorId: string): Promise<LoadedExtractor> {
    const metadata = this.getExtractorMetadata(extractorId);
    const name = this.nameOf(extractorId);
    const bundled = this.bundled.get(name);
    if (!metadata) {
      if (!bundled) throw new Error(`Extractor '${extractorId}' not found in registry or static extractors`);
      return memoiseLoad(this.loads, `${name}|bundled`, async () => this.loaded(bundled));
    }
    return this.registryLoad(name, metadata).catch((error) => {
      if (!bundled) throw error;
      console.warn(`Extractor '${metadata.name}' from the registry failed; using the bundled one:`, error);
      return this.loaded(bundled);
    });
  }

  /**
   * The registry version of the extractor `name` (lowercased), loaded once per sha256. A version
   * that needs a newer extension context is refused before it's downloaded, and code this manager
   * already verified against the entry's sha256 (executeExtractorCode with the same code, say) isn't
   * downloaded again. A failed load isn't cached (memoiseLoad forgets it), so a network blip doesn't
   * pin the bundled version: the next load tries the registry again.
   */
  private registryLoad(name: string, metadata: ExtractorInfo): Promise<LoadedExtractor> {
    return memoiseLoad(this.loads, `${name}|${metadata.sha256 ?? ''}`, async () => {
      assertCompatibleEntry(metadata);
      const compiled = this.compiled.lookup(name, metadata.sha256, metadata.name);
      return this.loaded(compiled ?? this.compileExtractor(await fetchEntryCode('extractor', metadata.main), metadata));
    });
  }

  /** The registry extractors whose code has this sha256. */
  private siblingsOf(sha256: string): ExtractorInfo[] {
    return Array.from(this.registry.values()).filter((extractor) => extractor.sha256 === sha256);
  }

  private loaded(factory: ExtractorFactory): LoadedExtractor {
    return { factory, instance: factory(this.context) };
  }

  private compileExtractor(code: string, metadata: ExtractorInfo, options: ExecuteCodeOptions = {}): ExtractorFactory {
    assertCompatibleEntry(metadata);
    const id = String(metadata?.name);
    return this.compiled.compile(id.toLowerCase(), {
      kind: 'extractor',
      id,
      name: metadata?.name,
      code,
      entry: metadata,
      globals: () => extensionGlobals('extractor', id, this.context),
      siblings: () => (metadata?.sha256 ? this.siblingsOf(metadata.sha256).map((extractor) => extractor.name) : []),
      skipIntegrity: options.skipIntegrity,
    }) as ExtractorFactory;
  }
}

// Hosts providers name servers after that aren't extractors (`fastdl`, `netmirror-netflix`).
const HOST_NAMES = ['FastDL', 'FilePress', 'NetMirror'];
// Read per call: the root entry adds the bundled extractors after this module loads
const displayName = (prefix: string): string | undefined =>
  [...Object.keys(defaultExtractors), ...HOST_NAMES].find((name) => name.toLowerCase() === prefix.toLowerCase());
const ACRONYMS = new Set(['hd', 'sd', 'fhd', 'uhd', 'hq', 'cf']);

const capitalize = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** The label part of a server name, readable: `hd-1` -> `HD-1`, `cf-storage` -> `CF Storage`. */
function labelFromSlug(slug: string): string {
  const words = slug.toLowerCase().split('-').filter(Boolean);
  return words
    .map((word, index) => {
      const shown = ACRONYMS.has(word) || /^\d+k$/.test(word) ? word.toUpperCase() : capitalize(word);
      if (index === 0) return shown;
      return ACRONYMS.has(words[index - 1]!) && /^\d+$/.test(word) ? `-${shown}` : ` ${shown}`;
    })
    .join('');
}

/**
 * A server's name for people: its extractor or host, then the site's `label` for it when the
 * provider gives one (IEpisodeServer `label`), else the rest of `name` made readable.
 * `('megaplay-hd-1', 'HD-1')` -> `MegaPlay · HD-1`, `('kwik-subsplease-1080', 'SubsPlease · 1080p')`
 * -> `Kwik · SubsPlease · 1080p`, `('hubcloud-cf-storage')` -> `HubCloud · CF Storage`.
 */
export function serverDisplayName(name: string, label?: string): string {
  const [prefix = '', ...rest] = String(name ?? '')
    .trim()
    .split('-');
  const host = displayName(prefix) ?? capitalize(prefix);
  const shownLabel =
    (typeof label === 'string' ? label.replace(/\s+/g, ' ').trim() : '') || labelFromSlug(rest.join('-'));
  if (!host) return shownLabel;
  return shownLabel && shownLabel.toLowerCase() !== host.toLowerCase() ? `${host} · ${shownLabel}` : host;
}
