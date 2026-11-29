import { extensionEnums } from '../models/types';
import type { ExtractorContext, ProviderContext } from '../models';
import { MODELS_MODULE, UTILS_MODULE } from './runtime-modules';
import { assertValidIdentifier, verifyExtensionCode, type IntegrityOptions } from './extension-integrity';
import { IDENTIFIER_RE } from './registry-schema';
import { createExtensionFetch, fetchTextWithTimeout } from './fetch-with-timeout';

export type ExtensionKind = 'provider' | 'extractor';

/**
 * Builds the `require` extension code runs with. Only the modules passed in resolve; anything
 * else throws, so a bundle that depends on a file the runtime can't provide fails at load
 * instead of getting `{}` and losing features silently.
 */
export function createExtensionRequire(extensionId: string, modules: Record<string, unknown>) {
  return (specifier: string): any => {
    if (Object.prototype.hasOwnProperty.call(modules, specifier)) return modules[specifier];
    throw new Error(
      `Extension '${extensionId}' requires '${specifier}', which the extension runtime does not provide. ` +
        'Registry code must be a single-file bundle (yarn build).'
    );
  };
}

export type ExtensionFactory = (...args: any[]) => any;

const isIdentifier = (value: unknown): value is string => typeof value === 'string' && IDENTIFIER_RE.test(value);

/** The globals extension code runs with; each key becomes a local constant of that name. */
export type ExtensionGlobals = { exports: Record<string, any>; module: { exports: any } } & Record<string, unknown>;

const isProviderContext = (ctx: ExtractorContext | ProviderContext): ctx is ProviderContext => 'enums' in ctx;

/**
 * The globals and `require`-able modules registry code of `kind` runs with, built from the context it
 * gets. Extractor code also sees axios, cheerio's load, CryptoJS and the URL classes as globals;
 * provider code reaches them through `require` or its context.
 */
export function extensionGlobals(
  kind: ExtensionKind,
  id: string,
  ctx: ExtractorContext | ProviderContext
): ExtensionGlobals {
  const parsers = isProviderContext(ctx)
    ? { AnimeParser: ctx.AnimeParser, MovieParser: ctx.MovieParser, MangaParser: ctx.MangaParser }
    : {};
  const utils = isProviderContext(ctx)
    ? { createProviderContext: () => ctx, createExtractorContext: () => ctx }
    : { createExtractorContext: () => ctx };
  // The only modules registry code can require; anything else throws (EXT-5).
  const modules: Record<string, unknown> = {
    'cheerio': { load: ctx.load },
    'axios': ctx.axios,
    'crypto-js': ctx.CryptoJS,
    [MODELS_MODULE]: { ...parsers, ...extensionEnums },
    [UTILS_MODULE]: utils,
  };
  const globals: ExtensionGlobals = {
    exports: {},
    module: { exports: {} },
    require: createExtensionRequire(id, modules),
    console,
    Promise,
    Object,
    fetch: createExtensionFetch(ctx.axios),
  };
  if (kind === 'extractor') {
    Object.assign(globals, {
      axios: ctx.axios,
      load: ctx.load,
      CryptoJS: ctx.CryptoJS,
      URL: ctx.PolyURL,
      URLSearchParams: ctx.PolyURLSearchParams,
    });
  }
  return globals;
}

/** The functions an evaluation of extension code provides, by the name they were asked for. */
export type ExtensionFactories = Map<string, ExtensionFactory | undefined>;

/** Extension code wrapped in a function that runs it and returns its top-level `names`, in order. */
function parseExtensionCode(
  code: string,
  names: readonly string[],
  globals: ExtensionGlobals
): (context: ExtensionGlobals) => unknown[] {
  return new Function(
    'context',
    `
      ${Object.keys(globals)
        .map((key) => `const ${key} = context.${key};`)
        .join('\n      ')}

      ${code}

      return [${names.map((name) => `typeof ${name} !== 'undefined' ? ${name} : undefined`).join(', ')}];
      `
  ) as (context: ExtensionGlobals) => unknown[];
}

/**
 * Run single-file extension code once and return the functions it provides for `names`. For each
 * name: a top-level `function name`, `exports[name]`, `module.exports[name]`, or its default export;
 * undefined when it provides none. `names[0]` is the one the caller needs; the others are looked up
 * when the code also parses with them, and are missing from the result otherwise. Every name must
 * be a valid identifier (assertValidIdentifier).
 */
