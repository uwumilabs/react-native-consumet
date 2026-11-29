import { expect } from '@jest/globals';
import fs from 'fs';
import path from 'path';
import registry from '../../../src/extension-registry.json';
import { ProviderManager } from '../../../src/utils/ProviderManager';
import { sha256Hex } from '../../../src/utils/extension-integrity';
import type { FakeSite, Outcome } from './fake-site';
import { serveFiles } from './registry';

/**
 * Provider flow tests that pin what a registry provider returns, and how many round trips it
 * waits for, on a scripted site (fake-site.ts). The expected outputs ("golden" files) come from the
 * provider's *published* bundle: record them once, before changing a provider, with
 *   RECORD_FLOWS=1 yarn test test/unit/flows
 * and every later run checks the new build (dist/bundles, which `yarn test` builds) against them.
 */

const repoRoot = path.join(__dirname, '../../..');
const GOLDEN_DIR = path.join(__dirname, '../fixtures/flows');
export const recording = process.env.RECORD_FLOWS === '1';

const read = (file: string) => fs.readFileSync(path.join(repoRoot, file), 'utf8');
const publishedFile = (main: string) => main.replace(/^.*?\/(registry\/(extensions|extractors)\/.*)$/, '$1');

/** The code a flow runs: the published bundle when recording, otherwise the fresh build. */
const codeOf = (entry: { main: string; distFile?: string }) =>
  recording ? read(publishedFile(entry.main)) : read(entry.distFile!);

/**
 * The registry provider `id`, loaded by a fresh ProviderManager (so the bundle's top-level caches
 * start empty) whose requests go to `site`. Its registry extractors run from the same build.
 */
export async function loadProvider(id: string, site: FakeSite): Promise<any> {
  const entry = registry.extensions.find((e) => e.id === id);
  if (!entry) throw new Error(`No registry entry '${id}'`);
  const files: Record<string, string> = {};
  const serve = (e: { main: string; distFile?: string }, url: string) => {
    files[url] = codeOf(e);
    return { ...e, main: url, sha256: sha256Hex(files[url]!) };
  };
  const extensions = [serve(entry, `https://flows.test/extensions/${id}.js`)];
  const extractors = registry.extractors.map((e) => serve(e, `https://flows.test/extractors/${e.name}.js`));
  serveFiles(files);
  return new ProviderManager({ extensions, extractors } as any, { axios: site.axios }).loadExtension(id);
}

/** An outcome as it is compared: the value as JSON (so key order counts), or the error's message. */
const comparable = (outcome: Outcome<unknown>) =>
  outcome.error === undefined
    ? { value: JSON.parse(JSON.stringify(outcome.value ?? null)) }
    : { error: outcome.error instanceof Error ? outcome.error.message : String(outcome.error) };

/**
 * Records (RECORD_FLOWS=1) or checks the golden output of a flow: `<provider>/<name>.json` under
 * test/unit/fixtures/flows. Round counts are not part of it; tests pin them separately.
 */
export function expectGolden(provider: string, name: string, outcome: Outcome<unknown>): void {
  const file = path.join(GOLDEN_DIR, provider, `${name}.json`);
  const actual = comparable(outcome);
  if (recording) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(actual, null, 2) + '\n');
    return;
  }
  if (!fs.existsSync(file)) throw new Error(`No golden output ${path.relative(repoRoot, file)}; record it first`);
  expect(actual).toEqual(JSON.parse(fs.readFileSync(file, 'utf8')));
}
