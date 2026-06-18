/**
 * @arc-wise/core — Provider registry
 *
 * Central registry that manages provider instances, routes tasks to
 * appropriate models, performs health checking, and implements a
 * fallback chain for resilience.
 *
 * @module providers/registry
 */

import type {
  AIProvider,
  ChatRequest,
  ChatResponse,
  ModelConfig,
  ModelRouting,
  ProviderConfig,
  ProviderHealth,
  ProviderId,
} from '../types.js';
import { ProviderError } from '../utils/errors.js';
import { OpenAIProvider } from './openai.js';
import { AnthropicProvider } from './anthropic.js';
import { GeminiProvider } from './gemini.js';
import { OllamaProvider } from './ollama.js';
import { GeminiNanoProvider } from './gemini-nano.js';
import { OpenRouterProvider } from './openrouter.js';

/** Task category for model routing. */
export type TaskCategory = 'default' | 'quick' | 'power' | 'agent';

/**
 * Central registry for AI provider adapters.
 *
 * Responsibilities:
 * - Create and cache provider instances
 * - Route tasks to the right provider/model based on {@link ModelRouting}
 * - Health-check providers and maintain a status cache
 * - Implement fallback chains when a provider is unhealthy
 *
 * @example
 * ```ts
 * const registry = new ProviderRegistry();
 * registry.register('openai', { providerId: 'openai', apiKey: 'sk-...', defaultModel: 'gpt-4o' });
 *
 * const provider = registry.get('openai');
 * const response = await provider.complete({ model: 'gpt-4o', messages: [...] });
 * ```
 */
export class ProviderRegistry {
  /** Registered provider instances. */
  private readonly providers = new Map<ProviderId, AIProvider>();

  /** Cached health statuses. */
  private readonly healthCache = new Map<ProviderId, ProviderHealth>();

  /** Fallback ordering. */
  private fallbackChain: ReadonlyArray<ProviderId> = [
    'openai',
    'anthropic',
    'gemini',
    'openrouter',
    'ollama',
    'gemini-nano',
  ];

  /**
   * Register (or re-register) a provider with the given config.
   *
   * @param providerId - The provider to register.
   * @param config - Provider-specific configuration.
   */
  register(providerId: ProviderId, config: ProviderConfig): void {
    const provider = this.createProvider(providerId, config);
    this.providers.set(providerId, provider);
    // Invalidate health cache on re-registration
    this.healthCache.delete(providerId);
  }

  /**
   * Remove a provider from the registry.
   *
   * @param providerId - The provider to unregister.
   */
  unregister(providerId: ProviderId): void {
    this.providers.delete(providerId);
    this.healthCache.delete(providerId);
  }

  /**
   * Get a registered provider instance.
   *
   * @param providerId - The provider to retrieve.
   * @returns The provider instance.
   * @throws {ProviderError} If the provider is not registered.
   */
  get(providerId: ProviderId): AIProvider {
    const provider = this.providers.get(providerId);
    if (!provider) {
      throw new ProviderError(
        'NOT_REGISTERED',
        `Provider "${providerId}" is not registered. Call register() first.`,
        undefined,
        providerId,
      );
    }
    return provider;
  }

  /**
   * Check whether a provider is registered.
   */
  has(providerId: ProviderId): boolean {
    return this.providers.has(providerId);
  }

  /**
   * List all registered provider IDs.
   */
  listRegistered(): ProviderId[] {
    return [...this.providers.keys()];
  }

  /**
   * Get all available models across all registered providers.
   */
  listAllModels(): Array<ModelConfig & { providerId: ProviderId }> {
    const result: Array<ModelConfig & { providerId: ProviderId }> = [];
    for (const [id, provider] of this.providers) {
      for (const model of provider.models) {
        result.push({ ...model, providerId: id });
      }
    }
    return result;
  }

