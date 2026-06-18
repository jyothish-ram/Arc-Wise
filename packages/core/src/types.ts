/**
 * @arc-wise/core — Shared type definitions
 *
 * This module defines every type used across the Arc-Wise extension:
 * messages, providers, agents, vault, UI, and settings.
 *
 * @module types
 */

// ─────────────────────────────────────────────────────────────────────────────
// Message Types (discriminated union on `type`)
// ─────────────────────────────────────────────────────────────────────────────

/** All possible message type discriminators. */
export type MessageType =
  | 'AI_REQUEST'
  | 'AI_RESPONSE'
  | 'AI_STREAM_CHUNK'
  | 'AI_STREAM_END'
  | 'PAGE_CONTEXT'
  | 'GET_PAGE_CONTEXT'
  | 'AGENT_ACTION'
  | 'ACTION_RESULT'
  | 'AGENT_UPDATE'
  | 'VAULT_UNLOCK'
  | 'VAULT_LOCK'
  | 'VAULT_STATUS'
  | 'SETTINGS_UPDATE'
  | 'ERROR';

/** Base shape every extension message shares. */
export interface BaseMessage {
  /** Discriminator — determines the payload shape. */
  readonly type: MessageType;
  /** Monotonic identifier for request/response correlation. */
  readonly id: string;
  /** ISO-8601 timestamp of when the message was created. */
  readonly timestamp: string;
}

/** Request the AI provider to generate a completion. */
export interface AIRequestMessage extends BaseMessage {
  readonly type: 'AI_REQUEST';
  readonly payload: ChatRequest;
}

/** Full (non-streamed) AI response. */
export interface AIResponseMessage extends BaseMessage {
  readonly type: 'AI_RESPONSE';
  readonly payload: ChatResponse;
}

/** A single chunk in a streaming AI response. */
export interface AIStreamChunkMessage extends BaseMessage {
  readonly type: 'AI_STREAM_CHUNK';
  readonly payload: ChatChunk;
}

/** Signals the end of a streaming AI response. */
export interface AIStreamEndMessage extends BaseMessage {
  readonly type: 'AI_STREAM_END';
  readonly payload: {
    readonly requestId: string;
    readonly usage?: TokenUsage;
  };
}

/** Carries the current page's context (DOM summary, URL, selection, etc.). */
export interface PageContextMessage extends BaseMessage {
  readonly type: 'PAGE_CONTEXT';
  readonly payload: PageContext;
}

/** Asks the content script to collect page context. */
export interface GetPageContextMessage extends BaseMessage {
  readonly type: 'GET_PAGE_CONTEXT';
  readonly payload: {
    /** Which context facets to collect. */
    readonly include: ReadonlyArray<ContextType>;
  };
}

/** An action the agent wants to perform in the DOM. */
export interface AgentActionMessage extends BaseMessage {
  readonly type: 'AGENT_ACTION';
  readonly payload: AgentAction;
}

/** Result of executing an agent action. */
export interface ActionResultMessage extends BaseMessage {
  readonly type: 'ACTION_RESULT';
  readonly payload: ToolResult;
}

/** Progress / status update from the agent system. */
export interface AgentUpdateMessage extends BaseMessage {
  readonly type: 'AGENT_UPDATE';
  readonly payload: AgentUpdate;
}

/** Request to unlock the encrypted vault. */
export interface VaultUnlockMessage extends BaseMessage {
  readonly type: 'VAULT_UNLOCK';
  readonly payload: {
    readonly masterPassword: string;
  };
}

/** Request to lock the encrypted vault. */
export interface VaultLockMessage extends BaseMessage {
  readonly type: 'VAULT_LOCK';
  readonly payload: Record<string, never>;
}

/** Current vault lock/unlock status. */
export interface VaultStatusMessage extends BaseMessage {
  readonly type: 'VAULT_STATUS';
  readonly payload: {
    readonly locked: boolean;
    readonly keyCount: number;
  };
}

