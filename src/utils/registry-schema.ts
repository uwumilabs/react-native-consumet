import type {
  ExtensionManifest,
  ExtensionRegistryData,
  ExtractorInfo,
  ProviderType,
  RegistryRepository,
} from '../models/extension-manifest';

// No runtime imports: the registry scripts (scripts/registry-paths.js) require the built file
// without installed packages.

/**
 * Version of the context this library gives extension code: the `ctx` helpers, the modules it can
 * `require` and the globals it runs with. Bump it when extension code may need something earlier
 * versions don't provide, and have the entries that need it declare `minContextVersion`.
 */
export const CONTEXT_VERSION = 1;

/**
 * Newest registry `schemaVersion` this library reads. Bump it only for changes older libraries
 * would misread (a field removed, renamed or changing meaning); new optional fields don't need it.
 */
export const REGISTRY_SCHEMA_VERSION = 1;

/** Registries without `schemaVersion` and entries without `minContextVersion` predate them: version 1. */
const DEFAULT_VERSION = 1;

export type RegistryErrorCode = 'INVALID_REGISTRY' | 'UNSUPPORTED_SCHEMA' | 'INCOMPATIBLE_ENTRY';

/**
 * Thrown when a registry is malformed, uses a newer schema than this library reads, or an entry
 * needs a newer extension context. `updateRequired` marks the cases a newer app version fixes.
 */
export class RegistryError extends Error {
  readonly code: RegistryErrorCode;
  /** Extension id or extractor name, when the error is about one entry */
  readonly id?: string;
  /** Every problem found, e.g. `extensions[1] (anikoto): factoryName must be a JavaScript identifier` */
  readonly issues: string[];
  /** Version the registry or entry needs: its `schemaVersion` or `minContextVersion` */
  readonly required?: number;
  /** Version this library supports: REGISTRY_SCHEMA_VERSION or CONTEXT_VERSION */
  readonly supported?: number;
  /** True when a newer version of the app would accept it, so the user should update */
  readonly updateRequired: boolean;

  constructor(
    code: RegistryErrorCode,
    message: string,
    details: { id?: string; issues?: string[]; required?: number; supported?: number } = {}
  ) {
    super(message);
    this.name = 'RegistryError';
    this.code = code;
    this.id = details.id;
    this.issues = details.issues ?? [message];
    this.required = details.required;
    this.supported = details.supported;
    this.updateRequired = code !== 'INVALID_REGISTRY';
    // Keep `instanceof RegistryError` working when compiled to ES5-style classes.
    Object.setPrototypeOf(this, RegistryError.prototype);
  }
}

type Entry = Record<string, unknown>;
type Rule = { required: boolean; check: (value: unknown) => boolean; expected: string };

/**
 * The two lists of a registry. `key` names an entry: names are case-insensitive, so lookups,
 * duplicate checks and published paths (`registry/<list>/<key>/<version>.js`) use it lowercased.
 * `factory` names the function the entry's code defines.
 */
export const REGISTRY_KINDS = {
  extensions: { key: 'id', factory: 'factoryName' },
  extractors: { key: 'name', factory: 'name' },
} as const;

export type RegistryKind = keyof typeof REGISTRY_KINDS;

/** Pattern of an entry key as published paths use it: its id or name, lowercased. */
export const REGISTRY_KEY_PATTERN = '[a-z0-9][a-z0-9-]*';

/** Pattern of an entry version: major.minor.patch, as published paths use it. */
export const REGISTRY_VERSION_PATTERN = '\\d+\\.\\d+\\.\\d+';

/** The lowercase key of a registry entry of `kind`, or undefined when its key field isn't a string. */
export function registryKey(kind: RegistryKind, entry: Entry): string | undefined {
  const value = entry[REGISTRY_KINDS[kind].key];
  return typeof value === 'string' ? value.toLowerCase() : undefined;
}

// Factory and extractor names are interpolated into generated code (same rule as assertValidIdentifier).
/** A plain JavaScript identifier, as factory and extractor names must be (they're interpolated into code). */
export const IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
// Ids and extractor names end up in cache keys and file paths, in this library and in apps.
const KEY_RE = new RegExp(`^${REGISTRY_KEY_PATTERN}$`);
const VERSION_RE = new RegExp(`^${REGISTRY_VERSION_PATTERN}$`);
const SHA256_RE = /^[a-f0-9]{64}$/;
const isKey = (v: unknown): v is string => typeof v === 'string' && KEY_RE.test(v.toLowerCase());
// Keyed by ProviderType, so adding a category to the type doesn't compile until it is listed here.
const CATEGORIES = Object.keys({
  'anime': true,
  'movies': true,
  'manga': true,
  'light-novels': true,
  'meta': true,
} satisfies Record<ProviderType, true>);

const isObject = (value: unknown): value is Entry =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isPositiveInteger = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1;