export function evaluateExtensionCode(
  code: string,
  names: readonly string[],
  globals: ExtensionGlobals,
  kind: ExtensionKind
): ExtensionFactories {
  const label = kind === 'provider' ? 'Provider' : 'Extractor';
  const parseError = (syntaxError: any) =>
    new Error(`Failed to parse ${kind} code: ${syntaxError.message}`, { cause: syntaxError });
  let captured = names;
  let run: (context: ExtensionGlobals) => unknown[];
  try {
    run = parseExtensionCode(code, captured, globals);
  } catch (syntaxError: any) {
    if (names.length <= 1) throw parseError(syntaxError);
    // A name that can't be referenced (a reserved word, say) must not fail the one asked for.
    captured = names.slice(0, 1);
    try {
      run = parseExtensionCode(code, captured, globals);
    } catch (singleError: any) {
      throw parseError(singleError);
    }
  }

  // The top-level declaration comes first: it always binds its own name, while bundle export
  // getters built without block scoping can point at another export on Hermes (see
  // scripts/hermes-safe-dist.js). Exports cover code without a top-level declaration, and the
  // default export (`export default`) is the last resort.
  let declared: unknown;
  try {
    declared = run(globals);
  } catch (execError: any) {
    throw new Error(`${label} code execution failed: ${execError?.message ?? execError}`, { cause: execError });
  }
  // Not the list when the code returns early on its own (a top-level `return`).
  const declaredAt = (index: number) => (Array.isArray(declared) ? declared[index] : undefined);
  const { exports, module } = globals;
  return new Map(
    captured.map((name, index): [string, ExtensionFactory | undefined] => [
      name,
      [declaredAt(index), exports[name], module.exports?.[name], exports.default, module.exports?.default].find(
        (candidate): candidate is ExtensionFactory => typeof candidate === 'function'
      ),
    ])
  );
}

/** Thrown when a registry entry's code can't be downloaded; `status` is the HTTP status, if any. */
export class RegistryFetchError extends Error {
  readonly kind: ExtensionKind;
  readonly url: string;
  readonly status?: number;

  constructor(kind: ExtensionKind, url: string, message: string, status?: number) {
    super(message);
    this.name = 'RegistryFetchError';
    this.kind = kind;
    this.url = url;
    this.status = status;
    Object.setPrototypeOf(this, RegistryFetchError.prototype);
  }
}

/** Download the code a registry entry's `main` points at. */
export async function fetchEntryCode(kind: ExtensionKind, main: string): Promise<string> {
  const what = kind === 'provider' ? 'extension' : 'extractor';
  let response: Awaited<ReturnType<typeof fetchTextWithTimeout>>;
  try {
    response = await fetchTextWithTimeout(main, {
      method: 'GET',
      headers: { 'Accept': 'text/plain, application/javascript, */*', 'User-Agent': 'react-native-consumet' },
    });
  } catch (error) {
    throw new RegistryFetchError(kind, main, `Failed to fetch ${what}: ${(error as Error)?.message ?? error}`);
  }
  if (!response.ok) {
    throw new RegistryFetchError(
      kind,
      main,
      `Failed to fetch ${what}: ${response.status} ${response.statusText}`,
      response.status
    );
  }
  return response.text;
}

/**
 * One evaluation of verified code with a sha256: the functions it provides by name, and the keys
 * compiled from it. Every key whose entry has that sha256 shares it, and so its top-level state.
 */
type SharedModule = { sha256: string; code: string; factories: ExtensionFactories; keys: Set<string> };

/** Compiled extension code, reused only for the same code and sha256 (one entry per key). */
type CompiledCode = { sha256: string; code: string; factory: ExtensionFactory; module?: SharedModule };

export interface CompileRequest {
  kind: ExtensionKind;
  /** Registry id of the entry, for errors */
  id: string;
  /** The function the code must provide; must be a plain identifier, as it's interpolated into the code */
  name: unknown;
  code: string;
  entry: { id?: string; name?: string; sha256?: string };
  globals: () => ExtensionGlobals;
  /**
   * The function names of other entries whose code has the same sha256, also looked up when the
   * code runs, so those entries get their function from the same run. Names that aren't plain
   * identifiers are skipped.
   */
  siblings?: () => readonly unknown[];
  /** Run the code without checking it against `entry.sha256`; such code is never cached or shared. */
  skipIntegrity?: boolean;
}

/** Whether a cache key belongs to the extension or extractor `id`: keys are `${id}` and `${id}|…`. */
const isKeyOf = (key: string, id: string) => key === id || key.startsWith(`${id}|`);
/** The id a cache key belongs to. */
const idOfKey = (key: string) => key.split('|')[0]!;

/**
 * Turns verified registry code into the function it provides. The same code verified against the
 * same hash runs from its compiled copy; unverified code is checked again on every call. Verified
 * code with a sha256 runs once per sha256: entries that share a bundle (same code, same hash) get
 * their functions from one run, so they share its top-level state.
 */
