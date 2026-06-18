/* ──────────────────────────────────────────────────────────────────────────────
 * AI Orchestrator — Routes AI requests to providers & streams responses
 *
 * Loads user's provider config from storage, calls the appropriate API,
 * and streams response chunks back to the side panel via runtime messages.
 * ────────────────────────────────────────────────────────────────────────── */

import type {
  AIRequestMessage,
  ProviderConfig,
  ProviderId,
  ConversationMessage,
} from '../types';

interface ProviderEndpoint {
  url: string;
  headers: Record<string, string>;
  buildBody: (
    messages: Array<{ role: string; content: string; screenshotBase64?: string }>,
    model: string,
    maxTokens: number,
    temperature: number
  ) => Record<string, unknown>;
  parseStream: (line: string) => string | null;
}

export class AIOrchestrator {
  /**
   * Handle an AI_REQUEST message: load config → call provider → stream back.
   */
  async handleAIRequest(
    message: AIRequestMessage,
    port: chrome.runtime.Port
  ): Promise<void> {
    const { prompt, history, context } = message;

    try {
      // 1. Load provider + model from settings (respects model routing)
      const { config, model, temperature, maxTokens } = await this.resolveProviderAndModel();
      if (!config) {
        this.sendError(port, 'No AI provider configured. Please add an API key in Settings.', 'NO_PROVIDER');
        return;
      }

      // 3. Build the message array
      const messages = this.buildMessages(history, prompt, context);

      // 4. Get the provider endpoint configuration
      const endpoint = this.getProviderEndpoint(config);
      if (!endpoint) {
        this.sendError(port, `Unsupported provider: ${config.id}`, 'UNSUPPORTED_PROVIDER');
        return;
      }

      // 5. Make the streaming API call
      await this.streamResponse(
        endpoint,
        messages,
        model,
        maxTokens,
        temperature,
        port
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'An unexpected error occurred';
      this.sendError(port, msg, 'UNKNOWN_ERROR');
    }
  }

  /**
   * Load the active provider configuration from chrome.storage.
   * Storage format: providers = [{ id, name, apiKey?, baseUrl?, enabled }]
   */
  private async resolveProviderAndModel(): Promise<{ config: ProviderConfig | null; model: string; temperature: number; maxTokens: number }> {
    const result = await chrome.storage.local.get(['providers', 'settings']);
    const providers: ProviderConfig[] = result.providers ?? [];
    const settings = result.settings ?? {};
    const LOCAL_PROVIDERS = new Set(['ollama', 'lmstudio', 'gemini-nano']);
    const isUsable = (p: ProviderConfig) => p.enabled && (p.apiKey || LOCAL_PROVIDERS.has(p.id));

    // Check model routing for 'default' task
    const modelRouting = settings.modelRouting as Record<string, { providerId?: string; modelId?: string }> | undefined;
    const defaultRoute = modelRouting?.['default'];

    let config: ProviderConfig | null = null;
    let model = '';

    // Priority 1: Model routing "default" provider
    if (defaultRoute?.providerId) {
      config = providers.find(p => p.id === defaultRoute.providerId && isUsable(p)) ?? null;
      model = defaultRoute.modelId ?? '';
    }

    // Priority 2: settings.defaultProvider
    if (!config && settings.defaultProvider) {
      config = providers.find(p => p.id === settings.defaultProvider && isUsable(p)) ?? null;
    }

    // Priority 3: any provider with an API key
    if (!config) {
      config = providers.find(p => p.enabled && p.apiKey) ?? null;
    }

    // Priority 4: any local provider
    if (!config) {
      config = providers.find(isUsable) ?? null;
    }

    if (!model && config) {
      model = this.getDefaultModel(config.id);
    }

    return { config, model: model || 'default', temperature: 0.7, maxTokens: 4096 };
  }

    /**
   * Get default model ID for a provider.
   */
  private getDefaultModel(providerId: ProviderId): string {
    const defaults: Record<string, string> = {
      openai: 'gpt-4o',
      anthropic: 'claude-sonnet-4-20250514',
      google: 'gemini-2.0-flash',
      gemini: 'gemini-2.0-flash',
      ollama: 'llama3',
      lmstudio: 'default',
      openrouter: 'openai/gpt-4o',
    };
    return defaults[providerId] ?? 'default';
  }

  private buildMessages(
    history: ConversationMessage[],
    prompt: string,
    context?: AIRequestMessage['context']
  ): any[] {
    const messages: any[] = [];

    // System message with context
    let systemContent = `You are Arc-Wise, an AI assistant built into the user's browser. You help users understand, summarize, and interact with web content. Be direct, accurate, and cite specific parts of the page when relevant. Respond in the same language the user writes in.
IMPORTANT: You have full access to the webpage the user is looking at. If the user asks "what's on my screen", "what am I looking at", or similar questions, answer directly using the "Page content" provided below. NEVER say you cannot see their screen or that you are a text-based AI. The injected context IS their screen.`;

    if (context) {
      systemContent += `\n\n## Current page\n- **URL:** ${context.url}\n- **Title:** ${context.title}`;
      if (context.description) {
        systemContent += `\n- **Description:** ${context.description}`;
      }
      if (context.selectedText) {
        systemContent += `\n\n## User's selected text\n"${context.selectedText}"`;
      }
      if (context.mainContent) {
        // Use more content for complex pages, less for simple ones
        const limit = context.mainContent.length > 20000 ? 10000 : 8000;
        const truncated = context.mainContent.substring(0, limit);
        const wasTruncated = context.mainContent.length > limit;
        systemContent += `\n\n## Page content${wasTruncated ? ' (truncated)' : ''}\n${truncated}`;
      }
    }

    messages.push({ role: 'system', content: systemContent });

    // Add conversation history (already includes the current user message at the end)
    if (history && history.length > 0) {
      for (const msg of history.slice(-20)) {
        messages.push({ role: msg.role, content: msg.content });
      }
      // Only append prompt if the last history message isn't the same prompt
      const lastMsg = history[history.length - 1];
      if (!lastMsg || lastMsg.content !== prompt || lastMsg.role !== 'user') {
        messages.push({ role: 'user', content: prompt });
      }
    } else {
      messages.push({ role: 'user', content: prompt });
    }

    // Attach screenshot to last user message if available
    if (context?.screenshotBase64) {
      const lastUserIdx = messages.map((m: { role: string }) => m.role).lastIndexOf('user');
      if (lastUserIdx !== -1) {
        messages[lastUserIdx].screenshotBase64 = context.screenshotBase64;
      }
    }

    // Deduplicate consecutive same-role messages (prevents Anthropic 400 errors)
    const deduped: typeof messages = [];
    for (const m of messages) {
      const prev = deduped[deduped.length - 1];
      if (prev && prev.role === m.role && m.role !== 'system') {
        prev.content += '\n\n' + m.content;
      } else {
        deduped.push({ ...m });
      }
    }
    return deduped;
  }

  /**
   * Get the endpoint configuration for a provider.
   */
  private getProviderEndpoint(
    config: ProviderConfig
  ): ProviderEndpoint | null {
    switch (config.id) {
      case 'openai':
      case 'openrouter':
        if (!config.apiKey) return null; // reject before sending empty auth header
        return {
          url:
            config.baseUrl ??
            (config.id === 'openrouter'
              ? 'https://openrouter.ai/api/v1/chat/completions'
              : 'https://api.openai.com/v1/chat/completions'),
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${config.apiKey}`,
          },
          buildBody: (messages, model, maxTokens, temperature) => ({
            model,
            messages: messages.map(m => {
              if (m.screenshotBase64 && m.role === 'user') {
                return {
                  role: m.role,
                  content: [
                    { type: 'text', text: m.content },
                    { type: 'image_url', image_url: { url: m.screenshotBase64 } }
                  ]
                };
              }
              return { role: m.role, content: m.content };
            }),
            max_tokens: maxTokens,
            temperature,
            stream: true,
          }),
          parseStream: (line) => {
            if (!line.startsWith('data: ')) return null;
            const data = line.slice(6).trim();
            if (data === '[DONE]') return null;
            try {
              const parsed = JSON.parse(data);
              return parsed.choices?.[0]?.delta?.content ?? null;
            } catch {
              return null;
            }
          },
        };

      case 'anthropic':
        if (!config.apiKey) return null; // never send empty x-api-key header
        return {
          url: config.baseUrl ?? 'https://api.anthropic.com/v1/messages',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': config.apiKey,
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true',
          },
          buildBody: (messages, model, maxTokens, temperature) => {
            // Anthropic uses a separate system field
            const systemMsg = messages.find((m) => m.role === 'system');
            const nonSystem = messages.filter((m) => m.role !== 'system').map(m => {
              if (m.screenshotBase64 && m.role === 'user') {
                const base64Data = m.screenshotBase64.split(',')[1];
                const mimeType = m.screenshotBase64.match(/data:([^;]+);/)?.[1] || 'image/jpeg';
                return {
                  role: m.role,
                  content: [
                    { type: 'image', source: { type: 'base64', media_type: mimeType, data: base64Data } },
                    { type: 'text', text: m.content }
                  ]
                };
              }
              return { role: m.role, content: m.content };
            });
            return {
              model,
              max_tokens: maxTokens,
              temperature,
              stream: true,
              system: systemMsg?.content ?? '',
              messages: nonSystem,
            };
          },
          parseStream: (line) => {
            if (!line.startsWith('data: ')) return null;
            const data = line.slice(6).trim();
            try {
              const parsed = JSON.parse(data);
              if (parsed.type === 'content_block_delta') {
                return parsed.delta?.text ?? null;
              }
              return null;
            } catch {
              return null;
            }
          },
        };

      case 'google':
      case 'gemini':
        if (!config.apiKey) return null;
        return {
          url:
            config.baseUrl ??
            `https://generativelanguage.googleapis.com/v1beta/models`,
          headers: {
            'Content-Type': 'application/json',
          },
          buildBody: (messages, model, maxTokens, temperature) => ({
            _provider: 'google',
            _model: model,
            _apiKey: config.apiKey,
            contents: messages
              .filter((m) => m.role !== 'system')
              .map((m) => {
                const parts: any[] = [];
                if (m.screenshotBase64 && m.role === 'user') {
                  const base64Data = m.screenshotBase64.split(',')[1];
                  const mimeType = m.screenshotBase64.match(/data:([^;]+);/)?.[1] || 'image/jpeg';
                  parts.push({
                    inlineData: { mimeType, data: base64Data }
                  });
                }
                parts.push({ text: m.content });
                return {
                  role: m.role === 'assistant' ? 'model' : 'user',
                  parts,
                };
              }),
            systemInstruction: {
              parts: [
                {
                  text:
                    messages.find((m) => m.role === 'system')?.content ?? '',
                },
              ],
            },
            generationConfig: {
              maxOutputTokens: maxTokens,
              temperature,
            },
          }),
          parseStream: (line) => {
            if (!line.trim()) return null;
            // Gemini SSE uses "data: {json}" format
            let data = line;
            if (data.startsWith('data: ')) {
              data = data.slice(6);
            }
            if (!data.trim() || data === '[DONE]') return null;
            try {
              const parsed = JSON.parse(data);
              return (
                parsed.candidates?.[0]?.content?.parts?.[0]?.text ?? null
              );
            } catch {
              return null;
            }
          },
        };

      case 'ollama': {
        const ollamaBase = (config.baseUrl ?? 'http://localhost:11434').replace(/\/+$/, '');
        let url = ollamaBase;
        if (!url.endsWith('/api/chat')) {
          url = url.endsWith('/api') ? `${url}/chat` : `${url}/api/chat`;
        }
        return {
          url,
          headers: {
            'Content-Type': 'application/json',
          },
          buildBody: (messages, model, _maxTokens, temperature) => ({
            model,
            messages,
            stream: true,
            options: { temperature },
          }),
          parseStream: (line) => {
            if (!line.trim()) return null;
            try {
              const parsed = JSON.parse(line);
              return parsed.message?.content ?? null;
            } catch {
              return null;
            }
          },
        };
      }

      case 'lmstudio': {
        const lmBase = (config.baseUrl ?? 'http://localhost:1234').replace(/\/+$/, '');
        let url = lmBase;
        if (!url.endsWith('/chat/completions')) {
          url = url.endsWith('/v1') ? `${url}/chat/completions` : `${url}/v1/chat/completions`;
        }
        return {
          url,
          headers: {
            'Content-Type': 'application/json',
          },
          buildBody: (messages, model, maxTokens, temperature) => ({
            model,
            messages,
            max_tokens: maxTokens,
            temperature,
            stream: true,
          }),
          parseStream: (line) => {
            if (!line.startsWith('data: ')) return null;
            const data = line.slice(6).trim();
            if (data === '[DONE]') return null;
            try {
              const parsed = JSON.parse(data);
              return parsed.choices?.[0]?.delta?.content ?? null;
            } catch {
              return null;
            }
          },
        };
      }

      default:
        return null;
    }
  }

  /**
   * Execute a streaming API call and relay chunks back via runtime messages.
   */
  private async streamResponse(
    endpoint: ProviderEndpoint,
    messages: Array<{ role: string; content: string }>,
    model: string,
    maxTokens: number,
    temperature: number,
    port: chrome.runtime.Port
  ): Promise<void> {
    const body = endpoint.buildBody(messages, model, maxTokens, temperature);

    // Handle Google Gemini's different URL structure
    let url = endpoint.url;
    if ((body as Record<string, unknown>)._provider === 'google') {
      const googleModel = (body as Record<string, unknown>)._model;
      const apiKey = (body as Record<string, unknown>)._apiKey;
      url = `${endpoint.url}/${googleModel}:streamGenerateContent?alt=sse&key=${apiKey}`;
      // Clean up internal fields
      delete (body as Record<string, unknown>)._provider;
      delete (body as Record<string, unknown>)._model;
      delete (body as Record<string, unknown>)._apiKey;
    }

    const response = await fetch(url, {
      method: 'POST',
      headers: endpoint.headers,
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      let errorDetail: string;
      try {
        const errorBody = await response.json();
        errorDetail =
          errorBody.error?.message ??
          errorBody.message ??
          JSON.stringify(errorBody);
      } catch {
        errorDetail = `HTTP ${response.status}: ${response.statusText}`;
      }
      this.sendError(port, errorDetail, `HTTP_${response.status}`);
      return;
    }

    const contentType = response.headers.get('content-type') ?? '';
    const requestedStream = (body as Record<string, unknown>).stream === true;
    const isGeminiSSE = url.includes('streamGenerateContent');
    const isStreamingResponse = contentType.includes('event-stream') || contentType.includes('stream') || contentType.includes('ndjson') || requestedStream || isGeminiSSE;

    // Non-streaming fallback: read whole body as JSON (only if we didn't request streaming)
    if (!isStreamingResponse) {
      try {
        const data = await response.json() as Record<string, unknown>;
        let text = '';
        if (Array.isArray(data.choices)) {
          text = data.choices[0]?.message?.content ?? data.choices[0]?.delta?.content ?? '';
        } else if (Array.isArray(data.candidates)) {
          text = data.candidates[0]?.content?.parts?.[0]?.text ?? '';
        } else if (data.message && typeof (data.message as any).content === 'string') {
          text = (data.message as any).content;
        } else if (Array.isArray(data.content)) {
          text = data.content[0]?.text ?? '';
        } else if (typeof data.content === 'string') {
          text = data.content;
        } else if (typeof data.response === 'string') {
          text = data.response; // Ollama generate endpoint fallback
        }
        
        if (text) {
          port.postMessage({ type: 'AI_RESPONSE_CHUNK', chunk: text, id: `chunk-${Date.now()}`, timestamp: Date.now() });
          port.postMessage({ type: 'AI_RESPONSE_DONE', fullResponse: text, id: `done-${Date.now()}`, timestamp: Date.now() });
        } else {
          this.sendError(port, `The AI returned an empty response. Check that your model is loaded. Debug: ${JSON.stringify(data).slice(0, 300)}`, 'EMPTY_RESPONSE');
        }
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : String(err);
        this.sendError(port, `Could not parse the AI response. Error: ${errMsg}`, 'PARSE_ERROR');
      }
      return;
    }

    const reader = response.body?.getReader();
    if (!reader) {
      this.sendError(port, 'No response stream available', 'NO_STREAM');
      return;
    }

    const decoder = new TextDecoder();
    let fullResponse = '';
    let buffer = '';

    // Helper: send a chunk through the port
    const sendChunk = (chunk: string) => {
      if (!chunk) return;
      fullResponse += chunk;
      port.postMessage({ type: 'AI_RESPONSE_CHUNK', chunk, id: `chunk-${Date.now()}`, timestamp: Date.now() });
    };

    // Helper: try to extract text from a line using SSE parseStream,
    // or fall back to direct JSON parsing for non-streaming responses
    const extractContent = (line: string): string | null => {
      const trimmed = line.trim();
      if (!trimmed) return null;

      // Try provider-specific SSE parser first
      const sseResult = endpoint.parseStream(line);
      if (sseResult !== null) return sseResult;

      // Fallback: try parsing the line directly as OpenAI-compatible JSON
      // (handles providers that return JSON without the "data: " prefix)
      try {
        const obj = JSON.parse(trimmed) as Record<string, unknown>;
        // OpenAI streaming chunk format
        const choices = obj.choices as Array<{ delta?: { content?: string }; message?: { content?: string } }> | undefined;
        if (choices?.[0]?.delta?.content) return choices[0].delta.content;
        // Non-streaming response embedded in streaming
        if (choices?.[0]?.message?.content) return choices[0].message.content;
        // Anthropic-style
        if (obj.type === 'content_block_delta') {
          const delta = obj.delta as Record<string, unknown> | undefined;
          if (typeof delta?.text === 'string') return delta.text;
        }
      } catch { /* not JSON */ }

      return null;
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? ''; // Keep incomplete line in buffer

        for (const line of lines) {
          const content = extractContent(line);
          if (content) sendChunk(content);
        }
      }

      // Process remaining buffer (may contain complete response for non-streaming)
      if (buffer.trim()) {
        const content = extractContent(buffer);
        if (content) sendChunk(content);
      }

      if (!fullResponse) {
        this.sendError(port, 'The AI returned an empty response. Check that your model is loaded and the API key/endpoint is correct.', 'EMPTY_RESPONSE');
        return;
      }

      // Signal completion
      port.postMessage({
        type: 'AI_RESPONSE_DONE',
        fullResponse,
        id: `done-${Date.now()}`,
        timestamp: Date.now(),
      });
    } catch (error) {
      reader.cancel();
      const msg = error instanceof Error ? error.message : 'Stream interrupted';
      this.sendError(port, msg, 'STREAM_ERROR');
    }
  }

  /**
   * Send an error message back to the side panel.
   */
  private sendError(
    port: chrome.runtime.Port,
    error: string,
    code: string
  ): void {
    port.postMessage({
      type: 'AI_RESPONSE_ERROR',
      error: humanizeError(error, code),
      code,
      id: `error-${Date.now()}`,
      timestamp: Date.now(),
    });
  }
}

function humanizeError(error: string, code: string): string {
  const status = code.replace('HTTP_', '');
  switch (status) {
    case '401': return 'Your API key is invalid or expired. Please update it in Settings.';
    case '403': return 'Access denied. Check your API key permissions or billing status.';
    case '429': return 'Rate limit exceeded. Please wait a moment and try again.';
    case '500': return 'The AI provider is experiencing issues. Please try again shortly.';
    case '502': return 'The AI provider is temporarily unreachable. Please try again.';
    case '503': return 'The AI service is temporarily unavailable. Please try again in a moment.';
    case '529': return 'The AI provider is overloaded. Please try again in a few seconds.';
  }
  if (code === 'NO_PROVIDER') return error;
  if (code === 'UNSUPPORTED_PROVIDER') return error;
  if (code === 'EMPTY_RESPONSE') return 'The AI returned an empty response. Check that your model is loaded and your API key is correct.';
  if (error.includes('Failed to fetch') || error.includes('NetworkError')) return 'Network error — check your internet connection and try again.';
  // For other errors, try to extract just the readable message
  if (error.length > 150) {
    const msgMatch = error.match(/"message"\s*:\s*"([^"]+)"/);
    if (msgMatch) return msgMatch[1];
    return error.slice(0, 147) + '...';
  }
  return error;
}