/** Settings have been updated. */
export interface SettingsUpdateMessage extends BaseMessage {
  readonly type: 'SETTINGS_UPDATE';
  readonly payload: Partial<UserSettings>;
}

/** An error message. */
export interface ErrorMessage extends BaseMessage {
  readonly type: 'ERROR';
  readonly payload: {
    readonly code: string;
    readonly message: string;
    readonly details?: unknown;
  };
}

/** Discriminated union of all extension messages. */
export type ExtensionMessage =
  | AIRequestMessage
  | AIResponseMessage
  | AIStreamChunkMessage
  | AIStreamEndMessage
  | PageContextMessage
  | GetPageContextMessage
  | AgentActionMessage
  | ActionResultMessage
  | AgentUpdateMessage
  | VaultUnlockMessage
  | VaultLockMessage
  | VaultStatusMessage
  | SettingsUpdateMessage
  | ErrorMessage;

// ─────────────────────────────────────────────────────────────────────────────
// Provider Types
// ─────────────────────────────────────────────────────────────────────────────

/** Identifiers for supported AI providers. */
export type ProviderId =
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'ollama'
  | 'gemini-nano'
  | 'openrouter'
  | 'custom';

/** A single message in a conversation. */
export interface Message {
  /** The role of the message author. */
  readonly role: 'system' | 'user' | 'assistant' | 'tool';
  /** Text content of the message. */
  readonly content: string;
  /** Optional tool call id (for role=tool responses). */
  readonly toolCallId?: string;
  /** Optional tool calls requested by the assistant. */
  readonly toolCalls?: ReadonlyArray<ToolCall>;
}

/** A tool/function call requested by the model. */
export interface ToolCall {
  readonly id: string;
  readonly name: string;
  readonly arguments: string;
}

/** Token usage statistics. */
export interface TokenUsage {
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly totalTokens: number;
}

/** Configuration for a specific model. */
export interface ModelConfig {
  /** Model identifier (e.g. "gpt-4o", "claude-sonnet-4-20250514"). */
  readonly modelId: string;
  /** Human-readable display name. */
  readonly displayName: string;
  /** Maximum context window size in tokens. */
  readonly contextWindow: number;
  /** Maximum output tokens the model can generate. */
  readonly maxOutputTokens: number;
  /** Whether the model supports tool/function calling. */
  readonly supportsToolCalling: boolean;
  /** Whether the model supports vision/image inputs. */
  readonly supportsVision: boolean;
  /** Whether the model supports streaming. */
  readonly supportsStreaming: boolean;
  /** Cost per 1M input tokens in USD (0 for free/local). */
  readonly inputCostPer1M: number;
  /** Cost per 1M output tokens in USD (0 for free/local). */
  readonly outputCostPer1M: number;
}

/** Configuration for a provider instance. */
export interface ProviderConfig {
  /** Provider identifier. */
  readonly providerId: ProviderId;
  /** API key (retrieved from vault at runtime). */
  readonly apiKey?: string;
  /** Custom base URL (for Ollama, custom endpoints). */
  readonly baseUrl?: string;
  /** Default model to use. */
  readonly defaultModel: string;
  /** Optional organization ID (OpenAI). */
  readonly organizationId?: string;
  /** Custom HTTP headers. */
  readonly headers?: Readonly<Record<string, string>>;
}

/** A chat completion request. */
export interface ChatRequest {
  /** The model to use for this request. */
  readonly model: string;
  /** Conversation messages. */
  readonly messages: ReadonlyArray<Message>;
  /** Sampling temperature (0–2). */
  readonly temperature?: number;
  /** Maximum tokens to generate. */
  readonly maxTokens?: number;
  /** Whether to stream the response. */
  readonly stream?: boolean;
  /** Tool definitions for function calling. */
  readonly tools?: ReadonlyArray<ToolDefinition>;
  /** Optional stop sequences. */
  readonly stop?: ReadonlyArray<string>;
  /** Abort signal for cancellation. */
  readonly signal?: AbortSignal;
}

