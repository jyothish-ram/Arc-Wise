/**
 * @arc-wise/core — OpenRouter provider adapter
 *
 * OpenRouter provides a unified API to access models from many providers
 * (OpenAI, Anthropic, Google, Meta, etc.) with a single API key.
 *
 * The wire format is OpenAI-compatible, so this adapter extends the
 * OpenAI adapter and overrides authentication and model handling.
 *
 * @see https://openrouter.ai/docs
 * @module providers/openrouter
 */

import type {
  ChatChunk,
  ChatRequest,
  ChatResponse,
  ModelConfig,
  ProviderConfig,
  ProviderId,
} from '../types.js';
import { OPENROUTER_MODELS } from '../constants.js';
import { parseSSEStream } from '../utils/streaming.js';
import { ProviderError } from '../utils/errors.js';
import { BaseProvider } from './base.js';

/** OpenRouter API base URL. */
const BASE_URL = 'https://openrouter.ai/api/v1';

/**
 * OpenRouter adapter.
 *
 * Uses the OpenAI-compatible Chat Completions endpoint at
 * `openrouter.ai/api/v1/chat/completions`.
 */
export class OpenRouterProvider extends BaseProvider {
  readonly providerId: ProviderId = 'openrouter';
  readonly displayName = 'OpenRouter';
  readonly models: ReadonlyArray<ModelConfig> = OPENROUTER_MODELS;

  constructor(config: ProviderConfig) {
    super(config);
  }

  /** @inheritdoc */
  async *chat(request: ChatRequest): AsyncIterable<ChatChunk> {
    const url = `${BASE_URL}/chat/completions`;
    const body = this.buildRequestBody(request, true);

    const response = await this.fetchWithErrorHandling(url, {
      method: 'POST',
      headers: this.buildAuthHeaders(),
      body: JSON.stringify(body),
      signal: request.signal,
    });

    const requestId = crypto.randomUUID();

    for await (const event of parseSSEStream(response, request.signal)) {
      if (event.data === '[DONE]') break;

      let parsed: OpenRouterStreamChunk;
      try {
        parsed = JSON.parse(event.data) as OpenRouterStreamChunk;
      } catch {
        continue;
      }

      const choice = parsed.choices?.[0];
      if (!choice) continue;

      yield {
        content: choice.delta?.content ?? '',
        requestId,
        finishReason: choice.finish_reason === 'stop' ? 'stop' :
                      choice.finish_reason === 'length' ? 'length' :
                      choice.finish_reason === 'tool_calls' ? 'tool_calls' :
                      undefined,
      };
    }
  }

  /** @inheritdoc */
  async complete(request: ChatRequest): Promise<ChatResponse> {
    const url = `${BASE_URL}/chat/completions`;
    const body = this.buildRequestBody(request, false);

    const response = await this.fetchWithErrorHandling(url, {
      method: 'POST',
      headers: this.buildAuthHeaders(),
      body: JSON.stringify(body),
      signal: request.signal,
    });

    const data = (await response.json()) as OpenRouterCompletionResponse;
    const choice = data.choices?.[0];
    if (!choice) {
      throw new ProviderError(
        'EMPTY_RESPONSE',
        'OpenRouter returned no choices',
        undefined,
        'openrouter',
      );
    }

    return {
      content: choice.message?.content ?? '',
      model: data.model ?? request.model,
      usage: {
        promptTokens: data.usage?.prompt_tokens ?? 0,
        completionTokens: data.usage?.completion_tokens ?? 0,
        totalTokens: data.usage?.total_tokens ?? 0,
      },
      finishReason: (choice.finish_reason as 'stop' | 'length') ?? 'stop',
    };
  }

  /** @inheritdoc */
  async validateKey(): Promise<boolean> {
    try {
      // OpenRouter has a /auth/key endpoint for key validation
      const url = `${BASE_URL}/auth/key`;
      await this.fetchWithErrorHandling(url, {
        method: 'GET',
        headers: this.buildAuthHeaders(),
      });
      return true;
    } catch {
      return false;
    }
  }

  // ── Private helpers ────────────────────────────────────────────────────

  private buildAuthHeaders(): Record<string, string> {
    return {
      ...this.buildHeaders(),
      Authorization: `Bearer ${this.config.apiKey ?? ''}`,
      'HTTP-Referer': 'https://arc-wise.dev',
      'X-Title': 'Arc-Wise',
    };
  }

  private buildRequestBody(
    request: ChatRequest,
    stream: boolean,
  ): Record<string, unknown> {
    const body: Record<string, unknown> = {
      model: request.model,
      messages: request.messages.map((m) => ({
        role: m.role,
        content: m.content,
      })),
      stream,
    };

    if (request.temperature !== undefined) body['temperature'] = request.temperature;
    if (request.maxTokens !== undefined) body['max_tokens'] = request.maxTokens;
    if (request.stop) body['stop'] = request.stop;

    if (request.tools?.length) {
      body['tools'] = request.tools.map((t) => ({
        type: 'function',
        function: {
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        },
      }));
    }

    return body;
  }
}

// ── OpenRouter-specific response types (internal) ──────────────────────────

interface OpenRouterStreamChunk {
  choices?: Array<{
    delta?: { content?: string };
    finish_reason?: string | null;
  }>;
}

interface OpenRouterCompletionResponse {
  model?: string;
  choices?: Array<{
    message?: { content?: string };
    finish_reason?: string;
  }>;
  usage?: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}
