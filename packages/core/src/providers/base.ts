/**
 * @arc-wise/core — Abstract base class for AI provider adapters
 *
 * Implements shared logic (cost estimation, error normalisation, config
 * validation) so concrete adapters only need to implement the
 * transport layer.
 *
 * @module providers/base
 */

import type {
  AIProvider,
  ChatChunk,
  ChatRequest,
  ChatResponse,
  ModelConfig,
  ProviderConfig,
  ProviderId,
} from '../types.js';
import { ProviderError, NetworkError } from '../utils/errors.js';

/**
 * Abstract base class for AI provider adapters.
 *
 * Subclasses must implement:
 * - {@link chat} — streaming completion
 * - {@link complete} — non-streaming completion
 * - {@link validateKey} — API key validation
 */
export abstract class BaseProvider implements AIProvider {
  abstract readonly providerId: ProviderId;
  abstract readonly displayName: string;
  abstract readonly models: ReadonlyArray<ModelConfig>;

  /** Provider-specific configuration. */
  protected readonly config: ProviderConfig;

  constructor(config: ProviderConfig) {
    this.config = config;
  }

  // ── Abstract methods (must be implemented by subclasses) ────────────────

  abstract chat(request: ChatRequest): AsyncIterable<ChatChunk>;
  abstract complete(request: ChatRequest): Promise<ChatResponse>;
  abstract validateKey(): Promise<boolean>;

  // ── Shared implementations ─────────────────────────────────────────────

  /**
   * Estimate cost in USD based on the model's per-token pricing.
   *
   * @param model - Model identifier.
   * @param inputTokens - Number of input tokens.
   * @param outputTokens - Number of output tokens.
   * @returns Estimated cost in USD.
   */
  estimateCost(model: string, inputTokens: number, outputTokens: number): number {
    const modelConfig = this.models.find((m) => m.modelId === model);
    if (!modelConfig) return 0;

    const inputCost = (inputTokens / 1_000_000) * modelConfig.inputCostPer1M;
    const outputCost = (outputTokens / 1_000_000) * modelConfig.outputCostPer1M;
    return inputCost + outputCost;
  }

  // ── Helpers for subclasses ─────────────────────────────────────────────

  /**
   * Build common HTTP headers for API requests.
   */
  protected buildHeaders(extraHeaders?: Record<string, string>): Record<string, string> {
    return {
      'Content-Type': 'application/json',
      ...this.config.headers,
      ...extraHeaders,
    };
  }

  /**
   * Execute a fetch request with standardised error handling.
   *
   * Wraps network errors in {@link NetworkError} and HTTP errors in
   * {@link ProviderError}.
   */
  protected async fetchWithErrorHandling(
    url: string,
    init: RequestInit,
  ): Promise<Response> {
    let response: Response;
    try {
      response = await fetch(url, init);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw new ProviderError('ABORTED', 'Request was aborted', undefined, this.config.providerId);
      }
      throw new NetworkError(
        `Failed to connect to ${this.config.providerId}: ${error instanceof Error ? error.message : String(error)}`,
        url,
        { cause: error instanceof Error ? error : undefined },
      );
    }

    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new ProviderError(
        this.httpStatusToCode(response.status),
        `${this.config.providerId} API error (${response.status}): ${body}`,
        response.status,
        this.config.providerId,
      );
    }

    return response;
  }

  /**
   * Find a model config or throw.
   */
  protected getModelConfig(modelId: string): ModelConfig {
    const config = this.models.find((m) => m.modelId === modelId);
    if (!config) {
      throw new ProviderError(
        'INVALID_MODEL',
        `Model "${modelId}" is not available for provider "${this.config.providerId}"`,
        undefined,
        this.config.providerId,
      );
    }
    return config;
  }

  /**
   * Map HTTP status codes to machine-readable error codes.
   */
  private httpStatusToCode(status: number): string {
    switch (status) {
      case 400:
        return 'BAD_REQUEST';
      case 401:
        return 'UNAUTHORIZED';
      case 403:
        return 'FORBIDDEN';
      case 404:
        return 'NOT_FOUND';
      case 429:
        return 'RATE_LIMITED';
      case 500:
      case 502:
      case 503:
        return 'SERVER_ERROR';
      default:
        return 'UNKNOWN_ERROR';
    }
  }
}