/** A non-streamed chat completion response. */
export interface ChatResponse {
  /** The generated text content. */
  readonly content: string;
  /** The model that produced this response. */
  readonly model: string;
  /** Token usage for this response. */
  readonly usage: TokenUsage;
  /** Reason the model stopped generating. */
  readonly finishReason: FinishReason;
  /** Tool calls requested by the model (if any). */
  readonly toolCalls?: ReadonlyArray<ToolCall>;
}

/** A single chunk in a streamed response. */
export interface ChatChunk {
  /** Partial content delta. */
  readonly content: string;
  /** The request this chunk belongs to. */
  readonly requestId: string;
  /** Finish reason (present only on the last chunk). */
  readonly finishReason?: FinishReason;
  /** Tool call deltas. */
  readonly toolCalls?: ReadonlyArray<ToolCall>;
}

/** Reasons the model may stop generating. */
export type FinishReason = 'stop' | 'length' | 'tool_calls' | 'content_filter' | 'error';

/** Health status of a provider. */
export interface ProviderHealth {
  readonly providerId: ProviderId;
  readonly healthy: boolean;
  readonly latencyMs: number;
  readonly lastChecked: string;
  readonly error?: string;
}

/**
 * Interface that every AI provider adapter must implement.
 *
 * Providers translate between the unified Arc-Wise types and
 * vendor-specific API formats.
 */
export interface AIProvider {
  /** Provider identifier. */
  readonly providerId: ProviderId;

  /** Human-readable provider name. */
  readonly displayName: string;

  /** List of models this provider supports. */
  readonly models: ReadonlyArray<ModelConfig>;

  /**
   * Stream a chat completion, yielding chunks as they arrive.
   *
   * @param request - The chat request.
   * @returns An async iterable of chat chunks.
   */
  chat(request: ChatRequest): AsyncIterable<ChatChunk>;

  /**
   * Get a single, complete chat response (non-streaming).
   *
   * @param request - The chat request (stream flag is ignored).
   * @returns The full chat response.
   */
  complete(request: ChatRequest): Promise<ChatResponse>;

  /**
   * Validate the provider's API key by making a lightweight test call.
   *
   * @returns `true` if the key is valid and the provider is reachable.
   */
  validateKey(): Promise<boolean>;

  /**
   * Estimate the USD cost of a request based on token counts.
   *
   * @param model - The model identifier.
   * @param inputTokens - Number of input tokens.
   * @param outputTokens - Number of output tokens.
   * @returns Estimated cost in USD.
   */
  estimateCost(model: string, inputTokens: number, outputTokens: number): number;
}

// ─────────────────────────────────────────────────────────────────────────────
// Agent Types
// ─────────────────────────────────────────────────────────────────────────────

/** Supported DOM action types. */
export type ActionType =
  | 'click'
  | 'type'
  | 'scroll'
  | 'extract'
  | 'navigate'
  | 'screenshot'
  | 'wait'
  | 'select'
  | 'hover'
  | 'ask_user'
  | 'open_tab'
  | 'close_tab'
  | 'switch_tab'
  | 'list_tabs'
  | 'go_back'
  | 'go_forward'
  | 'reload';

/** A plan is a sequence of steps the agent intends to execute. */
export interface AgentPlan {
  /** Unique plan identifier. */
  readonly id: string;
  /** Original user intent that produced this plan. */
  readonly intent: string;
  /** Ordered steps to execute. */
  readonly steps: ReadonlyArray<AgentStep>;
  /** ISO-8601 timestamp when the plan was created. */
  readonly createdAt: string;
  /** Overall plan status. */
  status: PlanStatus;
}

/** Status of an agent plan. */
export type PlanStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';

