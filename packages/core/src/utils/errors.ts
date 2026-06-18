/**
 * @arc-wise/core — Custom error classes
 *
 * Strongly-typed errors for each subsystem so callers can catch and
 * discriminate failures without parsing message strings.
 *
 * @module utils/errors
 */

/**
 * Base error for all Arc-Wise errors.
 * Preserves the original `cause` for debugging.
 */
export class ArcWiseError extends Error {
  /** Machine-readable error code. */
  readonly code: string;

  constructor(code: string, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ArcWiseError';
    this.code = code;
  }
}

/**
 * Raised when an AI provider request fails.
 *
 * @example
 * ```ts
 * throw new ProviderError('RATE_LIMITED', 'Rate limit exceeded', 429);
 * ```
 */
export class ProviderError extends ArcWiseError {
  /** HTTP status code returned by the provider (if applicable). */
  readonly statusCode?: number;
  /** The provider that raised the error. */
  readonly provider?: string;

  constructor(
    code: string,
    message: string,
    statusCode?: number,
    provider?: string,
    options?: ErrorOptions,
  ) {
    super(code, message, options);
    this.name = 'ProviderError';
    this.statusCode = statusCode;
    this.provider = provider;
  }
}

/**
 * Raised when vault operations fail (unlock, encrypt, decrypt, etc.).
 */
export class VaultError extends ArcWiseError {
  constructor(code: string, message: string, options?: ErrorOptions) {
    super(code, message, options);
    this.name = 'VaultError';
  }
}

/**
 * Raised when the agentic system encounters an unrecoverable error.
 */
export class AgentError extends ArcWiseError {
  /** The plan ID associated with this error (if available). */
  readonly planId?: string;

  constructor(code: string, message: string, planId?: string, options?: ErrorOptions) {
    super(code, message, options);
    this.name = 'AgentError';
    this.planId = planId;
  }
}

/**
 * Raised when a network request fails (timeout, DNS, offline, etc.).
 */
export class NetworkError extends ArcWiseError {
  /** The URL that was being fetched. */
  readonly url?: string;

  constructor(message: string, url?: string, options?: ErrorOptions) {
    super('NETWORK_ERROR', message, options);
    this.name = 'NetworkError';
    this.url = url;
  }
}
