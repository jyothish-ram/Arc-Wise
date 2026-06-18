/**
 * @arc-wise/core — Constants and default configuration values
 *
 * Centralised source-of-truth for provider metadata, model catalogues,
 * and factory-default settings.
 *
 * @module constants
 */

import type {
  AppearanceSettings,
  ModelConfig,
  ModelRouting,
  PrivacySettings,
  ProviderId,
  UserSettings,
  VaultConfig,
} from './types.js';

// ─────────────────────────────────────────────────────────────────────────────
// Version
// ─────────────────────────────────────────────────────────────────────────────

/** Semantic version of the core package. */
export const CORE_VERSION = '0.1.0' as const;

// ─────────────────────────────────────────────────────────────────────────────
// Provider Metadata
// ─────────────────────────────────────────────────────────────────────────────

/** Human-readable metadata for each supported provider. */
export const PROVIDER_META: Readonly<
  Record<ProviderId, { displayName: string; website: string; requiresApiKey: boolean }>
> = {
  openai: {
    displayName: 'OpenAI',
    website: 'https://platform.openai.com',
    requiresApiKey: true,
  },
  anthropic: {
    displayName: 'Anthropic',
    website: 'https://console.anthropic.com',
    requiresApiKey: true,
  },
  gemini: {
    displayName: 'Google Gemini',
    website: 'https://aistudio.google.com',
    requiresApiKey: true,
  },
  ollama: {
    displayName: 'Ollama (Local)',
    website: 'https://ollama.com',
    requiresApiKey: false,
  },
  'gemini-nano': {
    displayName: 'Gemini Nano (On-Device)',
    website: 'https://developer.chrome.com/docs/ai',
    requiresApiKey: false,
  },
  openrouter: {
    displayName: 'OpenRouter',
    website: 'https://openrouter.ai',
    requiresApiKey: true,
  },
  custom: {
    displayName: 'Custom Endpoint',
    website: '',
    requiresApiKey: false,
  },
};

// ─────────────────────────────────────────────────────────────────────────────
// Model Catalogues
// ─────────────────────────────────────────────────────────────────────────────

/** OpenAI models. */
export const OPENAI_MODELS: ReadonlyArray<ModelConfig> = [
  {
    modelId: 'gpt-4o',
    displayName: 'GPT-4o',
    contextWindow: 128_000,
    maxOutputTokens: 16_384,
    supportsToolCalling: true,
    supportsVision: true,
    supportsStreaming: true,
    inputCostPer1M: 2.5,
    outputCostPer1M: 10.0,
  },
  {
    modelId: 'gpt-4o-mini',
    displayName: 'GPT-4o Mini',
    contextWindow: 128_000,
    maxOutputTokens: 16_384,
    supportsToolCalling: true,
    supportsVision: true,
    supportsStreaming: true,
    inputCostPer1M: 0.15,
    outputCostPer1M: 0.6,
  },
  {
    modelId: 'o3',
    displayName: 'o3',
    contextWindow: 200_000,
    maxOutputTokens: 100_000,
    supportsToolCalling: true,
    supportsVision: true,
    supportsStreaming: true,
    inputCostPer1M: 10.0,
    outputCostPer1M: 40.0,
  },
  {
    modelId: 'o3-mini',
    displayName: 'o3 Mini',
    contextWindow: 200_000,
    maxOutputTokens: 100_000,
    supportsToolCalling: true,
    supportsVision: false,
    supportsStreaming: true,
    inputCostPer1M: 1.1,
    outputCostPer1M: 4.4,
  },
] as const;

/** Anthropic models. */
export const ANTHROPIC_MODELS: ReadonlyArray<ModelConfig> = [
  {
    modelId: 'claude-sonnet-4-20250514',
    displayName: 'Claude Sonnet 4',
    contextWindow: 200_000,
    maxOutputTokens: 16_384,
    supportsToolCalling: true,
    supportsVision: true,
    supportsStreaming: true,
    inputCostPer1M: 3.0,
    outputCostPer1M: 15.0,
  },
  {
    modelId: 'claude-opus-4-20250514',
    displayName: 'Claude Opus 4',
    contextWindow: 200_000,
    maxOutputTokens: 32_000,
    supportsToolCalling: true,
    supportsVision: true,
    supportsStreaming: true,
    inputCostPer1M: 15.0,
    outputCostPer1M: 75.0,
  },
  {
    modelId: 'claude-3-5-haiku-20241022',
    displayName: 'Claude 3.5 Haiku',
    contextWindow: 200_000,
    maxOutputTokens: 8_192,
    supportsToolCalling: true,
    supportsVision: true,
    supportsStreaming: true,
    inputCostPer1M: 0.8,
    outputCostPer1M: 4.0,
  },
] as const;

/** Google Gemini models. */
export const GEMINI_MODELS: ReadonlyArray<ModelConfig> = [
  {
    modelId: 'gemini-2.5-pro',
    displayName: 'Gemini 2.5 Pro',
    contextWindow: 1_048_576,
    maxOutputTokens: 65_536,
    supportsToolCalling: true,
    supportsVision: true,
    supportsStreaming: true,
    inputCostPer1M: 1.25,
    outputCostPer1M: 10.0,
  },
  {
    modelId: 'gemini-2.5-flash',
    displayName: 'Gemini 2.5 Flash',
    contextWindow: 1_048_576,
    maxOutputTokens: 65_536,
    supportsToolCalling: true,
    supportsVision: true,
    supportsStreaming: true,
    inputCostPer1M: 0.15,
    outputCostPer1M: 0.6,
  },
] as const;

