import 'react-native-get-random-values';
import { PolyURL, PolyURLSearchParams } from './utils/url-polyfill';
import Anilist from './providers/meta/anilist';
import TMDB from './providers/meta/tmdb';

/**
 * react-native-consumet/core: the runtime for registry extensions (the managers, signing, schema and
 * contexts), the models, and the metadata providers, with no provider or extractor code of its own.
 * Apps that only run code from registries the user adds import this; the root entry adds the
 * library's own providers, extractors and registry on top of it.
 */

// React Native's URL and URLSearchParams are incomplete or missing; fill in only what's absent.
const scope = globalThis as any;
if (scope && !scope.URL) scope.URL = PolyURL;
if (scope && !scope.URLSearchParams) scope.URLSearchParams = PolyURLSearchParams;

/** AniList and TMDB, which need the provider to find episodes on passed in: core has none to default to */
export const META = { Anilist, TMDB };

export { PolyURL, PolyURLSearchParams };

export {
  Topics,
  Genres,
  SubOrDub,
  StreamingServers,
  MediaStatus,
  TvType,
  MediaFormat,
  WatchListType,
  AnimeParser,
  MovieParser,
  MetaError,
  ProviderError,
} from './models';
export type {
  IProviderStats,
  IAnimeEpisode,
  IAnimeInfo,
  IAnimeResult,
  IEpisodeServer,
  IVideo,
  IMangaResult,
  IMangaChapter,
  IMangaInfo,
  ILightNovelResult,
  ILightNovelInfo,
  ILightNovelChapter,
  ILightNovelChapterContent,
  ISearch,
  IMangaChapterPage,
  IMovieEpisode,
  IMovieInfo,
  ISource,
  ISubtitle,
  IMovieResult,
  Intro,
  INewsFeed,
  INewsInfo,
  FuzzyDate,
  ITitle,
  ProxyConfig,
  AniZipEpisode,
  IMetaAnimeEpisode,
  IMovieSeason,
  ProviderCapabilities,
  IAnimeProvider,
  IMovieProvider,
  ExtensionManifest,
  ExtractorInfo,
  ExtensionRegistryData,
  RegistryRepository,
  ProviderType,
  ProviderConfig,
  ProviderContext,
  ExtractorContext,
  IVideoExtractor,
  ExtractorFactory,
  MetaErrorSource,
  ProviderErrorKind,
} from './models';

export {
  createExtractorContext,
  defaultAxios,
  defaultExtractorContext,
  defaultExtractors,
  type ExtractorContextConfig,
} from './utils/create-extractor-context';
export { createProviderContext, type ProviderContextConfig } from './utils/create-provider-context';
export {
  ProviderManager,
  REQUIRED_PROVIDER_METHODS,
  type ProviderLoadOptions,
  type ProviderOfCategory,
  type ProviderInstanceOf,
  type AnimeProviderId,
  type MovieProviderId,
  type KnownAnimeProviderId,
  type KnownMovieProviderId,
} from './utils/ProviderManager';
export { ExtractorManager, serverDisplayName } from './utils/ExtractorManager';
export type { TmdbSearchOptions, TmdbDiscoverOptions } from './providers/meta/tmdb';
export { RegistryFetchError } from './utils/extension-modules';
export {
  verifyExtensionCode,
  IntegrityError,
  type IntegrityErrorCode,
  type IntegrityOptions,
  type ExecuteCodeOptions,
} from './utils/extension-integrity';
export {
  CONTEXT_VERSION,
  REGISTRY_SCHEMA_VERSION,
  RegistryError,
  validateRegistry,
  isCompatibleEntry,
  assertCompatibleEntry,
  type RegistryErrorCode,
} from './utils/registry-schema';
export {
  REGISTRY_SIGNING_KEYS,
  RegistrySignatureError,
  verifyRegistrySignature,
  parseSignedRegistry,
  parseRepository,
  type RegistrySignatureErrorCode,
  type RegistrySignatureOptions,
  type RepositoryOptions,
  type ParsedRepository,
} from './utils/registry-signature';
export { parseChapterNumber, parseVolumeNumber, sortChaptersForReading } from './utils/manga';