  /**
   * Resolve a task category to the appropriate provider and model
   * using the configured {@link ModelRouting}.
   *
   * @param category - The task category.
   * @param routing - Model routing configuration.
   * @returns A tuple of `[provider, modelId]`.
   * @throws {ProviderError} If the routed provider is not registered.
   */
  resolveRoute(
    category: TaskCategory,
    routing: ModelRouting,
  ): [AIProvider, string] {
    const route = routing[category] ?? routing.default;
    const provider = this.get(route.providerId);
    return [provider, route.modelId];
  }

  /**
   * Complete a chat request using model routing, with automatic
   * fallback to the next healthy provider on failure.
   *
   * @param request - The chat request (model field is ignored — routing decides).
   * @param category - Task category for routing.
   * @param routing - Model routing configuration.
   * @returns The chat response from the first successful provider.
   * @throws {ProviderError} If all providers in the fallback chain fail.
   */
  async completeWithFallback(
    request: ChatRequest,
    category: TaskCategory,
    routing: ModelRouting,
  ): Promise<ChatResponse> {
    // Try the routed provider first
    const route = routing[category] ?? routing.default;
    const primaryOrder: ProviderId[] = [
      route.providerId,
      ...this.fallbackChain.filter((id) => id !== route.providerId),
    ];

    const errors: string[] = [];

    for (const providerId of primaryOrder) {
      if (!this.has(providerId)) continue;

      const provider = this.get(providerId);
      const model = providerId === route.providerId
        ? route.modelId
        : provider.models[0]?.modelId;

      if (!model) continue;

      try {
        return await provider.complete({ ...request, model });
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        errors.push(`${providerId}: ${msg}`);
        continue;
      }
    }

    throw new ProviderError(
      'ALL_PROVIDERS_FAILED',
      `All providers failed. Errors:\n${errors.join('\n')}`,
    );
  }

  /**
   * Run a health check on a specific provider.
   *
   * @param providerId - The provider to check.
   * @returns Health status.
   */
  async checkHealth(providerId: ProviderId): Promise<ProviderHealth> {
    const provider = this.get(providerId);
    const startTime = performance.now();

    let healthy = false;
    let error: string | undefined;

    try {
      healthy = await provider.validateKey();
    } catch (err) {
      healthy = false;
      error = err instanceof Error ? err.message : String(err);
    }

    const health: ProviderHealth = {
      providerId,
      healthy,
      latencyMs: Math.round(performance.now() - startTime),
      lastChecked: new Date().toISOString(),
      error,
    };

    this.healthCache.set(providerId, health);
    return health;
  }

  /**
   * Run health checks on all registered providers in parallel.
   *
   * @returns Map of provider IDs to health statuses.
   */
  async checkAllHealth(): Promise<Map<ProviderId, ProviderHealth>> {
    const checks = this.listRegistered().map(async (id) => {
      const health = await this.checkHealth(id);
      return [id, health] as const;
    });

    const results = await Promise.all(checks);
    return new Map(results);
  }

  /**
   * Get the cached health status for a provider (if available).
   */
  getCachedHealth(providerId: ProviderId): ProviderHealth | undefined {
    return this.healthCache.get(providerId);
  }

  /**
   * Configure a custom fallback chain.
   *
   * @param chain - Ordered array of provider IDs to try on failure.
   */
  setFallbackChain(chain: ReadonlyArray<ProviderId>): void {
    this.fallbackChain = chain;
  }

  // ── Private helpers ────────────────────────────────────────────────────

  private createProvider(providerId: ProviderId, config: ProviderConfig): AIProvider {
    switch (providerId) {
      case 'openai':
        return new OpenAIProvider(config);
      case 'anthropic':
        return new AnthropicProvider(config);
      case 'gemini':
        return new GeminiProvider(config);
      case 'ollama':
        return new OllamaProvider(config);
      case 'gemini-nano':
        return new GeminiNanoProvider(config);
      case 'openrouter':
        return new OpenRouterProvider(config);
      case 'custom':
        // Custom endpoints use the OpenAI-compatible format
        return new OpenAIProvider(config);
      default: {
        // Exhaustiveness check
        const _exhaustive: never = providerId;
        throw new ProviderError(
          'UNKNOWN_PROVIDER',
          `Unknown provider: ${_exhaustive}`,
        );
      }
    }
  }
}