/** Gemini Nano (on-device) — single virtual model. */
export const GEMINI_NANO_MODELS: ReadonlyArray<ModelConfig> = [
  {
    modelId: 'gemini-nano',
    displayName: 'Gemini Nano (On-Device)',
    contextWindow: 4_096,
    maxOutputTokens: 2_048,
    supportsToolCalling: false,
    supportsVision: false,
    supportsStreaming: true,
    inputCostPer1M: 0,
    outputCostPer1M: 0,
  },
] as const;

/** Ollama — placeholder; actual models are discovered at runtime. */
export const OLLAMA_MODELS: ReadonlyArray<ModelConfig> = [
  {
    modelId: 'llama3.1',
    displayName: 'Llama 3.1',
    contextWindow: 128_000,
    maxOutputTokens: 4_096,
    supportsToolCalling: true,
    supportsVision: false,
    supportsStreaming: true,
    inputCostPer1M: 0,
    outputCostPer1M: 0,
  },
  {
    modelId: 'mistral',
    displayName: 'Mistral',
    contextWindow: 32_000,
    maxOutputTokens: 4_096,
    supportsToolCalling: true,
    supportsVision: false,
    supportsStreaming: true,
    inputCostPer1M: 0,
    outputCostPer1M: 0,
  },
] as const;

/** OpenRouter — popular models available via OpenRouter. */
export const OPENROUTER_MODELS: ReadonlyArray<ModelConfig> = [
  {
    modelId: 'openai/gpt-4o',
    displayName: 'GPT-4o (via OpenRouter)',
    contextWindow: 128_000,
    maxOutputTokens: 16_384,
    supportsToolCalling: true,
    supportsVision: true,
    supportsStreaming: true,
    inputCostPer1M: 2.5,
    outputCostPer1M: 10.0,
  },
  {
    modelId: 'anthropic/claude-sonnet-4-20250514',
    displayName: 'Claude Sonnet 4 (via OpenRouter)',
    contextWindow: 200_000,
    maxOutputTokens: 16_384,
    supportsToolCalling: true,
    supportsVision: true,
    supportsStreaming: true,
    inputCostPer1M: 3.0,
    outputCostPer1M: 15.0,
  },
  {
    modelId: 'google/gemini-2.5-pro',
    displayName: 'Gemini 2.5 Pro (via OpenRouter)',
    contextWindow: 1_048_576,
    maxOutputTokens: 65_536,
    supportsToolCalling: true,
    supportsVision: true,
    supportsStreaming: true,
    inputCostPer1M: 1.25,
    outputCostPer1M: 10.0,
  },
] as const;

// ─────────────────────────────────────────────────────────────────────────────
// Default Settings
// ─────────────────────────────────────────────────────────────────────────────

/** Default vault configuration. */
export const DEFAULT_VAULT_CONFIG: Readonly<VaultConfig> = {
  autoLockTimeoutMs: 30 * 60 * 1000, // 30 minutes
  pbkdf2Iterations: 100_000,
  saltLength: 16,
};

/** Default appearance settings. */
export const DEFAULT_APPEARANCE: Readonly<AppearanceSettings> = {
  theme: 'system',
  fontSize: 14,
  layoutMode: 'injected-sidebar',
  showFab: true,
  sidePanelWidth: 420,
};

/** Default privacy settings. */
export const DEFAULT_PRIVACY: Readonly<PrivacySettings> = {
  saveHistory: true,
  maxHistoryItems: 100,
  sendPageContent: true,
  telemetry: false,
};

/** Default model routing. */
export const DEFAULT_MODEL_ROUTING: Readonly<ModelRouting> = {
  default: { providerId: 'openai', modelId: 'gpt-4o' },
  quick: { providerId: 'openai', modelId: 'gpt-4o-mini' },
  power: { providerId: 'anthropic', modelId: 'claude-sonnet-4-20250514' },
  agent: { providerId: 'openai', modelId: 'gpt-4o' },
};

/** Factory-default user settings. */
export const DEFAULT_USER_SETTINGS: Readonly<UserSettings> = {
  activeProvider: 'openai',
  providers: {
    openai: { providerId: 'openai', defaultModel: 'gpt-4o' },
    anthropic: { providerId: 'anthropic', defaultModel: 'claude-sonnet-4-20250514' },
    gemini: { providerId: 'gemini', defaultModel: 'gemini-2.5-flash' },
    ollama: { providerId: 'ollama', defaultModel: 'llama3.1', baseUrl: 'http://localhost:11434' },
    'gemini-nano': { providerId: 'gemini-nano', defaultModel: 'gemini-nano' },
    openrouter: { providerId: 'openrouter', defaultModel: 'openai/gpt-4o' },
  },
  modelRouting: DEFAULT_MODEL_ROUTING,
  appearance: DEFAULT_APPEARANCE,
  privacy: DEFAULT_PRIVACY,
  vault: DEFAULT_VAULT_CONFIG,
};

// ─────────────────────────────────────────────────────────────────────────────
// Miscellaneous
// ─────────────────────────────────────────────────────────────────────────────

/** Storage keys used in chrome.storage.local. */
export const STORAGE_KEYS = {
  VAULT_PAYLOAD: 'arc_wise_vault',
  SETTINGS: 'arc_wise_settings',
  CONVERSATION_THREADS: 'arc_wise_threads',
  CONVERSATION_MEMORY: 'arc_wise_memory',
} as const;

/** Maximum conversation history entries kept in memory. */
export const MAX_MEMORY_ENTRIES = 50;

/** Default SSE retry delay in milliseconds. */
export const SSE_RETRY_DELAY_MS = 1000;

/** Maximum number of agent steps before aborting (safety limit). */
export const MAX_AGENT_STEPS = 25;