/** A single step within an agent plan. */
export interface AgentStep {
  /** Step index (0-based). */
  readonly index: number;
  /** Human-readable description of what this step does. */
  readonly description: string;
  /** The action to perform. */
  readonly action: AgentAction;
  /** Whether this step is considered destructive and requires confirmation. */
  readonly requiresConfirmation: boolean;
  /** Current step status. */
  status: StepStatus;
  /** Result of this step, if completed. */
  result?: ToolResult;
  /** Error message if the step failed. */
  error?: string;
}

/** Status of an individual agent step. */
export type StepStatus = 'pending' | 'running' | 'completed' | 'failed' | 'skipped';

/** An action the agent wants to perform. */
export interface AgentAction {
  /** The type of DOM action. */
  readonly type: ActionType;
  /** CSS selector targeting the element (if applicable). */
  readonly selector?: string;
  /** Value to type, URL to navigate to, etc. */
  readonly value?: string;
  /** Additional action-specific parameters. */
  readonly params?: Readonly<Record<string, unknown>>;
}

/** Definition of a tool the LLM can call (JSON Schema format). */
export interface ToolDefinition {
  /** Unique tool name. */
  readonly name: string;
  /** Human-readable description for the LLM. */
  readonly description: string;
  /** JSON Schema defining the tool's parameters. */
  readonly parameters: ToolParameterSchema;
}

/** JSON Schema for tool parameters. */
export interface ToolParameterSchema {
  readonly type: 'object';
  readonly properties: Readonly<Record<string, ToolParameterProperty>>;
  readonly required: ReadonlyArray<string>;
}

/** A single parameter property in a tool's JSON Schema. */
export interface ToolParameterProperty {
  readonly type: string;
  readonly description: string;
  readonly enum?: ReadonlyArray<string>;
  readonly default?: unknown;
}

/** Result returned after executing a tool/action. */
export interface ToolResult {
  /** Whether the action succeeded. */
  readonly success: boolean;
  /** Extracted data or confirmation message. */
  readonly data?: unknown;
  /** Error message (if success is false). */
  readonly error?: string;
  /** Optional screenshot (base64 data URL). */
  readonly screenshot?: string;
}

