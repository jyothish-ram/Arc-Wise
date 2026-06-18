/**
 * @arc-wise/core — Anthropic provider adapter
 *
 * Supports Claude Sonnet 4, Opus 4, and Haiku via the Messages API
 * with streaming and tool use.
 *
 * @module providers/anthropic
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
import { ANTHROPIC_MODELS } from '../constants.js';
import { parseSSEStream } from '../utils/streaming.js';
import { ProviderError } from '../utils/errors.js';
import { BaseProvider } from './base.js';

/** Default Anthropic API base URL. */
const DEFAULT_BASE_URL = 'https://api.anthropic.com/v1';

/** Current Anthropic API version. */
const API_VERSION = '2023-06-01';

/**
 * Anthropic Messages API adapter.
 *
 * @example
 * ```ts
 * const provider = new AnthropicProvider({
 *   providerId: 'anthropic',
 *   apiKey: 'sk-ant-...',
 *   defaultModel: 'claude-sonnet-4-20250514',
 * });
 * ```
 */
export class AnthropicProvider extends BaseProvider {
  readonly providerId: ProviderId = 'anthropic';
  readonly displayName = 'Anthropic';
  readonly models: ReadonlyArray<ModelConfig> = ANTHROPIC_MODELS;

  constructor(config: ProviderConfig) {
    super(config);
  }

  /** @inheritdoc */
  async *chat(request: ChatRequest): AsyncIterable<ChatChunk> {
    const url = `${this.baseUrl}/messages`;
    const body = this.buildRequestBody(request, true);

    const response = await this.fetchWithErrorHandling(url, {
      method: 'POST',
      headers: this.buildAuthHeaders(),
      body: JSON.stringify(body),
      signal: request.signal,
    });

    const requestId = crypto.randomUUID();

    // Anthropic streams events with different types
    // (message_start, content_block_start, content_block_delta, message_delta, message_stop)
    let currentToolCallId = '';
    let currentToolName = '';
    let toolInputBuffer = '';

    for await (const event of parseSSEStream(response, request.signal)) {
      if (event.data === '[DONE]') break;

      let parsed: AnthropicStreamEvent;
      try {
        parsed = JSON.parse(event.data) as AnthropicStreamEvent;
      } catch {
        continue;
      }

      switch (parsed.type) {
        case 'content_block_start': {
          if (parsed.content_block?.type === 'tool_use') {
            currentToolCallId = parsed.content_block.id ?? '';
            currentToolName = parsed.content_block.name ?? '';
            toolInputBuffer = '';
          }
          break;
        }
        case 'content_block_delta': {
          const delta = parsed.delta;
          if (delta?.type === 'text_delta') {
            yield {
              content: delta.text ?? '',
              requestId,
            };
          } else if (delta?.type === 'input_json_delta') {
            toolInputBuffer += delta.partial_json ?? '';
          }
          break;
        }
        case 'content_block_stop': {
          // If we were accumulating a tool call, yield it now
          if (currentToolCallId) {
            yield {
              content: '',
              requestId,
              toolCalls: [
                {
                  id: currentToolCallId,
                  name: currentToolName,
                  arguments: toolInputBuffer,
                },
              ],
            };
            currentToolCallId = '';
            currentToolName = '';
            toolInputBuffer = '';
          }
          break;
        }
        case 'message_delta': {
          if (parsed.delta?.stop_reason) {
            yield {
              content: '',
              requestId,
              finishReason: this.mapFinishReason(parsed.delta.stop_reason),
            };
          }
          break;
        }
        // message_start, message_stop, ping — no action needed
      }
    }
  }

  /** @inheritdoc */
  async complete(request: ChatRequest): Promise<ChatResponse> {
    const url = `${this.baseUrl}/messages`;
    const body = this.buildRequestBody(request, false);

    const response = await this.fetchWithErrorHandling(url, {
      method: 'POST',
      headers: this.buildAuthHeaders(),
      body: JSON.stringify(body),
      signal: request.signal,
    });

    const data = (await response.json()) as AnthropicMessageResponse;

    // Extract text content and tool calls from content blocks
    let textContent = '';
    const toolCalls: ToolCall[] = [];

    for (const block of data.content) {
      if (block.type === 'text') {
        textContent += block.text;
      } else if (block.type === 'tool_use') {
        toolCalls.push({
          id: block.id,
          name: block.name,
          arguments: JSON.stringify(block.input),
        });
      }
    }

    return {
      content: textContent,
      model: data.model,
      usage: {
        promptTokens: data.usage.input_tokens,
        completionTokens: data.usage.output_tokens,
        totalTokens: data.usage.input_tokens + data.usage.output_tokens,
      },
      finishReason: this.mapFinishReason(data.stop_reason) ?? 'stop',
      toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
    };
  }

