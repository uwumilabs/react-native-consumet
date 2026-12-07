import { ed25519 } from '@noble/curves/ed25519';
import type { ExtensionRegistryData, RegistryRepository } from '../models/extension-manifest';
import signingKeys from '../registry-signing-keys.json';
import { RegistryError, validateRegistry } from './registry-schema';
import { parseSignatureLines, publicKeyHex } from './registry-signature-format';
import { utf8Encode } from './utf8';

/**
 * Signatures for a downloaded extension registry (REG-6).
 *
 * The registry an app downloads (src/extension-registry.json on main) holds the code URLs and the
 * hashes that check the code, so its hashes alone can't catch a malicious change to it. CI signs
 * the file's exact bytes with ed25519 and publishes the signature next to it, at the registry URL
 * plus `.sig` (src/extension-registry.json.sig). Apps check that signature against the public keys
 * bundled in this library before parsing the registry.
 *
 * Signature file: one to MAX_REGISTRY_SIGNATURES lines, each a 128-character hex ed25519
 * signature of the registry bytes. Several lines let CI sign with an old and a new key while a
 * key rotation rolls out. The registry verifies when any line verifies under any trusted key.
 *
 * Pure JS (noble-curves, no Buffer, crypto or TextEncoder), so it runs on Hermes.
 */

export type RegistrySignatureErrorCode =
  /** No trusted public key: this build can't verify a downloaded registry */
  | 'NO_SIGNING_KEYS'
  /** A trusted key isn't a 64-character hex ed25519 public key */
  | 'INVALID_SIGNING_KEY'
  /** The signature file isn't 1 to MAX_REGISTRY_SIGNATURES lines of 128-character hex */
  | 'MALFORMED_SIGNATURE'
  /** No signature verifies: the registry changed after signing, or a key this app doesn't trust signed it */
  | 'SIGNATURE_MISMATCH'
  /** A registry added as a repository names no signing keys (`repo.publicKeys`) */
  | 'NO_REPOSITORY_KEYS'
  /** A repository's registry is signed only by keys the app hasn't pinned, though it verifies under its own */
  | 'KEY_CHANGED';

/** Thrown when a downloaded registry can't be verified. Never means the registry is usable. */
export class RegistrySignatureError extends Error {
  readonly code: RegistrySignatureErrorCode;

  constructor(code: RegistrySignatureErrorCode, message: string) {
    super(message);
    this.name = 'RegistrySignatureError';
    this.code = code;
    // Keep `instanceof RegistrySignatureError` working when compiled to ES5-style classes.
    Object.setPrototypeOf(this, RegistrySignatureError.prototype);
  }
}

/**
 * Public keys trusted to sign a downloaded registry, as lowercase hex: the `publicKey` of each
 * entry in src/registry-signing-keys.json. `yarn registry:keygen` adds a key there and prints its
 * private key once, for the CI secret that signs src/extension-registry.json
 * (.github/workflows/sign-registry.yml). An app trusts only the keys of the library version it
 * ships, so keep an old key listed while apps move to a release that bundles its replacement.
 * Without keys, downloaded registries can't be verified and verifyRegistrySignature fails closed.
 */
export const REGISTRY_SIGNING_KEYS: readonly string[] = (signingKeys as readonly { publicKey: string }[]).map(
  (entry) => entry.publicKey
);

export { MAX_REGISTRY_SIGNATURES } from './registry-signature-format';

export interface RegistrySignatureOptions {
  /**
   * Hex ed25519 public keys to trust instead of the bundled REGISTRY_SIGNING_KEYS. To trust a key
   * of your own as well, pass `[...REGISTRY_SIGNING_KEYS, yourKey]`.
   */
  publicKeys?: readonly string[];
}

// RFC 8032 checks: rejects non-canonical encodings and small-order keys (noble defaults to ZIP 215).
const STRICT = { zip215: false };

/** Bytes of a hex string already checked by publicKeyHex or parseSignatureLines. */
function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

function trustedKeys(publicKeys: readonly string[]): { hex: string; bytes: Uint8Array }[] {
  if (!Array.isArray(publicKeys) || publicKeys.length === 0) {
    throw new RegistrySignatureError(
      'NO_SIGNING_KEYS',
      'No registry signing key configured: this version of react-native-consumet bundles no public key ' +
        'to verify a downloaded registry. Use the bundled registry, or pass publicKeys.'
    );
  }
  return publicKeys.map((key, index) => {
    const hex = publicKeyHex(key);
    const bytes = hex && hexToBytes(hex);
    if (!hex || !bytes || !ed25519.utils.isValidPublicKey(bytes, false)) {
      throw new RegistrySignatureError(
        'INVALID_SIGNING_KEY',
        `Registry signing key ${index} is not a 64-character hex ed25519 public key`
      );
    }
    return { hex, bytes };
  });
}

function parseSignatures(signature: string): Uint8Array[] {
  try {
    return parseSignatureLines(signature).map(hexToBytes);
  } catch (error) {
    throw new RegistrySignatureError('MALFORMED_SIGNATURE', `Registry signature ${(error as Error).message}`);
  }
}

/**
 * Check a downloaded registry against its signature file before using it. Pass the registry
 * exactly as downloaded (the response text, or its bytes), not JSON re-serialized from it.
 *
 * @param registryText the registry file's text (UTF-8 encoded to check it) or raw bytes
 * @param signature the signature file's text (the registry URL plus `.sig`)
 * @param publicKeys trusted hex public keys; defaults to the bundled REGISTRY_SIGNING_KEYS
 * @returns the public key that verified the registry
 * @throws RegistrySignatureError when no key is configured, a key or the signature is malformed,
 *   or no signature verifies under a trusted key. It never returns without a valid signature.
 */
