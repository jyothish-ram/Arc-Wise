/**
 * @arc-wise/core — Google Gemini provider adapter
 *
 * Supports Gemini 2.5 Pro/Flash via the Generative Language API
 * (API-key authentication, no OAuth required).
 *
 * @module providers/gemini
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
import { GEMINI_MODELS } from '../constants.js';
import { ProviderError } from '../utils/errors.js';
import { BaseProvider } from './base.js';

/** Default Gemini API base URL. */
const DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';

/**
 * Google Gemini Generative Language API adapter.
 *
 * Uses the REST API with API-key authentication (query parameter).
 */
export class GeminiProvider extends BaseProvider {
  readonly providerId: ProviderId = 'gemini';
  readonly displayName = 'Google Gemini';
  readonly models: ReadonlyArray<ModelConfig> = GEMINI_MODELS;

  constructor(config: ProviderConfig) {
    super(config);
  }

  /** @inheritdoc */
  async *chat(request: ChatRequest): AsyncIterable<ChatChunk> {
    const url = `${this.baseUrl}/models/${request.model}:streamGenerateContent?alt=sse&key=${this.config.apiKey ?? ''}`;
    const body = this.buildRequestBody(request);

    const response = await this.fetchWithErrorHandling(url, {
      method: 'POST',
      headers: this.buildHeaders(),
      body: JSON.stringify(body),
      signal: request.signal,
    });

    const requestId = crypto.randomUUID();
    const reader = response.body?.getReader();
    if (!reader) {
      throw new ProviderError('EMPTY_RESPONSE', 'Gemini returned no body', undefined, 'gemini');
    }

    const decoder = new TextDecoder();
    let buffer = '';

    try {
      while (true) {
        if (request.signal?.aborted) break;
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data: ')) continue;

          const jsonStr = trimmed.slice(6);
          if (jsonStr === '[DONE]') break;

          let parsed: GeminiStreamResponse;
          try {
            parsed = JSON.parse(jsonStr) as GeminiStreamResponse;
          } catch {
            continue;
          }

          const candidate = parsed.candidates?.[0];
          if (!candidate?.content?.parts) continue;

          for (const part of candidate.content.parts) {
            if (part.text !== undefined) {
              yield {
                content: part.text,
                requestId,
                finishReason: this.mapFinishReason(candidate.finishReason),
              };
            } else if (part.functionCall) {
              yield {
                content: '',
                requestId,
                toolCalls: [
                  {
                    id: crypto.randomUUID(),
                    name: part.functionCall.name,
                    arguments: JSON.stringify(part.functionCall.args),
                  },
                ],
              };
            }
          }
        }
      }
    } finally {
      reader.releaseLock();
    }
  }

  /** @inheritdoc */
  async complete(request: ChatRequest): Promise<ChatResponse> {
    const url = `${this.baseUrl}/models/${request.model}:generateContent?key=${this.config.apiKey ?? ''}`;
    const body = this.buildRequestBody(request);

    const response = await this.fetchWithErrorHandling(url, {
      method: 'POST',
      headers: this.buildHeaders(),
      body: JSON.stringify(body),
      signal: request.signal,
    });

    const data = (await response.json()) as GeminiResponse;
    const candidate = data.candidates?.[0];
    if (!candidate?.content?.parts) {
      throw new ProviderError('EMPTY_RESPONSE', 'Gemini returned no candidates', undefined, 'gemini');
    }

    let textContent = '';
    const toolCalls: ToolCall[] = [];

    for (const part of candidate.content.parts) {
      if (part.text !== undefined) {
        textContent += part.text;
      } else if (part.functionCall) {
        toolCalls.push({
          id: crypto.randomUUID(),
          name: part.functionCall.name,
          arguments: JSON.stringify(part.functionCall.args),
        });
      }
    }

    const usage = data.usageMetadata;

    return {
      content: textContent,
      model: request.model,
      usage: {
        promptTokens: usage?.promptTokenCount ?? 0,
        completionTokens: usage?.candidatesTokenCount ?? 0,
        totalTokens: usage?.totalTokenCount ?? 0,
      },
      finishReason: this.mapFinishReason(candidate.finishReason) ?? 'stop',
      toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
    };
  }

  /** @inheritdoc */
  async validateKey(): Promise<boolean> {
    try {
      const url = `${this.baseUrl}/models?key=${this.config.apiKey ?? ''}`;
      await this.fetchWithErrorHandling(url, {
        method: 'GET',
        headers: this.buildHeaders(),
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

  private buildRequestBody(request: ChatRequest): Record<string, unknown> {
    const { systemInstruction, contents } = this.convertMessages(request.messages);

    const body: Record<string, unknown> = { contents };

    if (systemInstruction) {
      body['system_instruction'] = { parts: [{ text: systemInstruction }] };
    }

    const generationConfig: Record<string, unknown> = {};
    if (request.temperature !== undefined) generationConfig['temperature'] = request.temperature;
    if (request.maxTokens !== undefined) generationConfig['maxOutputTokens'] = request.maxTokens;
    if (request.stop) generationConfig['stopSequences'] = request.stop;

    if (Object.keys(generationConfig).length > 0) {
      body['generationConfig'] = generationConfig;
    }

    if (request.tools?.length) {
      body['tools'] = [{ functionDeclarations: request.tools.map((t) => this.formatTool(t)) }];
    }

    return body;
  }

  /**
   * Convert Arc-Wise messages to Gemini's `contents` format.
   * System messages become the top-level `system_instruction`.
   */
  private convertMessages(
    messages: ReadonlyArray<Message>,
  ): { systemInstruction: string; contents: Array<Record<string, unknown>> } {
    const systemParts: string[] = [];
    const contents: Array<Record<string, unknown>> = [];

    for (const msg of messages) {
      if (msg.role === 'system') {
        systemParts.push(msg.content);
        continue;
      }

      const role = msg.role === 'assistant' ? 'model' : 'user';

      if (msg.role === 'tool') {
        // Function response goes back as a user message with functionResponse part
        contents.push({
          role: 'user',
          parts: [
            {
              functionResponse: {
                name: msg.toolCallId ?? 'unknown',
                response: { result: msg.content },
              },
            },
          ],
        });
      } else if (msg.toolCalls?.length) {
        const parts: Array<Record<string, unknown>> = [];
        if (msg.content) parts.push({ text: msg.content });
        for (const tc of msg.toolCalls) {
          parts.push({
            functionCall: {
              name: tc.name,
              args: JSON.parse(tc.arguments),
            },
          });
        }
        contents.push({ role, parts });
      } else {
        contents.push({ role, parts: [{ text: msg.content }] });
      }
    }

    return {
      systemInstruction: systemParts.join('\n\n'),
      contents,
    };
  }

  private formatTool(tool: ToolDefinition): Record<string, unknown> {
    return {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    };
  }

  private mapFinishReason(reason: string | undefined): FinishReason | undefined {
    if (!reason) return undefined;
    switch (reason) {
      case 'STOP':
        return 'stop';
      case 'MAX_TOKENS':
        return 'length';
      case 'SAFETY':
        return 'content_filter';
      default:
        return 'stop';
    }
  }
}

// ── Gemini-specific response types (internal) ─────────────────────────────

interface GeminiPart {
  text?: string;
  functionCall?: { name: string; args: Record<string, unknown> };
}

interface GeminiStreamResponse {
  candidates?: Array<{
    content?: { parts?: GeminiPart[] };
    finishReason?: string;
  }>;
}

interface GeminiResponse extends GeminiStreamResponse {
  usageMetadata?: {
    promptTokenCount: number;
    candidatesTokenCount: number;
    totalTokenCount: number;
  };
}
