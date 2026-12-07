import path from 'path';
import { buildSync } from 'esbuild';
import * as Core from '../../src/core';

// react-native-consumet/core is for apps that run only registry code: what it pulls in must hold no
// provider or extractor of the library's own, apart from the metadata providers and shared helpers.
const SRC = path.join(__dirname, '../../src');
const ALLOWED = /^src\/providers\/(meta\/(anilist|tmdb|shared)|common\/|provider-class)/;

function bundledFiles(entry: string): string[] {
  const { metafile } = buildSync({
    entryPoints: [path.join(SRC, entry)],
    bundle: true,
    write: false,
    metafile: true,
    platform: 'neutral',
    format: 'esm',
    mainFields: ['module', 'main'],
    external: ['cheerio', 'axios', 'crypto-js', '@noble/*', 'react-native', 'react-native-*', 'ascii-url-encoder'],
    logLevel: 'silent',
  });
  return Object.keys(metafile!.inputs).map((file) => file.slice(file.indexOf('src/')));
}

describe('react-native-consumet/core', () => {
  it('pulls in no provider or extractor code', () => {
    const scrapers = bundledFiles('core.ts').filter(
      (file) => /^src\/(providers|extractors)\//.test(file) && !ALLOWED.test(file)
    );
    expect(scrapers).toEqual([]);
  });

  it('leaves out the bundled registry and the built-in providers', () => {
    expect(bundledFiles('core.ts')).not.toContain('src/extension-registry.json');
    expect(Object.keys(Core)).not.toEqual(expect.arrayContaining(['ANIME']));
    expect(Object.keys(Core.META).sort()).toEqual(['Anilist', 'TMDB']);
  });

  it('has metadata providers that fail only when a provider is needed and none was passed', async () => {
    const anilist = new Core.META.Anilist();
    expect(() => anilist.provider).toThrow(/needs an anime provider/);
    expect(() => new Core.META.Anilist.Manga().provider).toThrow(/needs a manga provider/);
  });
});
