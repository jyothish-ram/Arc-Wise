/**
 * @arc-wise/core — OpenAI provider adapter
 *
 * Supports GPT-4o, o3, and other OpenAI models via the Chat Completions
 * API with streaming and tool calling.
 *
 * @module providers/openai
 */

import type {
  ChatChunk,
  ChatRequest,
  ChatResponse,
  FinishReason,
  Message,
  ModelConfig,
  ProviderConfig,
  ProviderId,
  ToolCall,
  ToolDefinition,
} from '../types.js';
import { OPENAI_MODELS } from '../constants.js';
import { parseSSEStream } from '../utils/streaming.js';
import { ProviderError } from '../utils/errors.js';
import { BaseProvider } from './base.js';

/** Default OpenAI API base URL. */
const DEFAULT_BASE_URL = 'https://api.openai.com/v1';

/**
 * OpenAI Chat Completions API adapter.
 *
 * @example
 * ```ts
 * const provider = new OpenAIProvider({
 *   providerId: 'openai',
 *   apiKey: 'sk-...',
 *   defaultModel: 'gpt-4o',
 * });
 *
 * for await (const chunk of provider.chat({ model: 'gpt-4o', messages })) {
 *   process.stdout.write(chunk.content);
 * }
 * ```
 */
export class OpenAIProvider extends BaseProvider {
  readonly providerId: ProviderId = 'openai';
  readonly displayName = 'OpenAI';
  readonly models: ReadonlyArray<ModelConfig> = OPENAI_MODELS;

  constructor(config: ProviderConfig) {
    super(config);
  }

  /** @inheritdoc */
  async *chat(request: ChatRequest): AsyncIterable<ChatChunk> {
    const url = `${this.baseUrl}/chat/completions`;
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

      let parsed: OpenAIStreamChunk;
      try {
        parsed = JSON.parse(event.data) as OpenAIStreamChunk;
      } catch {
        continue;
      }

      const choice = parsed.choices?.[0];
      if (!choice) continue;

      const delta = choice.delta;
      const toolCalls = delta.tool_calls?.map(
        (tc): ToolCall => ({
          id: tc.id ?? '',
          name: tc.function?.name ?? '',
          arguments: tc.function?.arguments ?? '',
        }),
      );

      yield {
        content: delta.content ?? '',
        requestId,
        finishReason: this.mapFinishReason(choice.finish_reason),
        toolCalls: toolCalls?.length ? toolCalls : undefined,
      };
    }
  }

  /** @inheritdoc */
  async complete(request: ChatRequest): Promise<ChatResponse> {
    const url = `${this.baseUrl}/chat/completions`;
    const body = this.buildRequestBody(request, false);

    const response = await this.fetchWithErrorHandling(url, {
      method: 'POST',
      headers: this.buildAuthHeaders(),
      body: JSON.stringify(body),
      signal: request.signal,
    });

    const data = (await response.json()) as OpenAICompletionResponse;
    const choice = data.choices[0];
    if (!choice) {
      throw new ProviderError('EMPTY_RESPONSE', 'OpenAI returned no choices', undefined, 'openai');
    }

    const toolCalls = choice.message.tool_calls?.map(
      (tc): ToolCall => ({
        id: tc.id,
        name: tc.function.name,
        arguments: tc.function.arguments,
      }),
    );

    return {
      content: choice.message.content ?? '',
      model: data.model,
      usage: {
        promptTokens: data.usage.prompt_tokens,
        completionTokens: data.usage.completion_tokens,
        totalTokens: data.usage.total_tokens,
      },
      finishReason: this.mapFinishReason(choice.finish_reason) ?? 'stop',
      toolCalls: toolCalls?.length ? toolCalls : undefined,
    };
  }

  /** @inheritdoc */
  async validateKey(): Promise<boolean> {
    try {
      const url = `${this.baseUrl}/models`;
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

  private get baseUrl(): string {
    return this.config.baseUrl ?? DEFAULT_BASE_URL;
  }

  private buildAuthHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      ...this.buildHeaders(),
      Authorization: `Bearer ${this.config.apiKey ?? ''}`,
    };
    if (this.config.organizationId) {
      headers['OpenAI-Organization'] = this.config.organizationId;
    }
    return headers;
  }

  private buildRequestBody(
    request: ChatRequest,
    stream: boolean,
  ): Record<string, unknown> {
    const body: Record<string, unknown> = {
      model: request.model,
      messages: request.messages.map((m) => this.formatMessage(m)),
      stream,
    };

    if (request.temperature !== undefined) body['temperature'] = request.temperature;
    if (request.maxTokens !== undefined) body['max_tokens'] = request.maxTokens;
    if (request.stop) body['stop'] = request.stop;
    if (request.tools?.length) body['tools'] = request.tools.map((t) => this.formatTool(t));
    if (stream) body['stream_options'] = { include_usage: true };

    return body;
  }

  private formatMessage(msg: Message): Record<string, unknown> {
    const formatted: Record<string, unknown> = {
      role: msg.role,
      content: msg.content,
    };
    if (msg.toolCallId) formatted['tool_call_id'] = msg.toolCallId;
    if (msg.toolCalls?.length) {
      formatted['tool_calls'] = msg.toolCalls.map((tc) => ({
        id: tc.id,
        type: 'function',
        function: { name: tc.name, arguments: tc.arguments },
      }));
    }
    return formatted;
  }

  private formatTool(tool: ToolDefinition): Record<string, unknown> {
    return {
      type: 'function',
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      },
    };
  }

  private mapFinishReason(reason: string | null | undefined): FinishReason | undefined {
    if (!reason) return undefined;
    switch (reason) {
      case 'stop':
        return 'stop';
      case 'length':
        return 'length';
      case 'tool_calls':
      case 'function_call':
        return 'tool_calls';
      case 'content_filter':
        return 'content_filter';
      default:
        return 'stop';
    }
  }
}

// ── OpenAI-specific response types (internal) ─────────────────────────────

interface OpenAIStreamChunk {
  choices?: Array<{
    delta: {
      content?: string;
      tool_calls?: Array<{
        id?: string;
        function?: { name?: string; arguments?: string };
      }>;
    };
    finish_reason: string | null;
  }>;
}

interface OpenAICompletionResponse {
  model: string;
  choices: Array<{
    message: {
      content: string | null;
      tool_calls?: Array<{
        id: string;
        function: { name: string; arguments: string };
      }>;
    };
    finish_reason: string;
  }>;
  usage: {
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
}