export function verifyRegistrySignature(
  registryText: string | Uint8Array,
  signature: string,
  publicKeys: readonly string[] = REGISTRY_SIGNING_KEYS
): string {
  const keys = trustedKeys(publicKeys);
  const signatures = parseSignatures(signature);
  let message: Uint8Array;
  if (typeof registryText === 'string') message = Uint8Array.from(utf8Encode(registryText));
  else if (registryText instanceof Uint8Array) message = registryText;
  else throw new TypeError('verifyRegistrySignature: registryText must be a string or a Uint8Array');

  for (const bytes of signatures) {
    for (const key of keys) {
      let valid = false;
      try {
        valid = ed25519.verify(bytes, message, key.bytes, STRICT);
      } catch {
        valid = false;
      }
      if (valid) return key.hex;
    }
  }
  throw new RegistrySignatureError(
    'SIGNATURE_MISMATCH',
    'Registry signature does not match: the registry changed after it was signed (or its signature ' +
      'is not updated yet), or it was signed with a key this app does not trust. Keep using the ' +
      'registry you have.'
  );
}

function parseRegistryJson(registryText: string): ExtensionRegistryData & { schemaVersion: number } {
  let registry: unknown;
  try {
    registry = JSON.parse(registryText);
  } catch (error) {
    const issue = `registry: not valid JSON (${error instanceof Error ? error.message : String(error)})`;
    throw new RegistryError('INVALID_REGISTRY', `Invalid extension registry: ${issue}`, { issues: [issue] });
  }
  return validateRegistry(registry);
}

export interface RepositoryOptions {
  /** The keys the app pinned when the user added the repository; leave out only to add it */
  pinnedKeys?: readonly string[];
}

export interface ParsedRepository {
  registry: ExtensionRegistryData & { schemaVersion: number; repo: RegistryRepository };
  repo: RegistryRepository;
  /** The key that verified the file */
  signedBy: string;
  /** The keys to pin from now on, lowercase: the verified file's `repo.publicKeys` */
  keys: string[];
}

/**
 * Verify, parse and validate a registry the user added by URL, as a repository with its own keys.
 *
 * Adding it (no `pinnedKeys`): the file must name its signing keys in `repo.publicKeys` and verify
 * under one of them. That proves only that the file and its signature belong together, so show the
 * user `repo` and the key before trusting it, then pin `keys`.
 *
 * Later (`pinnedKeys`): the file must verify under a pinned key. It can then rotate the keys: pin the
 * `keys` it returns, which a file signed with both the old and the new key (one signature line each)
 * lists while the change rolls out.
 *
 * @throws RegistrySignatureError `NO_REPOSITORY_KEYS` when the file names no keys, `KEY_CHANGED`
 *   when it verifies only under keys the app hasn't pinned, or any verifyRegistrySignature error
 * @throws RegistryError when the file isn't valid JSON or fails validateRegistry
 */
export function parseRepository(
  registryText: string,
  signature: string,
  options: RepositoryOptions = {}
): ParsedRepository {
  // Parsed before it's verified only to read the keys it names; nothing from it is used unverified
  const registry = parseRegistryJson(registryText);
  const { repo } = registry;
  if (!repo) {
    throw new RegistrySignatureError(
      'NO_REPOSITORY_KEYS',
      "This registry names no signing keys (repo.publicKeys), so it can't be added as a repository."
    );
  }

  // Pinned keys, once given, are the only ones: an empty list fails rather than trusting the file's own again
  const pinned = options.pinnedKeys;
  let signedBy: string;
  try {
    signedBy = verifyRegistrySignature(registryText, signature, pinned ?? repo.publicKeys);
  } catch (error) {
    if (pinned && error instanceof RegistrySignatureError && error.code === 'SIGNATURE_MISMATCH') {
      let selfSigned = false;
      try {
        verifyRegistrySignature(registryText, signature, repo.publicKeys);
        selfSigned = true;
      } catch {
        selfSigned = false;
      }
      if (selfSigned) {
        throw new RegistrySignatureError(
          'KEY_CHANGED',
          `The ${repo.name} repository is now signed with a key this app hasn't pinned. Keep using the ` +
            'version you have, and add the repository again only if its publisher says the key changed.'
        );
      }
    }
    throw error;
  }

  return {
    registry: registry as ParsedRepository['registry'],
    repo,
    signedBy,
    keys: repo.publicKeys.map((key) => key.toLowerCase()),
  };
}

/**
 * Verify a downloaded registry, then parse and validate it (validateRegistry). This is the safe
 * way to turn a downloaded registry into one the managers can use.
 *
 * @param registryText the registry file's text, exactly as downloaded
 * @param signature the signature file's text (the registry URL plus `.sig`)
 * @throws RegistrySignatureError when the signature doesn't verify (checked before parsing)
 * @throws RegistryError when the signed registry isn't valid JSON or fails validateRegistry
 */
export function parseSignedRegistry(
  registryText: string,
  signature: string,
  options: RegistrySignatureOptions = {}
): ExtensionRegistryData & { schemaVersion: number } {
  verifyRegistrySignature(registryText, signature, options.publicKeys);
  return parseRegistryJson(registryText);
}
