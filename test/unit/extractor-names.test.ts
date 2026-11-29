import registry from '../../src/extension-registry.json';
import { ExtractorManager, serverDisplayName } from '../../src/utils/ExtractorManager';
import { extractorEntry as entryFor, registryOf } from './helpers/registry';

const extractorEntry = (name: string, extra: Record<string, unknown> = {}) => entryFor(name, '', extra);
const managerWith = (...extractors: object[]) => new ExtractorManager(registryOf([], extractors));

describe('extractor names from the registry (EXT-4)', () => {
  it('resolves suffixed server names for an extractor that exists only in the registry', () => {
    const manager = managerWith(extractorEntry('NewHost'));

    expect(manager.extractBaseExtractorName('newhost-hd-1')).toBe('newhost');
    expect(manager.getExtractorMetadata('NewHost-HD-2')?.name).toBe('NewHost');
  });

  it('resolves aliases declared in the registry', () => {
    const manager = managerWith(extractorEntry('NewHost', { aliases: ['nh'] }));

    expect(manager.extractBaseExtractorName('nh-backup')).toBe('newhost');
    expect(manager.getExtractorMetadata('nh-backup')?.name).toBe('NewHost');
  });

  it('prefers the longest matching name', () => {
    const manager = managerWith(extractorEntry('Mega'), extractorEntry('MegaCloud'));

    expect(manager.extractBaseExtractorName('megacloud-hd-1')).toBe('megacloud');
    expect(manager.extractBaseExtractorName('mega-1')).toBe('mega');
  });

  it('resolves the server names providers use today', () => {
    const manager = new ExtractorManager(registry as any);

    expect(manager.extractBaseExtractorName('kwik-pahe')).toBe('kwik');
    expect(manager.extractBaseExtractorName('megaplay-hd-1')).toBe('megaplay');
    expect(manager.extractBaseExtractorName('MegaCloud')).toBe('megacloud');
    expect(manager.extractBaseExtractorName('megacloud-upcloud')).toBe('megacloud');
    expect(manager.extractBaseExtractorName('HD-1')).toBeNull();
  });
});

describe('serverDisplayName', () => {
  it.each([
    ['megaplay-hd-1', 'HD-1', 'MegaPlay · HD-1'],
    ['kwik-subsplease-1080', 'SubsPlease · 1080p', 'Kwik · SubsPlease · 1080p'],
    ['hubcloud-gdrive-download-only', 'GDrive (download only)', 'HubCloud · GDrive (download only)'],
    ['netmirror-disney', 'Disney+', 'NetMirror · Disney+'],
    ['megaplay-hd-3', '  HD \n 3 ', 'MegaPlay · HD 3'],
  ])('shows %s labelled %p as %p', (name, label, shown) => {
    expect(serverDisplayName(name, label)).toBe(shown);
  });

  it.each([
    ['megaplay-hd-1', 'MegaPlay · HD-1'],
    ['megacloud-upcloud', 'MegaCloud · Upcloud'],
    ['hubcloud-cf-storage', 'HubCloud · CF Storage'],
    ['kwik-subsplease-1080p', 'Kwik · Subsplease 1080p'],
    ['netmirror-prime-video', 'NetMirror · Prime Video'],
    ['streamwish-4k-hd-2', 'StreamWish · 4K HD-2'],
    ['fastdl', 'FastDL'],
    ['MegaCloud', 'MegaCloud'],
    ['videasy-neon-org', 'Videasy · Neon Org'],
  ])('makes %s readable without a label: %p', (name, shown) => {
    expect(serverDisplayName(name)).toBe(shown);
    expect(serverDisplayName(name, '  ')).toBe(shown);
  });

  it("shows the host once when the label is the host's name", () => {
    expect(serverDisplayName('hubcloud', 'HubCloud')).toBe('HubCloud');
    expect(serverDisplayName('gofile', 'gofile')).toBe('Gofile');
  });

  it('shows the label alone when the name is empty', () => {
    expect(serverDisplayName('', 'Server 1')).toBe('Server 1');
    expect(serverDisplayName('')).toBe('');
  });
});
