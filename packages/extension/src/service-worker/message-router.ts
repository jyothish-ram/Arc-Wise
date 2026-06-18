/* ──────────────────────────────────────────────────────────────────────────────
 * Message Router — Type-safe message dispatch
 *
 * Routes incoming runtime messages to registered handlers based on
 * discriminated union type field. Handles async responses correctly.
 * ────────────────────────────────────────────────────────────────────────── */

import type { ExtensionMessage, MessageType } from '../types';

type MessageHandler = (
  message: ExtensionMessage,
  sender: chrome.runtime.MessageSender
) => Promise<void> | void;

export class MessageRouter {
  private handlers = new Map<MessageType, MessageHandler>();

  /**
   * Register a handler for a specific message type.
   */
  register(type: MessageType, handler: MessageHandler): void {
    this.handlers.set(type, handler);
  }

  /**
   * Remove a handler for a message type.
   */
  unregister(type: MessageType): void {
    this.handlers.delete(type);
  }

  /**
   * Route an incoming message to the appropriate handler.
   * Called from chrome.runtime.onMessage.addListener.
   *
   * Returns true to keep the message channel open for async responses.
   */
  route(
    message: ExtensionMessage,
    sender: chrome.runtime.MessageSender,
    sendResponse: (response?: unknown) => void
  ): boolean {
    if (!message || typeof message.type !== 'string') {
      return false;
    }

    const handler = this.handlers.get(message.type);
    if (!handler) {
      return false;
    }

    // Execute handler asynchronously
    (async () => {
      try {
        await handler(message, sender);
        sendResponse({ ok: true });
      } catch (error) {
        const errorMessage =
          error instanceof Error ? error.message : 'Unknown error';
        console.error(
          `[Arc-Wise] Error handling ${message.type}:`,
          errorMessage
        );
        sendResponse({ ok: false, error: errorMessage });
      }
    })();

    // Return true to indicate we will respond asynchronously
    return true;
  }

  /**
   * Check if a handler exists for a message type.
   */
  has(type: MessageType): boolean {
    return this.handlers.has(type);
  }

  /**
   * Get all registered message types.
   */
  get registeredTypes(): MessageType[] {
    return Array.from(this.handlers.keys());
  }
}
