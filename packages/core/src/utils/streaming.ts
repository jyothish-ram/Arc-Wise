/**
 * @arc-wise/core — SSE stream parser
 *
 * Parses a `fetch` Response body as a Server-Sent Events stream,
 * yielding individual events as they arrive.
 *
 * This implementation reads the raw byte stream manually — no external
 * SSE library is required.
 *
 * @module utils/streaming
 */

/** A single parsed SSE event. */
export interface SSEEvent {
  /** The event type (from the `event:` field, defaults to "message"). */
  readonly event: string;
  /** The event data (from the `data:` field). */
  readonly data: string;
  /** Optional event ID (from the `id:` field). */
  readonly id?: string;
  /** Optional retry interval in ms (from the `retry:` field). */
  readonly retry?: number;
}

/**
 * Parse a `fetch` {@link Response} body as an SSE stream.
 *
 * @param response - The fetch Response whose body to parse.
 * @param signal - Optional AbortSignal to cancel the stream.
 * @returns An async iterable of {@link SSEEvent} objects.
 *
 * @throws {Error} If the response body is null.
 *
 * @example
 * ```ts
 * const res = await fetch(url, { headers });
 * for await (const event of parseSSEStream(res)) {
 *   if (event.data === '[DONE]') break;
 *   const chunk = JSON.parse(event.data);
 *   // ...
 * }
 * ```
 */
export async function* parseSSEStream(
  response: Response,
  signal?: AbortSignal,
): AsyncGenerator<SSEEvent, void, undefined> {
  const body = response.body;
  if (!body) {
    throw new Error('Response body is null — cannot parse SSE stream.');
  }

  const reader = body.getReader();
  const decoder = new TextDecoder();

  // Buffer for incomplete lines across chunks
  let buffer = '';

  // Current event being assembled
  let eventType = 'message';
  let dataLines: string[] = [];
  let eventId: string | undefined;
  let retryMs: number | undefined;

  try {
    while (true) {
      // Respect cancellation
      if (signal?.aborted) {
        break;
      }

      const { done, value } = await reader.read();

      if (done) {
        // Flush any remaining buffered event
        if (dataLines.length > 0) {
          yield {
            event: eventType,
            data: dataLines.join('\n'),
            id: eventId,
            retry: retryMs,
          };
        }
        break;
      }

      buffer += decoder.decode(value, { stream: true });

      // Process complete lines
      const lines = buffer.split('\n');
      // The last element may be an incomplete line — keep it in the buffer
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        // An empty line dispatches the current event
        if (line === '' || line === '\r') {
          if (dataLines.length > 0) {
            yield {
              event: eventType,
              data: dataLines.join('\n'),
              id: eventId,
              retry: retryMs,
            };
          }
          // Reset for next event
          eventType = 'message';
          dataLines = [];
          eventId = undefined;
          retryMs = undefined;
          continue;
        }

        // Lines starting with ':' are comments — ignore
        if (line.startsWith(':')) {
          continue;
        }

        // Parse field: value
        const colonIdx = line.indexOf(':');
        let field: string;
        let value_: string;

        if (colonIdx === -1) {
          // Field with no value
          field = line.replace(/\r$/, '');
          value_ = '';
        } else {
          field = line.slice(0, colonIdx).replace(/\r$/, '');
          // Spec: if first char after colon is a space, skip it
          value_ = line.slice(colonIdx + 1).replace(/\r$/, '');
          if (value_.startsWith(' ')) {
            value_ = value_.slice(1);
          }
        }

        switch (field) {
          case 'event':
            eventType = value_;
            break;
          case 'data':
            dataLines.push(value_);
            break;
          case 'id':
            eventId = value_;
            break;
          case 'retry': {
            const parsed = parseInt(value_, 10);
            if (!Number.isNaN(parsed)) {
              retryMs = parsed;
            }
            break;
          }
          // Unknown fields are ignored per spec
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}
