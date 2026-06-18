/**
 * @arc-wise/core — Lightweight token estimator
 *
 * Provides a fast, dependency-free token count estimate.
 * This is intentionally approximate — we avoid bundling tiktoken (which
 * is 3+ MB of WASM) in a browser extension.
 *
 * The heuristic is calibrated against GPT-4 tokenisation:
 *   ~1 token ≈ 4 characters for English text
 *   ~1 token ≈ ¾ of a word
 *
 * @module utils/tokenizer
 */

/**
 * Estimate the number of tokens in a string.
 *
 * Uses a character-count heuristic that is within ~10 % of the true
 * GPT-4 / Claude token count for typical English text.
 *
 * @param text - The input text to estimate.
 * @returns Estimated token count (always ≥ 0).
 *
 * @example
 * ```ts
 * const tokens = estimateTokens('Hello, world!');
 * // tokens ≈ 4
 * ```
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;

  // Primary heuristic: ~4 chars per token for mixed content.
  // Adjust for non-ASCII (CJK, emoji) which tend to use more tokens.
  let charCount = 0;
  let nonAsciiCount = 0;

  for (let i = 0; i < text.length; i++) {
    charCount++;
    if (text.charCodeAt(i) > 127) {
      nonAsciiCount++;
    }
  }

  // Non-ASCII characters average ~1.5 tokens each; ASCII ≈ 0.25 tokens each.
  const asciiCount = charCount - nonAsciiCount;
  const estimated = asciiCount / 4 + nonAsciiCount * 1.5;

  return Math.max(1, Math.ceil(estimated));
}

/**
 * Estimate tokens for an array of chat messages.
 *
 * Accounts for the ~4 tokens of overhead per message that the chat
 * format introduces (role tokens, delimiters).
 *
 * @param messages - Array of `{ role, content }` message objects.
 * @returns Total estimated token count.
 */
export function estimateMessagesTokens(
  messages: ReadonlyArray<{ role: string; content: string }>,
): number {
  // Per-message overhead: <|im_start|>{role}\n ... \n<|im_end|> ≈ 4 tokens
  const MESSAGE_OVERHEAD = 4;
  // Priming overhead for the reply
  const REPLY_PRIMING = 3;

  let total = 0;
  for (const msg of messages) {
    total += MESSAGE_OVERHEAD;
    total += estimateTokens(msg.role);
    total += estimateTokens(msg.content);
  }
  total += REPLY_PRIMING;

  return total;
}
