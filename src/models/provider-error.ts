import { errorKind, errorStatus, isProviderError, type ProviderErrorKind } from '../providers/common/errors';

export type { ProviderErrorKind };

/**
 * Error for a failing provider or extractor, with the `kind` of failure (`network`, `blocked`,
 * `not-found` or `parse`), the provider's name, the HTTP status when there was one, and the
 * original error as `cause`. Registry bundles throw plain Errors tagged with the same fields
 * (`name: 'ProviderError'`), so test with ProviderError.is, not instanceof.
 */
export class ProviderError extends Error {
  readonly kind: ProviderErrorKind;
  readonly provider?: string;
  readonly status?: number;
  readonly cause?: unknown;

  constructor(
    message: string,
    options: { kind: ProviderErrorKind; provider?: string; status?: number; cause?: unknown }
  ) {
    super(message);
    this.name = 'ProviderError';
    this.kind = options.kind;
    this.provider = options.provider;
    this.status = options.status;
    this.cause = options.cause;
    Object.setPrototypeOf(this, ProviderError.prototype);
  }

  /** Whether `error` is a ProviderError, including the tagged plain Errors registry bundles throw. */
  static is(error: unknown): error is ProviderError {
    return isProviderError(error);
  }

  /**
   * `error` as a ProviderError. A ProviderError (or a tagged one) keeps its kind, provider and
   * cause; anything else (an axios error, a MetaError, a parser's Error) gets the kind its status,
   * network code or cause shows. `provider` fills in a missing provider name.
   */
  static from(error: unknown, options: { provider?: string; message?: string } = {}): ProviderError {
    if (error instanceof ProviderError && (error.provider || !options.provider) && !options.message) return error;
    const inner = providerErrorIn(error);
    return new ProviderError(options.message ?? (error instanceof Error ? error.message : String(error)), {
      kind: errorKind(error),
      provider: inner?.provider ?? options.provider,
      status: errorStatus(error) ?? inner?.status,
      cause: inner && error === inner ? inner.cause : error,
    });
  }
}

/** `error` itself when it is a ProviderError, else the first one in its chain of causes. */
function providerErrorIn(error: unknown, depth = 0): ProviderError | undefined {
  if (isProviderError(error)) return error as ProviderError;
  const cause = (error as { cause?: unknown } | null | undefined)?.cause;
  return cause !== undefined && depth < 4 ? providerErrorIn(cause, depth + 1) : undefined;
}
