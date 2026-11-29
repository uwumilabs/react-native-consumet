/**
 * Why a provider or extractor failed, so apps can word it and offer the right fix:
 * - `network`: the site couldn't be reached (offline, DNS, a timeout, a gateway error)
 * - `blocked`: the site refused the request (401, 403, 429, 451, or Cloudflare's 503)
 * - `not-found`: the site has no such title, episode, chapter or server
 * - `parse`: the site answered, but not with what the code expects (a changed page or API)
 */
export type ProviderErrorKind = 'network' | 'blocked' | 'not-found' | 'parse';

/** A provider failure as registry bundles throw it: a plain Error with ProviderError's fields. */
export type TaggedProviderError = Error & {
  name: 'ProviderError';
  kind: ProviderErrorKind;
  provider?: string;
  status?: number;
  cause?: unknown;
};

// axios codes, plus the native WebView request's TIMEOUT
const NETWORK_CODES = new Set([
  'ERR_NETWORK',
  'ECONNABORTED',
  'ETIMEDOUT',
  'ECONNRESET',
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'TIMEOUT',
]);
const BLOCKED_STATUSES = new Set([401, 403, 429, 451, 503]);
const GATEWAY_STATUSES = new Set([502, 504, 520, 521, 522, 523, 524]);

/** The HTTP status of a failed request: axios's `response.status`, or a `status` the error carries. */
export function errorStatus(error: unknown): number | undefined {
  const failure = error as { status?: unknown; response?: { status?: unknown } } | null | undefined;
  const status = failure?.response?.status ?? failure?.status;
  return typeof status === 'number' ? status : undefined;
}

/** Whether `error` is a ProviderError: an instance, or a tagged plain Error from a registry bundle. */
export function isProviderError(error: unknown): error is TaggedProviderError {
  const failure = error as { name?: unknown; kind?: unknown } | null | undefined;
  return failure?.name === 'ProviderError' && typeof failure.kind === 'string';
}

/**
 * The kind of failure `error` is: its own kind when it is a ProviderError, else read from its HTTP
 * status or network error code, else from its `cause` (a MetaError's). Anything else is `parse`.
 */
export function errorKind(error: unknown, depth = 0): ProviderErrorKind {
  if (isProviderError(error)) return error.kind;
  const status = errorStatus(error);
  if (status !== undefined) {
    if (status === 404 || status === 410) return 'not-found';
    if (BLOCKED_STATUSES.has(status)) return 'blocked';
    if (GATEWAY_STATUSES.has(status)) return 'network';
    return 'parse';
  }
  const failure = error as { code?: unknown; message?: unknown; cause?: unknown } | null | undefined;
  if (typeof failure?.code === 'string' && NETWORK_CODES.has(failure.code)) return 'network';
  // React Native's fetch rejects with this TypeError when there's no connection
  if (failure?.message === 'Network request failed') return 'network';
  if (failure?.cause !== undefined && depth < 4) return errorKind(failure.cause, depth + 1);
  return 'parse';
}

/**
 * A ProviderError as a plain Error, so registry bundles can throw one without importing anything
 * from the host library (an app on an older library would have no class to construct). Without a
 * `kind`, it is read from `cause` (see errorKind), or is `parse` when there is no cause.
 */
export function providerError(
  message: string,
  options: { kind?: ProviderErrorKind; provider?: string; cause?: unknown } = {}
): TaggedProviderError {
  const { cause, provider } = options;
  return Object.assign(new Error(message), {
    name: 'ProviderError' as const,
    kind: options.kind ?? (cause === undefined ? 'parse' : errorKind(cause)),
    provider,
    status: errorStatus(cause),
    cause,
  });
}
