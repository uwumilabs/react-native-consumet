export * from './core';
import * as BundledExtractors from './extractors';
import { defaultExtractors } from './utils/create-extractor-context';

// This entry's extractors are the fallback for registry ones; react-native-consumet/core has none
Object.assign(defaultExtractors, BundledExtractors);

export { default as ExtensionRegistry } from './extension-registry.json';
// META with its built-in default providers, over core's
export { ANIME, LIGHT_NOVELS, MANGA, MOVIES, META } from './providers';
export * from './extractors';
