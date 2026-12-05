// eslint-disable-next-line @typescript-eslint/no-var-requires
const retention = require('../../scripts/registry-retention');
const { registryLayout } = require('../../scripts/registry-paths');

const RAW = 'https://raw.githubusercontent.com/o/r/refs/heads/main';
const published = (kind: string, key: string, version: string) => ({
  kind,
  key,
  version,
  file: `registry/${kind}/${key}/${version}.js`,
});
const entry = (key: string, version: string) => ({
  id: key,
  version,
  main: `${RAW}/registry/extensions/${key}/${version}.js`,
});

describe('supported releases', () => {
  it('are every tag of the two most recent major versions, minors and patches included', () => {
    expect(retention.supportedTags(['v3.0.1', 'v4.0.0', 'v5.0.0', 'v5.1.0', 'v5.1.1'])).toEqual([
      'v4.0.0',
      'v5.0.0',
      'v5.1.0',
      'v5.1.1',
    ]);
  });

  it('keep the older major while the newer one has many minors', () => {
    expect(retention.supportedTags(['v1.9.2', 'v2.0.0', 'v2.1.0', 'v2.2.0', 'v2.3.0'])).toEqual([
      'v1.9.2',
      'v2.0.0',
      'v2.1.0',
      'v2.2.0',
      'v2.3.0',
    ]);
  });
});

describe('published files', () => {
  const { parsePublishedFile, publishedFile } = registryLayout();

  it('are read from published URLs; other URLs have none', () => {
    expect(parsePublishedFile(`${RAW}/registry/extractors/kwik/1.2.1.js`)).toEqual(
      published('extractors', 'kwik', '1.2.1')
    );
    expect(parsePublishedFile(`${RAW}/dist/extractors/kwik.js`)).toBeUndefined();
  });

  it("are named after the entry's lowercase id or name and its version", () => {
    expect(publishedFile('extractors', { name: 'MegaCloud', version: '1.3.3' })).toBe(
      'registry/extractors/megacloud/1.3.3.js'
    );
    expect(publishedFile('extensions', { id: 'anikoto', version: '1.1.5' })).toBe('registry/extensions/anikoto/1.1.5.js');
    expect(publishedFile('extensions', { id: '../anikoto', version: '1.1.5' })).toBeUndefined();
    expect(publishedFile('extensions', { id: 'anikoto', version: '1.1.5-beta' })).toBeUndefined();
  });
});

describe('retention rule (planPrune)', () => {
  const files = [
    published('extensions', 'anikoto', '1.0.0'),
    published('extensions', 'anikoto', '1.1.0'),
    published('extensions', 'anikoto', '1.1.1'),
    published('extensions', 'anikoto', '1.1.2'),
    published('extensions', 'removed', '1.0.0'),
  ];
  const current = { extensions: [entry('anikoto', '1.1.2')], extractors: [] };

  it('keeps the current version and the one before it', () => {
    const { keep, deletable } = retention.planPrune(current, files, []);

    expect(keep.get('registry/extensions/anikoto/1.1.2.js')).toEqual(['current']);
    expect(keep.get('registry/extensions/anikoto/1.1.1.js')).toEqual(['previous version (rollback)']);
    expect(deletable.map((f: any) => f.file)).toEqual([
      'registry/extensions/anikoto/1.0.0.js',
      'registry/extensions/anikoto/1.1.0.js',
      'registry/extensions/removed/1.0.0.js',
    ]);
  });

  it('keeps versions a supported release still references', () => {
    const supported = [{ tag: 'v1.6.1', registry: { extensions: [entry('anikoto', '1.0.0'), entry('removed', '1.0.0')] } }];
    const { keep, deletable } = retention.planPrune(current, files, supported);

    expect(keep.get('registry/extensions/anikoto/1.0.0.js')).toEqual(['referenced by v1.6.1']);
    expect(keep.has('registry/extensions/removed/1.0.0.js')).toBe(true);
    expect(deletable.map((f: any) => f.file)).toEqual(['registry/extensions/anikoto/1.1.0.js']);
  });
});
