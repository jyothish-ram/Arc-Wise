/**
 * @arc-wise/core — Gemini Nano (on-device) provider adapter
 *
 * Uses Chrome's built-in `LanguageModel` API to run Gemini Nano
 * entirely on-device. No network requests, no API key, zero cost.
 *
 * This API is available in Chrome 131+ behind the Prompt API origin
 * trial / flag.
 *
 * @see https://developer.chrome.com/docs/ai/built-in
 * @module providers/gemini-nano
 */

import type {
  ChatChunk,
  ChatRequest,
  ChatResponse,
  ModelConfig,
  ProviderConfig,
  ProviderId,
} from '../types.js';
import { GEMINI_NANO_MODELS } from '../constants.js';
import { ProviderError } from '../utils/errors.js';
import { estimateTokens } from '../utils/tokenizer.js';
import { BaseProvider } from './base.js';

/**
 * Type declarations for Chrome's experimental `LanguageModel` API.
 * These are not yet in @types/chrome so we declare them locally.
 */
interface LanguageModelCapabilities {
  available: 'readily' | 'after-download' | 'no';
}

interface LanguageModelSession {
  prompt(input: string, options?: { signal?: AbortSignal }): Promise<string>;
  promptStreaming(input: string, options?: { signal?: AbortSignal }): ReadableStream<string>;
  destroy(): void;
}

interface LanguageModelFactory {
  capabilities(): Promise<LanguageModelCapabilities>;
  create(options?: {
    systemPrompt?: string;
    signal?: AbortSignal;
  }): Promise<LanguageModelSession>;
}

/** Access Chrome's LanguageModel API (may not exist). */
function getLanguageModel(): LanguageModelFactory | undefined {
  // The API surface has moved between Chrome versions; try known locations
  const g = globalThis as Record<string, unknown>;
  const ai = g['ai'] as Record<string, unknown> | undefined;
  if (ai?.['languageModel']) return ai['languageModel'] as LanguageModelFactory;
  
  // In extension contexts (e.g. Options page, Background script), it is exposed under chrome.aiOriginTrial
  const c = g['chrome'] as Record<string, unknown> | undefined;
  const aiOriginTrial = c?.['aiOriginTrial'] as Record<string, unknown> | undefined;
  if (aiOriginTrial?.['languageModel']) return aiOriginTrial['languageModel'] as LanguageModelFactory;
  
  return undefined;
}

/**
 * Gemini Nano on-device adapter.
 *
 * Runs entirely within the browser — no network calls, no cost.
 * Limited context window and capabilities compared to cloud models.
 */
export class GeminiNanoProvider extends BaseProvider {
  readonly providerId: ProviderId = 'gemini-nano';
  readonly displayName = 'Gemini Nano (On-Device)';
  readonly models: ReadonlyArray<ModelConfig> = GEMINI_NANO_MODELS;

  /** Cached session for reuse within a conversation. */
  private session: LanguageModelSession | null = null;

  constructor(config: ProviderConfig) {
    super(config);
  }

  /** @inheritdoc */
  async *chat(request: ChatRequest): AsyncIterable<ChatChunk> {
    const session = await this.getOrCreateSession(request);
    const prompt = this.messagesToPrompt(request);

    const requestId = crypto.randomUUID();
    const stream = session.promptStreaming(prompt, { signal: request.signal });
    const reader = stream.getReader();

    try {
      let prevText = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        // Chrome's promptStreaming yields cumulative text — compute delta
        const delta = value.startsWith(prevText) ? value.slice(prevText.length) : value;
        prevText = value;

        if (delta) {
          yield {
            content: delta,
            requestId,
          };
        }
      }

      // Final chunk with finish reason
      yield {
        content: '',
        requestId,
        finishReason: 'stop',
      };
    } finally {
      reader.releaseLock();
    }
  }

  /** @inheritdoc */
  async complete(request: ChatRequest): Promise<ChatResponse> {
    const session = await this.getOrCreateSession(request);
    const prompt = this.messagesToPrompt(request);

    const content = await session.prompt(prompt, { signal: request.signal });

    const promptTokens = estimateTokens(prompt);
    const completionTokens = estimateTokens(content);

    return {
      content,
      model: 'gemini-nano',
      usage: {
        promptTokens,
        completionTokens,
        totalTokens: promptTokens + completionTokens,
      },
      finishReason: 'stop',
    };
  }

  /** @inheritdoc */
  async validateKey(): Promise<boolean> {
    // No API key needed — check if the API is available
    return this.isAvailable();
  }

  /** @override — on-device inference is free. */
  estimateCost(): number {
    return 0;
  }

  /**
   * Check whether the Gemini Nano API is available in this browser.
   */
  async isAvailable(): Promise<boolean> {
    const lm = getLanguageModel();
    if (!lm) return false;

    try {
      const caps = await lm.capabilities();
      return caps.available === 'readily' || caps.available === 'after-download';
    } catch {
      return false;
    }
  }

  /**
   * Destroy the cached session and free resources.
   */
  destroySession(): void {
    if (this.session) {
      this.session.destroy();
      this.session = null;
    }
  }

  // ── Private helpers ────────────────────────────────────────────────────

  private async getOrCreateSession(request: ChatRequest): Promise<LanguageModelSession> {
    const lm = getLanguageModel();
    if (!lm) {
      throw new ProviderError(
        'NOT_AVAILABLE',
        'Gemini Nano is not available in this browser. Requires Chrome 131+ with the Prompt API enabled.',
        undefined,
        'gemini-nano',
      );
    }

    // Extract system prompt from messages
    const systemPrompt = request.messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n\n');

    // Create a fresh session (system prompt is set at creation time)
    if (this.session) {
      this.session.destroy();
    }

    this.session = await lm.create({
      systemPrompt: systemPrompt || undefined,
      signal: request.signal,
    });

    return this.session;
  }

  /**
   * Convert chat messages to a single prompt string.
   * Gemini Nano's session API takes a single string, not an array.
   */
  private messagesToPrompt(request: ChatRequest): string {
    const parts: string[] = [];

    for (const msg of request.messages) {
      if (msg.role === 'system') continue; // handled in session creation
      if (msg.role === 'user') {
        parts.push(`User: ${msg.content}`);
      } else if (msg.role === 'assistant') {
        parts.push(`Assistant: ${msg.content}`);
      }
    }

    return parts.join('\n\n');
  }
}