const rule = (expected: string, check: (value: unknown) => boolean) => ({
  required: { required: true, check, expected },
  optional: { required: false, check, expected },
});
const text = rule('a string', (v) => typeof v === 'string');
const nonEmpty = rule('a non-empty string', (v) => typeof v === 'string' && v.length > 0);
const flag = rule('a boolean', (v) => typeof v === 'boolean');
const strings = rule('an array of strings', (v) => Array.isArray(v) && v.every((s) => typeof s === 'string'));
const identifier = rule('a JavaScript identifier', (v) => typeof v === 'string' && IDENTIFIER_RE.test(v));
const id = rule('letters, digits or "-", starting with a letter or digit', isKey);
const extractorName = rule(
  'a JavaScript identifier of letters and digits',
  (v) => typeof v === 'string' && IDENTIFIER_RE.test(v) && isKey(v)
);
const version = rule('a version like 1.2.3', (v) => typeof v === 'string' && VERSION_RE.test(v));
const sha256 = rule('a lowercase hex SHA-256 digest', (v) => typeof v === 'string' && SHA256_RE.test(v));
const contextVersion = rule('a positive integer', isPositiveInteger);
const category = rule(`one of ${CATEGORIES.join(', ')}`, (v) => typeof v === 'string' && CATEGORIES.includes(v));
const author = rule('an object with a string name', (v) => isObject(v) && typeof v.name === 'string');

// The fields ExtensionManifest / ExtractorInfo declare. Display fields are only type-checked, so
// new values (e.g. a new `status`) don't invalidate a registry. Unknown fields are ignored.
const EXTENSION_RULES: Record<string, Rule> = {
  id: id.required,
  name: nonEmpty.required,
  description: text.required,
  version: version.required,
  minContextVersion: contextVersion.optional,
  author: author.required,
  category: category.required,
  main: nonEmpty.required,
  factoryName: identifier.required,
  sha256: sha256.optional,
  distFile: text.optional,
  baseUrl: text.required,
  logo: text.required,
  languages: strings.optional,
  nsfw: flag.optional,
  status: text.required,
  lastUpdated: text.required,
  extractors: strings.required,
  subbed: flag.optional,
  dubbed: flag.optional,
  isSourceEmbed: flag.optional,
  isSourceDirect: flag.optional,
  haveMultiServers: flag.optional,
  recommended: flag.optional,
};

const EXTRACTOR_RULES: Record<string, Rule> = {
  name: extractorName.required,
  aliases: strings.optional,
  version: version.required,
  minContextVersion: contextVersion.optional,
  main: nonEmpty.required,
  sha256: sha256.optional,
  distFile: text.optional,
};

const publicKeys = rule(
  'a non-empty array of 64-character hex ed25519 public keys',
  (v) => Array.isArray(v) && v.length > 0 && v.every((key) => typeof key === 'string' && /^[0-9a-f]{64}$/i.test(key))
);

const REPOSITORY_RULES: Record<string, Rule> = {
  name: nonEmpty.required,
  author: author.required,
  website: text.optional,
  publicKeys: publicKeys.required,
};

// An entry this library can't run is only checked for what's needed to find and refuse it (server
// names resolve through extractor aliases): it may use fields or values added after this version.
const INCOMPATIBLE_EXTENSION_RULES: Record<string, Rule> = { id: id.required };
const INCOMPATIBLE_EXTRACTOR_RULES: Record<string, Rule> = { name: nonEmpty.required, aliases: strings.optional };

const received = (value: unknown): string => {
  if (value === undefined) return 'missing';
  const json = JSON.stringify(value) ?? String(value);
  return `got ${json.length > 40 ? `${json.slice(0, 40)}…` : json}`;
};

/** Context version an entry needs: its `minContextVersion`, or 1 when it has none. */
const neededContextVersion = (entry: { minContextVersion?: unknown } | undefined): unknown =>
  entry?.minContextVersion === undefined ? DEFAULT_VERSION : entry.minContextVersion;

/**
 * Whether this library can run an entry: it needs no newer context than CONTEXT_VERSION.
 * Entries without `minContextVersion` need context 1. A malformed value is never compatible.
 */
export function isCompatibleEntry(entry: { minContextVersion?: unknown } | undefined): boolean {
  const needed = neededContextVersion(entry);
  return isPositiveInteger(needed) && needed <= CONTEXT_VERSION;
}

/**
 * Refuse an extension or extractor entry this library can't run. The managers call this before
 * fetching or executing code, including `execute*Code` with code the app cached itself.
 *
 * @throws RegistryError `INCOMPATIBLE_ENTRY` (with `updateRequired`) when the entry needs a newer
 *   context, or `INVALID_REGISTRY` when its `minContextVersion` isn't a positive integer
 */
