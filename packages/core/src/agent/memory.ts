/**
 * @arc-wise/core — Conversation memory
 *
 * Manages the conversation history for the agent, including
 * persistence to `chrome.storage.local`, token-aware truncation,
 * and optional summarisation.
 *
 * @module agent/memory
 */

import type { AIProvider, ChatRequest, Message } from '../types.js';
import { MAX_MEMORY_ENTRIES, STORAGE_KEYS } from '../constants.js';
import { estimateTokens } from '../utils/tokenizer.js';

/**
 * Thin wrapper around `chrome.storage.local` for testability.
 */
class MemoryStorage {
  private readonly fallback = new Map<string, unknown>();

  private get isAvailable(): boolean {
    return typeof chrome !== 'undefined' && !!chrome?.storage?.local;
  }

  async get<T>(key: string): Promise<T | undefined> {
    if (this.isAvailable) {
      const result = await chrome.storage.local.get(key);
      return result[key] as T | undefined;
    }
    return this.fallback.get(key) as T | undefined;
  }

  async set(key: string, value: unknown): Promise<void> {
    if (this.isAvailable) {
      await chrome.storage.local.set({ [key]: value });
    } else {
      this.fallback.set(key, value);
    }
  }

  async remove(key: string): Promise<void> {
    if (this.isAvailable) {
      await chrome.storage.local.remove(key);
    } else {
      this.fallback.delete(key);
    }
  }
}

/** Configuration for conversation memory. */
export interface MemoryConfig {
  /** Maximum number of messages to retain in history. */
  readonly maxMessages: number;
  /** Maximum total tokens before truncation kicks in. */
  readonly maxTokens: number;
  /** Whether to persist history to chrome.storage. */
  readonly persist: boolean;
  /** Storage key for this memory instance. */
  readonly storageKey: string;
}

const DEFAULT_MEMORY_CONFIG: MemoryConfig = {
  maxMessages: MAX_MEMORY_ENTRIES,
  maxTokens: 32_000,
  persist: true,
  storageKey: STORAGE_KEYS.CONVERSATION_MEMORY,
};

/**
 * Manages conversation history with token-aware truncation
 * and optional persistence.
 *
 * @example
 * ```ts
 * const memory = new ConversationMemory();
 * await memory.load();
 *
 * memory.addMessage({ role: 'user', content: 'Hello!' });
 * memory.addMessage({ role: 'assistant', content: 'Hi there!' });
 *
 * const history = memory.getHistory();
 * // → [{ role: 'user', content: 'Hello!' }, { role: 'assistant', content: 'Hi there!' }]
 * ```
 */
export class ConversationMemory {
  private readonly config: MemoryConfig;
  private readonly storage = new MemoryStorage();
  private messages: Message[] = [];

  constructor(config?: Partial<MemoryConfig>) {
    this.config = { ...DEFAULT_MEMORY_CONFIG, ...config };
  }

  /**
   * Load persisted history from storage.
   */
  async load(): Promise<void> {
    if (!this.config.persist) return;

    const stored = await this.storage.get<Message[]>(this.config.storageKey);
    if (stored && Array.isArray(stored)) {
      this.messages = stored;
    }
  }

  /**
   * Add a message to the conversation history.
   *
   * Automatically truncates if the history exceeds configured limits.
   *
   * @param message - The message to add.
   */
  addMessage(message: Message): void {
    this.messages.push(message);
    this.truncateIfNeeded();
  }

  /**
   * Add multiple messages at once.
   *
   * @param messages - Messages to add.
   */
  addMessages(messages: ReadonlyArray<Message>): void {
    this.messages.push(...messages);
    this.truncateIfNeeded();
  }

  /**
   * Get the full conversation history.
   *
   * @returns A copy of the messages array.
   */
  getHistory(): ReadonlyArray<Message> {
    return [...this.messages];
  }

