/**
 * @arc-wise/core — Ollama provider adapter
 *
 * Supports locally-running Ollama models via the `/api/chat` endpoint.
 * All inference is on-device — no API key required.
 *
 * @module providers/ollama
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
import { OLLAMA_MODELS } from '../constants.js';
import { ProviderError } from '../utils/errors.js';
import { estimateTokens } from '../utils/tokenizer.js';
import { BaseProvider } from './base.js';

/** Default Ollama base URL. */
const DEFAULT_BASE_URL = 'http://localhost:11434';

/**
 * Ollama local inference adapter.
 *
 * Communicates with the Ollama HTTP API running on the user's machine.
 * Models are pulled and managed via the Ollama CLI.
 */
export class OllamaProvider extends BaseProvider {
  readonly providerId: ProviderId = 'ollama';
  readonly displayName = 'Ollama (Local)';
  readonly models: ReadonlyArray<ModelConfig> = OLLAMA_MODELS;

  constructor(config: ProviderConfig) {
    super(config);
  }

  /**
   * Discover models currently available in the local Ollama instance.
   *
   * @returns Array of model names (e.g. ["llama3.1", "mistral"]).
   */
  async listLocalModels(): Promise<string[]> {
    try {
      const url = `${this.baseUrl}/api/tags`;
      const response = await this.fetchWithErrorHandling(url, { method: 'GET' });
      const data = (await response.json()) as { models: Array<{ name: string }> };
      return data.models.map((m) => m.name);
    } catch {
      return [];
    }
  }

  /** @inheritdoc */
  async *chat(request: ChatRequest): AsyncIterable<ChatChunk> {
    const url = `${this.baseUrl}/api/chat`;
    const body = this.buildRequestBody(request, true);

    const response = await this.fetchWithErrorHandling(url, {
      method: 'POST',
      headers: this.buildHeaders(),
      body: JSON.stringify(body),
      signal: request.signal,
    });

    const requestId = crypto.randomUUID();
    const reader = response.body?.getReader();
    if (!reader) {
      throw new ProviderError('EMPTY_RESPONSE', 'Ollama returned no body', undefined, 'ollama');
    }

    const decoder = new TextDecoder();
    let buffer = '';

    try {
      while (true) {
        if (request.signal?.aborted) break;
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });

        // Ollama streams newline-delimited JSON (NDJSON)
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;

          let parsed: OllamaStreamChunk;
          try {
            parsed = JSON.parse(trimmed) as OllamaStreamChunk;
          } catch {
            continue;
          }

          const content = parsed.message?.content ?? '';
          const toolCalls = this.extractToolCalls(parsed);

          yield {
            content,
            requestId,
            finishReason: parsed.done ? 'stop' : undefined,
            toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
          };
        }
      }
    } finally {
      reader.releaseLock();
    }
  }

  /** @inheritdoc */
  async complete(request: ChatRequest): Promise<ChatResponse> {
    const url = `${this.baseUrl}/api/chat`;
    const body = this.buildRequestBody(request, false);

    const response = await this.fetchWithErrorHandling(url, {
      method: 'POST',
      headers: this.buildHeaders(),
      body: JSON.stringify(body),
      signal: request.signal,
    });

    const data = (await response.json()) as OllamaCompletionResponse;
    const content = data.message?.content ?? '';
    const toolCalls = this.extractToolCalls(data);

    // Ollama doesn't always return token counts — estimate if missing
    const promptTokens = data.prompt_eval_count ?? estimateTokens(request.messages.map((m) => m.content).join(' '));
    const completionTokens = data.eval_count ?? estimateTokens(content);

    return {
      content,
      model: data.model ?? request.model,
      usage: {
        promptTokens,
        completionTokens,
        totalTokens: promptTokens + completionTokens,
      },
      finishReason: this.mapFinishReason(data.done_reason),
      toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
    };
  }

  /** @inheritdoc */
  async validateKey(): Promise<boolean> {
    // Ollama doesn't use API keys — just check if the server is running
    try {
      const url = `${this.baseUrl}/api/tags`;
      await this.fetchWithErrorHandling(url, { method: 'GET' });
      return true;
    } catch {
      return false;
    }
  }

  /** @override — local models are free. */
  estimateCost(): number {
    return 0;
  }

  // ── Private helpers ────────────────────────────────────────────────────

  private get baseUrl(): string {
    return this.config.baseUrl ?? DEFAULT_BASE_URL;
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

    const options: Record<string, unknown> = {};
    if (request.temperature !== undefined) options['temperature'] = request.temperature;
    if (request.maxTokens !== undefined) options['num_predict'] = request.maxTokens;
    if (request.stop) options['stop'] = request.stop;

    if (Object.keys(options).length > 0) {
      body['options'] = options;
    }

    if (request.tools?.length) {
      body['tools'] = request.tools.map((t) => this.formatTool(t));
    }

    return body;
  }

  private formatMessage(msg: Message): Record<string, unknown> {
    return {
      role: msg.role === 'tool' ? 'tool' : msg.role,
      content: msg.content,
    };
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

  private extractToolCalls(data: { message?: { tool_calls?: Array<OllamaToolCall> } }): ToolCall[] {
    if (!data.message?.tool_calls) return [];
    return data.message.tool_calls.map(
      (tc): ToolCall => ({
        id: crypto.randomUUID(),
        name: tc.function.name,
        arguments: JSON.stringify(tc.function.arguments),
      }),
    );
  }

  private mapFinishReason(reason: string | undefined): FinishReason {
    if (!reason) return 'stop';
    switch (reason) {
      case 'stop':
        return 'stop';
      case 'length':
        return 'length';
      default:
        return 'stop';
    }
  }
}

// ── Ollama-specific response types (internal) ─────────────────────────────

interface OllamaToolCall {
  function: { name: string; arguments: Record<string, unknown> };
}

interface OllamaStreamChunk {
  done: boolean;
  message?: {
    content?: string;
    tool_calls?: OllamaToolCall[];
  };
}

interface OllamaCompletionResponse {
  model?: string;
  done: boolean;
  done_reason?: string;
  message?: {
    content?: string;
    tool_calls?: OllamaToolCall[];
  };
  prompt_eval_count?: number;
  eval_count?: number;
}
