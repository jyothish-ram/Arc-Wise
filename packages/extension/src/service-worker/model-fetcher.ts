/* ──────────────────────────────────────────────────────────────────────────────
 * Model Fetcher — Dynamic model discovery for all AI providers
 *
 * Fetches available models from each provider's API. Includes in-memory
 * caching (5-minute TTL) to avoid repeated network calls.
 * ────────────────────────────────────────────────────────────────────────── */

import type { FetchedModel } from '../types';

// ── Cache ────────────────────────────────────────────────────────────────────

interface CacheEntry {
  models: FetchedModel[];
  timestamp: number;
}

const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes
const modelCache = new Map<string, CacheEntry>();

function getCached(key: string): FetchedModel[] | null {
  const entry = modelCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.timestamp > CACHE_TTL_MS) {
    modelCache.delete(key);
    return null;
  }
  return entry.models;
}

function setCache(key: string, models: FetchedModel[]): void {
  modelCache.set(key, { models, timestamp: Date.now() });
}

// ── Known Anthropic Models (no list endpoint available) ─────────────────────

const ANTHROPIC_MODELS: FetchedModel[] = [
  { id: 'claude-opus-4-20250514', name: 'Claude Opus 4', providerId: 'anthropic' },
  { id: 'claude-sonnet-4-20250514', name: 'Claude Sonnet 4', providerId: 'anthropic' },
  { id: 'claude-haiku-4-5-20251001', name: 'Claude Haiku 4.5', providerId: 'anthropic' },
];

// ── Provider Fetch Functions ─────────────────────────────────────────────────

/**
 * Fetch models from OpenAI /v1/models endpoint.
 * Filters to chat-capable models (gpt-*, o1-*, o3-*, o4-*).
 */
export async function fetchOpenAIModels(apiKey: string, baseUrl?: string): Promise<FetchedModel[]> {
  const cacheKey = `openai:${baseUrl ?? 'default'}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  try {
    const url = baseUrl
      ? `${baseUrl.replace(/\/+$/, '')}/v1/models`
      : 'https://api.openai.com/v1/models';

    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
    });

    if (!response.ok) return [];

    const data = await response.json() as { data?: Array<{ id: string }> };
    const chatModelPattern = /^(gpt-|o1-|o3-|o4-)/;

    const models: FetchedModel[] = (data.data ?? [])
      .filter((m) => chatModelPattern.test(m.id))
      .map((m) => ({
        id: m.id,
        name: m.id,
        providerId: 'openai',
      }))
      .sort((a, b) => a.id.localeCompare(b.id));

    setCache(cacheKey, models);
    return models;
  } catch {
    return [];
  }
}

/**
 * Fetch Anthropic models. Since Anthropic does not expose a models list endpoint,
 * returns a known static list that is easy to update.
 */
export async function fetchAnthropicModels(_apiKey: string): Promise<FetchedModel[]> {
  const cacheKey = 'anthropic:static';
  const cached = getCached(cacheKey);
  if (cached) return cached;

  // Validate key by attempting a lightweight call (optional, but we skip to avoid costs)
  // Just return the known models.
  setCache(cacheKey, ANTHROPIC_MODELS);
  return ANTHROPIC_MODELS;
}

/**
 * Fetch models from Google Gemini /v1beta/models endpoint.
 * Filters to models that support the generateContent method.
 */
export async function fetchGeminiModels(apiKey: string): Promise<FetchedModel[]> {
  const cacheKey = 'google:default';
  const cached = getCached(cacheKey);
  if (cached) return cached;

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`;

    const response = await fetch(url, { method: 'GET' });
    if (!response.ok) return [];

    const data = await response.json() as {
      models?: Array<{
        name: string;
        displayName: string;
        supportedGenerationMethods?: string[];
      }>;
    };

    const models: FetchedModel[] = (data.models ?? [])
      .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
      .map((m) => ({
        id: m.name.replace('models/', ''),
        name: m.displayName,
        providerId: 'google',
      }));

    setCache(cacheKey, models);
    return models;
  } catch {
    return [];
  }
}

/**
 * Fetch models from Ollama /api/tags (local, no auth needed).
 */
export async function fetchOllamaModels(baseUrl?: string): Promise<FetchedModel[]> {
  const host = baseUrl?.replace(/\/+$/, '') ?? 'http://localhost:11434';
  const cacheKey = `ollama:${host}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  try {
    const url = `${host}/api/tags`;

    const response = await fetch(url, { method: 'GET' });
    if (!response.ok) return [];

    const data = await response.json() as {
      models?: Array<{ name: string }>;
    };

    const models: FetchedModel[] = (data.models ?? []).map((m) => ({
      id: m.name,
      name: m.name,
      providerId: 'ollama',
    }));

    setCache(cacheKey, models);
    return models;
  } catch {
    return [];
  }
}

/**
 * Fetch models from LM Studio /v1/models (OpenAI-compatible, local, no auth).
 */
export async function fetchLMStudioModels(baseUrl?: string): Promise<FetchedModel[]> {
  const host = baseUrl?.replace(/\/+$/, '') ?? 'http://localhost:1234';
  const cacheKey = `lmstudio:${host}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  try {
    const url = `${host}/v1/models`;

    const response = await fetch(url, { method: 'GET' });
    if (!response.ok) return [];

    const data = await response.json() as { data?: Array<{ id: string }> };

    const models: FetchedModel[] = (data.data ?? []).map((m) => ({
      id: m.id,
      name: m.id,
      providerId: 'lmstudio',
    }));

    setCache(cacheKey, models);
    return models;
  } catch {
    return [];
  }
}

/**
 * Fetch models from OpenRouter /api/v1/models.
 */
export async function fetchOpenRouterModels(apiKey: string): Promise<FetchedModel[]> {
  const cacheKey = 'openrouter:default';
  const cached = getCached(cacheKey);
  if (cached) return cached;

  try {
    const url = 'https://openrouter.ai/api/v1/models';

    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
      },
    });

    if (!response.ok) return [];

    const data = await response.json() as {
      data?: Array<{ id: string; name?: string }>;
    };

    const models: FetchedModel[] = (data.data ?? []).map((m) => ({
      id: m.id,
      name: m.name ?? m.id,
      providerId: 'openrouter',
    }));

    setCache(cacheKey, models);
    return models;
  } catch {
    return [];
  }
}

// ── Main Dispatcher ──────────────────────────────────────────────────────────

/**
 * Fetch available models for a given provider.
 * Dispatches to the appropriate provider-specific function.
 */
export async function fetchModelsForProvider(
  providerId: string,
  apiKey?: string,
  baseUrl?: string
): Promise<FetchedModel[]> {
  switch (providerId) {
    case 'openai':
      if (!apiKey) return [];
      return fetchOpenAIModels(apiKey, baseUrl);

    case 'anthropic':
      if (!apiKey) return [];
      return fetchAnthropicModels(apiKey);

    case 'google':
    case 'gemini':
      if (!apiKey) return [];
      return fetchGeminiModels(apiKey);

    case 'ollama':
      return fetchOllamaModels(baseUrl);

    case 'lmstudio':
      return fetchLMStudioModels(baseUrl);

    case 'openrouter':
      if (!apiKey) return [];
      return fetchOpenRouterModels(apiKey);

    default:
      return [];
  }
}