  /**
   * Get the conversation history truncated to fit within a token budget.
   *
   * Always keeps the system message (if any) and the most recent messages.
   *
   * @param maxTokens - Maximum token budget.
   * @returns Truncated messages that fit within the budget.
   */
  getHistoryWithinBudget(maxTokens: number): ReadonlyArray<Message> {
    if (this.messages.length === 0) return [];

    // Separate system messages (always kept)
    const systemMessages = this.messages.filter((m) => m.role === 'system');
    const nonSystemMessages = this.messages.filter((m) => m.role !== 'system');

    let tokenBudget = maxTokens;

    // Reserve tokens for system messages
    for (const msg of systemMessages) {
      tokenBudget -= estimateTokens(msg.content) + 4; // +4 for message overhead
    }

    // Add non-system messages from most recent, until budget is exhausted
    const selected: Message[] = [];
    for (let i = nonSystemMessages.length - 1; i >= 0; i--) {
      const msg = nonSystemMessages[i]!;
      const msgTokens = estimateTokens(msg.content) + 4;
      if (tokenBudget - msgTokens < 0) break;
      tokenBudget -= msgTokens;
      selected.unshift(msg);
    }

    return [...systemMessages, ...selected];
  }

  /**
   * Get the number of messages in history.
   */
  get length(): number {
    return this.messages.length;
  }

  /**
   * Estimate the total token count of the current history.
   */
  estimateTotalTokens(): number {
    return this.messages.reduce(
      (total, msg) => total + estimateTokens(msg.content) + 4,
      0,
    );
  }

  /**
   * Generate a summary of the conversation using an AI provider.
   *
   * Useful for long conversations that need to be condensed before
   * continuing.
   *
   * @param provider - AI provider to use for summarisation.
   * @param model - Model ID.
   * @returns A summary string.
   */
  async summarize(provider: AIProvider, model: string): Promise<string> {
    if (this.messages.length === 0) return '';

    const conversationText = this.messages
      .filter((m) => m.role !== 'system')
      .map((m) => `${m.role}: ${m.content}`)
      .join('\n');

    const request: ChatRequest = {
      model,
      messages: [
        {
          role: 'system',
          content:
            'Summarize the following conversation concisely, preserving key facts, decisions, and context needed to continue the conversation. Be factual and brief.',
        },
        {
          role: 'user',
          content: conversationText,
        },
      ],
      temperature: 0.3,
      maxTokens: 1024,
    };

    const response = await provider.complete(request);
    return response.content;
  }

  /**
   * Replace the conversation history with a summary message.
   *
   * This is useful for long-running conversations: summarise the
   * history, then continue with the summary as context.
   *
   * @param provider - AI provider for summarisation.
   * @param model - Model ID.
   */
  async compactWithSummary(provider: AIProvider, model: string): Promise<void> {
    const summary = await this.summarize(provider, model);
    const systemMessages = this.messages.filter((m) => m.role === 'system');

    this.messages = [
      ...systemMessages,
      {
        role: 'system',
        content: `Previous conversation summary:\n${summary}`,
      },
    ];

    await this.persist();
  }

  /**
   * Clear all conversation history.
   */
  async clear(): Promise<void> {
    this.messages = [];
    if (this.config.persist) {
      await this.storage.remove(this.config.storageKey);
    }
  }

  /**
   * Persist the current history to storage.
   */
  async persist(): Promise<void> {
    if (!this.config.persist) return;
    await this.storage.set(this.config.storageKey, this.messages);
  }

  // ── Private helpers ────────────────────────────────────────────────────

  /**
   * Truncate history if it exceeds size limits.
   * Keeps system messages and the most recent non-system messages.
   */
  private truncateIfNeeded(): void {
    // Truncate by message count
    if (this.messages.length > this.config.maxMessages) {
      const systemMessages = this.messages.filter((m) => m.role === 'system');
      const nonSystemMessages = this.messages.filter((m) => m.role !== 'system');
      const keepCount = this.config.maxMessages - systemMessages.length;
      this.messages = [
        ...systemMessages,
        ...nonSystemMessages.slice(-keepCount),
      ];
    }

    // Truncate by token count
    while (
      this.messages.length > 1 &&
      this.estimateTotalTokens() > this.config.maxTokens
    ) {
      // Remove the oldest non-system message
      const firstNonSystem = this.messages.findIndex((m) => m.role !== 'system');
      if (firstNonSystem === -1) break;
      this.messages.splice(firstNonSystem, 1);
    }
  }
}