  /** @inheritdoc */
  async validateKey(): Promise<boolean> {
    try {
      const url = `${this.baseUrl}/messages`;
      const body = {
        model: this.config.defaultModel,
        max_tokens: 1,
        messages: [{ role: 'user', content: 'Hi' }],
      };

      await this.fetchWithErrorHandling(url, {
        method: 'POST',
        headers: this.buildAuthHeaders(),
        body: JSON.stringify(body),
      });
      return true;
    } catch (error) {
      if (error instanceof ProviderError) {
        if (error.code === 'UNAUTHORIZED' || error.code === 'FORBIDDEN') {
          return false;
        }
        return true;
      }
      return false;
    }
  }

  // ── Private helpers ────────────────────────────────────────────────────

  private get baseUrl(): string {
    return this.config.baseUrl ?? DEFAULT_BASE_URL;
  }

  private buildAuthHeaders(): Record<string, string> {
    return {
      ...this.buildHeaders(),
      'x-api-key': this.config.apiKey ?? '',
      'anthropic-version': API_VERSION,
    };
  }

  private buildRequestBody(
    request: ChatRequest,
    stream: boolean,
  ): Record<string, unknown> {
    // Anthropic separates system messages from the conversation
    const { systemPrompt, conversationMessages } = this.separateSystemMessages(request.messages);

    const body: Record<string, unknown> = {
      model: request.model,
      messages: conversationMessages.map((m) => this.formatMessage(m)),
      max_tokens: request.maxTokens ?? 4096,
      stream,
    };

    if (systemPrompt) body['system'] = systemPrompt;
    if (request.temperature !== undefined) body['temperature'] = request.temperature;
    if (request.stop) body['stop_sequences'] = request.stop;
    if (request.tools?.length) body['tools'] = request.tools.map((t) => this.formatTool(t));

    return body;
  }

  /**
   * Anthropic requires the system prompt to be a top-level field, not
   * a message in the conversation array.
   */
  private separateSystemMessages(
    messages: ReadonlyArray<Message>,
  ): { systemPrompt: string; conversationMessages: ReadonlyArray<Message> } {
    const systemParts: string[] = [];
    const conversation: Message[] = [];

    for (const msg of messages) {
      if (msg.role === 'system') {
        systemParts.push(msg.content);
      } else {
        conversation.push(msg);
      }
    }

    return {
      systemPrompt: systemParts.join('\n\n'),
      conversationMessages: conversation,
    };
  }

  private formatMessage(msg: Message): Record<string, unknown> {
    // Anthropic uses 'content' as an array of content blocks or a string
    if (msg.role === 'tool') {
      return {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: msg.toolCallId,
            content: msg.content,
          },
        ],
      };
    }

    if (msg.toolCalls?.length) {
      const content: Array<Record<string, unknown>> = [];
      if (msg.content) {
        content.push({ type: 'text', text: msg.content });
      }
      for (const tc of msg.toolCalls) {
        content.push({
          type: 'tool_use',
          id: tc.id,
          name: tc.name,
          input: JSON.parse(tc.arguments),
        });
      }
      return { role: msg.role, content };
    }

    return { role: msg.role, content: msg.content };
  }

  private formatTool(tool: ToolDefinition): Record<string, unknown> {
    return {
      name: tool.name,
      description: tool.description,
      input_schema: tool.parameters,
    };
  }

  private mapFinishReason(reason: string | null | undefined): FinishReason | undefined {
    if (!reason) return undefined;
    switch (reason) {
      case 'end_turn':
      case 'stop_sequence':
        return 'stop';
      case 'max_tokens':
        return 'length';
      case 'tool_use':
        return 'tool_calls';
      default:
        return 'stop';
    }
  }
}

// ── Anthropic-specific response types (internal) ──────────────────────────

interface AnthropicStreamEvent {
  type: string;
  content_block?: {
    type: string;
    id?: string;
    name?: string;
    text?: string;
  };
  delta?: {
    type?: string;
    text?: string;
    partial_json?: string;
    stop_reason?: string;
  };
}

interface AnthropicMessageResponse {
  model: string;
  content: Array<{
    type: string;
    text?: string;
    id: string;
    name: string;
    input: unknown;
  }>;
  stop_reason: string;
  usage: {
    input_tokens: number;
    output_tokens: number;
  };
}