export class CompiledCodeCache {
  private compiled = new Map<string, CompiledCode>();
  // By sha256
  private modules = new Map<string, SharedModule>();

  constructor(private integrityOptions: IntegrityOptions = {}) {}

  /**
   * The function `name` for `key`, when this cache has it from code verified against `sha256` (not
   * empty): compiled for `key`, or provided by a run of code with that sha256 for another key.
   * Undefined otherwise, without running anything.
   */
  lookup(key: string, sha256: string | undefined, name: unknown): ExtensionFactory | undefined {
    if (!sha256) return undefined;
    const cached = this.compiled.get(key);
    if (cached?.sha256 === sha256) return cached.factory;
    const module = this.modules.get(sha256);
    const factory = typeof name === 'string' ? module?.factories.get(name) : undefined;
    if (!module || !factory) return undefined;
    this.remember(key, { sha256, code: module.code, factory, module });
    return factory;
  }

  compile(key: string, request: CompileRequest): ExtensionFactory {
    const { kind, id, name, code, entry, skipIntegrity } = request;
    assertValidIdentifier(name, kind === 'provider' ? 'factoryName' : 'extractor name', id);
    const label = kind === 'provider' ? 'extension' : 'extractor code';
    const notFound = () => new Error(`Factory function '${name}' not found in ${label}`);

    const sha256 = entry.sha256 ?? '';
    const cached = this.compiled.get(key);
    if (cached?.sha256 === sha256 && cached.code === code) return cached.factory;
    if (!skipIntegrity) verifyExtensionCode(code, entry, this.integrityOptions);

    // Only verified code with a hash is shared.
    const shareable = !skipIntegrity && sha256 !== '';
    const shared = shareable ? this.modules.get(sha256) : undefined;
    if (shared && shared.code === code && shared.factories.has(name)) {
      const factory = shared.factories.get(name);
      if (!factory) throw notFound();
      this.remember(key, { sha256, code, factory, module: shared });
      return factory;
    }

    const siblings = shareable ? (request.siblings?.() ?? []) : [];
    const names = [name, ...siblings.filter((sibling): sibling is string => isIdentifier(sibling) && sibling !== name)];
    const factories = evaluateExtensionCode(code, Array.from(new Set(names)), request.globals(), kind);
    const factory = factories.get(name);
    if (!factory) throw notFound();
    if (skipIntegrity) return factory;
    // When a shared run exists (one that lacks this name), this run stays this key's own.
    const module = shareable && !shared ? { sha256, code, factories, keys: new Set<string>() } : undefined;
    if (module) this.modules.set(sha256, module);
    this.remember(key, { sha256, code, factory, module });
    return factory;
  }

  /**
   * Forget the compiled code of one extension or extractor (keys `${id}` and `${id}|…`), the shared
   * runs it came from, and the compiled code of every other key that came from those runs. Returns
   * the ids of those other keys.
   */
  forget(id: string): string[] {
    const siblings = new Set<string>();
    for (const [key, { module }] of Array.from(this.compiled.entries())) {
      if (!isKeyOf(key, id) || !this.compiled.has(key)) continue;
      this.compiled.delete(key);
      if (!module) continue;
      if (this.modules.get(module.sha256) === module) this.modules.delete(module.sha256);
      for (const other of module.keys) {
        this.compiled.delete(other);
        if (!isKeyOf(other, id)) siblings.add(idOfKey(other));
      }
    }
    return Array.from(siblings);
  }

  /** Store the compiled code of `key`, moving it off the shared run it had before. */
  private remember(key: string, compiled: CompiledCode): void {
    const previous = this.compiled.get(key)?.module;
    if (previous && previous !== compiled.module) {
      previous.keys.delete(key);
      if (!previous.keys.size && this.modules.get(previous.sha256) === previous) this.modules.delete(previous.sha256);
    }
    this.compiled.set(key, compiled);
    compiled.module?.keys.add(key);
  }
}

/**
 * Share one load per key: concurrent callers get the same promise, later callers the result.
 * A failed load is forgotten, so the next call tries again.
 */
export function memoiseLoad<T>(cache: Map<string, Promise<T>>, key: string, load: () => Promise<T>): Promise<T> {
  const cached = cache.get(key);
  if (cached) return cached;
  const pending = load();
  cache.set(key, pending);
  pending.catch(() => {
    if (cache.get(key) === pending) cache.delete(key);
  });
  return pending;
}

/** Delete the entries of one extension or extractor: keys `${id}` and `${id}|…`. */
export function deleteEntriesOf(cache: Map<string, unknown>, id: string): void {
  for (const key of Array.from(cache.keys())) {
    if (isKeyOf(key, id)) cache.delete(key);
  }
}