/** Progress update from the agent. */
export interface AgentUpdate {
  /** The plan this update relates to. */
  readonly planId: string;
  /** Current step index. */
  readonly stepIndex: number;
  /** What the agent is currently doing. */
  readonly status: StepStatus;
  /** Human-readable message. */
  readonly message: string;
  /** The agent's reasoning (ReAct thought). */
  readonly thought?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Vault Types
// ─────────────────────────────────────────────────────────────────────────────

/** A single entry stored in the encrypted vault. */
export interface VaultEntry {
  /** Key identifier (e.g. "openai_api_key"). */
  readonly key: string;
  /** Encrypted value. */
  readonly value: string;
  /** ISO-8601 timestamp when this entry was last updated. */
  readonly updatedAt: string;
}

/** Vault configuration. */
export interface VaultConfig {
  /** Auto-lock timeout in milliseconds. 0 = never auto-lock. */
  readonly autoLockTimeoutMs: number;
  /** PBKDF2 iteration count. */
  readonly pbkdf2Iterations: number;
  /** Salt length in bytes. */
  readonly saltLength: number;
}

/** An AES-256-GCM encrypted payload stored in chrome.storage. */
export interface EncryptedPayload {
  /** Base64-encoded ciphertext. */
  readonly ciphertext: string;
  /** Base64-encoded initialisation vector. */
  readonly iv: string;
  /** Base64-encoded salt used for key derivation. */
  readonly salt: string;
  /** Number of PBKDF2 iterations used. */
  readonly iterations: number;
  /** Schema version for forward compatibility. */
  readonly version: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// UI Types
// ─────────────────────────────────────────────────────────────────────────────

/** Visual theme. */
export type Theme = 'light' | 'dark' | 'system';

/** Types of page context the extension can capture. */
export type ContextType = 'page' | 'selection' | 'screenshot';

/** Page context collected by the content script. */
export interface PageContext {
  /** Current page URL. */
  readonly url: string;
  /** Page title. */
  readonly title: string;
  /** Simplified DOM / readable text of the page. */
  readonly content: string;
  /** User-selected text (if any). */
  readonly selection?: string;
  /** Screenshot as a base64 data URL (if captured). */
  readonly screenshot?: string;
  /** Meta-description from <head>. */
  readonly metaDescription?: string;
}

/** A conversation thread in the side-panel. */
export interface ConversationThread {
  /** Unique thread identifier. */
  readonly id: string;
  /** User-chosen or auto-generated title. */
  title: string;
  /** Ordered messages. */
  readonly messages: ConversationMessage[];
  /** ISO-8601 creation timestamp. */
  readonly createdAt: string;
  /** ISO-8601 last-activity timestamp. */
  updatedAt: string;
  /** Context type used to initiate this thread. */
  readonly contextType?: ContextType;
}

/** A single message within a conversation thread. */
export interface ConversationMessage {
  /** Unique message identifier. */
  readonly id: string;
  /** Author role. */
  readonly role: 'user' | 'assistant' | 'system';
  /** Text content. */
  readonly content: string;
  /** ISO-8601 timestamp. */
  readonly timestamp: string;
  /** Token usage for assistant messages. */
  readonly usage?: TokenUsage;
  /** Whether this message is still being streamed. */
  streaming?: boolean;
}

/** A quick-action command shown in the command palette. */
export interface CommandAction {
  /** Unique command identifier. */
  readonly id: string;
  /** Display label. */
  readonly label: string;
  /** Short description. */
  readonly description: string;
  /** Keyboard shortcut (e.g. "Ctrl+Shift+A"). */
  readonly shortcut?: string;
  /** Icon name or URL. */
  readonly icon?: string;
  /** Category for grouping. */
  readonly category: 'ai' | 'navigation' | 'tools' | 'settings';
}

// ─────────────────────────────────────────────────────────────────────────────
// Settings Types
// ─────────────────────────────────────────────────────────────────────────────

/** Top-level user settings. */
export interface UserSettings {
  /** Active provider. */
  readonly activeProvider: ProviderId;
  /** Per-provider configs. */
  readonly providers: Readonly<Record<string, ProviderConfig>>;
  /** Model routing rules. */
  readonly modelRouting: ModelRouting;
  /** Appearance preferences. */
  readonly appearance: AppearanceSettings;
  /** Privacy preferences. */
  readonly privacy: PrivacySettings;
  /** Vault configuration overrides. */
  readonly vault: VaultConfig;
}

/**
 * Maps task categories to model preferences so different tasks can use
 * different models (e.g. cheap model for summaries, powerful model for
 * coding).
 */
export interface ModelRouting {
  /** Default model used when no specific route matches. */
  readonly default: ModelRoute;
  /** Route for quick / cheap tasks (summaries, translations). */
  readonly quick?: ModelRoute;
  /** Route for complex tasks (coding, analysis). */
  readonly power?: ModelRoute;
  /** Route for agent / automation tasks. */
  readonly agent?: ModelRoute;
}

/** A single model route entry. */
export interface ModelRoute {
  readonly providerId: ProviderId;
  readonly modelId: string;
}

/** Appearance settings. */
export interface AppearanceSettings {
  /** Color theme. */
  readonly theme: Theme;
  /** Base font size in pixels. */
  readonly fontSize: number;
  /** UI layout mode. */
  readonly layoutMode: 'native-sidebar' | 'injected-sidebar' | 'bottom-bar';
  /** Whether to show the floating action button on pages. */
  readonly showFab: boolean;
  /** Side panel width in pixels. */
  readonly sidePanelWidth: number;
}

/** Privacy settings. */
export interface PrivacySettings {
  /** Whether to store conversation history locally. */
  readonly saveHistory: boolean;
  /** Maximum number of conversations to retain. */
  readonly maxHistoryItems: number;
  /** Whether to send page content to AI providers. */
  readonly sendPageContent: boolean;
  /** Whether to collect anonymous usage analytics. */
  readonly telemetry: boolean;
}