export function assertCompatibleEntry(
  entry: { id?: string; name?: string; minContextVersion?: unknown } | undefined
): void {
  const label = entry?.id !== undefined ? 'Extension' : 'Extractor';
  const entryId = String(entry?.id ?? entry?.name);
  const needed = neededContextVersion(entry);

  if (!isPositiveInteger(needed)) {
    const issue = `${label} '${entryId}': minContextVersion must be a positive integer (${received(needed)})`;
    throw new RegistryError('INVALID_REGISTRY', issue, { id: entryId });
  }
  if (needed > CONTEXT_VERSION) {
    throw new RegistryError(
      'INCOMPATIBLE_ENTRY',
      `${label} '${entryId}' needs extension context ${needed}, but this app has ${CONTEXT_VERSION}. ` +
        'Update the app to use it.',
      { id: entryId, required: needed, supported: CONTEXT_VERSION }
    );
  }
}

function checkEntries(
  issues: string[],
  list: unknown,
  field: RegistryKind,
  rules: Record<string, Rule>,
  incompatibleRules: Record<string, Rule>
): void {
  if (!Array.isArray(list)) {
    issues.push(`${field}: must be an array (${received(list)})`);
    return;
  }

  const keyField = REGISTRY_KINDS[field].key;
  const seen = new Set<string>();
  list.forEach((entry, index) => {
    if (!isObject(entry)) {
      issues.push(`${field}[${index}]: must be an object (${received(entry)})`);
      return;
    }

    const key = entry[keyField];
    const where = typeof key === 'string' ? `${field}[${index}] (${key})` : `${field}[${index}]`;
    const needed = entry.minContextVersion;
    const applied = isPositiveInteger(needed) && needed > CONTEXT_VERSION ? incompatibleRules : rules;
    for (const [name, { required, check, expected }] of Object.entries(applied)) {
      const value = entry[name];
      if (value === undefined ? required : !check(value)) {
        issues.push(`${where}: ${name} must be ${expected} (${received(value)})`);
      }
    }

    // A second entry with the same lowercase key would shadow the first.
    const lowercase = registryKey(field, entry);
    if (lowercase !== undefined) {
      if (seen.has(lowercase)) issues.push(`${where}: duplicate ${keyField} '${key}'`);
      seen.add(lowercase);
    }
  });
}

/**
 * Check a registry (bundled, or downloaded as JSON) before the managers use it.
 * A missing `schemaVersion` reads as 1; fields not in the schema are ignored.
 *
 * @throws RegistryError `UNSUPPORTED_SCHEMA` (with `updateRequired`) when `schemaVersion` is newer
 *   than REGISTRY_SCHEMA_VERSION, or `INVALID_REGISTRY` listing every problem in `issues`
 */
export function validateRegistry(registry: unknown): ExtensionRegistryData & { schemaVersion: number } {
  if (!isObject(registry)) {
    const issue = `registry: must be an object with extensions and extractors (${received(registry)})`;
    throw new RegistryError('INVALID_REGISTRY', `Invalid extension registry: ${issue}`, { issues: [issue] });
  }

  const schemaVersion = registry.schemaVersion === undefined ? DEFAULT_VERSION : registry.schemaVersion;
  if (!isPositiveInteger(schemaVersion)) {
    const issue = `schemaVersion: must be a positive integer (${received(schemaVersion)})`;
    throw new RegistryError('INVALID_REGISTRY', `Invalid extension registry: ${issue}`, { issues: [issue] });
  }
  // Checked first: a newer schema may lay entries out in ways this version can't check.
  if (schemaVersion > REGISTRY_SCHEMA_VERSION) {
    throw new RegistryError(
      'UNSUPPORTED_SCHEMA',
      `Extension registry schemaVersion ${schemaVersion} is newer than this app reads ` +
        `(${REGISTRY_SCHEMA_VERSION}). Update the app to use this registry.`,
      { required: schemaVersion, supported: REGISTRY_SCHEMA_VERSION }
    );
  }

  const issues: string[] = [];
  const { repo } = registry;
  if (repo !== undefined) {
    if (!isObject(repo)) issues.push(`repo: must be an object (${received(repo)})`);
    else {
      for (const [name, { required, check, expected }] of Object.entries(REPOSITORY_RULES)) {
        const value = repo[name];
        if (value === undefined ? required : !check(value))
          issues.push(`repo: ${name} must be ${expected} (${received(value)})`);
      }
    }
  }
  checkEntries(issues, registry.extensions, 'extensions', EXTENSION_RULES, INCOMPATIBLE_EXTENSION_RULES);
  checkEntries(issues, registry.extractors, 'extractors', EXTRACTOR_RULES, INCOMPATIBLE_EXTRACTOR_RULES);
  if (issues.length) {
    const count = issues.length === 1 ? '1 problem' : `${issues.length} problems`;
    throw new RegistryError('INVALID_REGISTRY', `Invalid extension registry (${count}): ${issues.join('; ')}`, {
      issues,
    });
  }

  return {
    schemaVersion,
    ...(repo === undefined ? {} : { repo: repo as unknown as RegistryRepository }),
    extensions: registry.extensions as ExtensionManifest[],
    extractors: registry.extractors as ExtractorInfo[],
  };
}
