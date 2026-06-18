/* ──────────────────────────────────────────────────────────────────────────────
 * Arc-Wise Shared Types
 * All cross-boundary type definitions live here so every layer speaks the
 * same language: service-worker ↔ content-script ↔ side-panel ↔ options.
 * ────────────────────────────────────────────────────────────────────────── */

// ── Provider & Model ────────────────────────────────────────────────────────

export type ProviderId =
  | 'openai'
  | 'anthropic'
  | 'google'
  | 'gemini'
  | 'ollama'
  | 'lmstudio'
  | 'openrouter'
  | 'gemini-nano';

export interface ProviderConfig {
  id: ProviderId;
  name: string;
  apiKey?: string;
  baseUrl?: string;
  enabled: boolean;
}

export interface ModelConfig {
  providerId: ProviderId;
  modelId: string;
  displayName: string;
}

export interface FetchedModel {
  id: string;
  name: string;
  providerId: string;
}

export type TaskCategory =
  | 'summarization'
  | 'qa'
  | 'translation'
  | 'code'
  | 'creative'
  | 'agent';

export interface TaskRouting {
  task: TaskCategory;
  model: ModelConfig;
  temperature: number;
  maxTokens: number;
}

// ── Messages (discriminated union) ──────────────────────────────────────────

export type MessageType =
  | 'AI_REQUEST'
  | 'AI_RESPONSE_CHUNK'
  | 'AI_RESPONSE_DONE'
  | 'AI_RESPONSE_ERROR'
  | 'GET_PAGE_CONTEXT'
  | 'PAGE_CONTEXT_RESULT'
  | 'GET_ACCESSIBILITY_TREE'
  | 'ACCESSIBILITY_TREE_RESULT'
  | 'AGENT_ACTION'
  | 'VAULT_UNLOCK'
  | 'VAULT_LOCK'
  | 'OPEN_COMMAND_PALETTE'
  | 'OPEN_SIDE_PANEL'
  | 'SELECTION_ACTION'
  | 'SELECTION_ACTION_RELAY'
  | 'CONTEXT_MENU_ACTION'
  | 'TOGGLE_FLOATING_BAR'
  | 'FETCH_MODELS'
  | 'MODELS_FETCHED'
  | 'EXECUTE_WORKFLOW'
  | 'GET_TAB_ID';

export interface BaseMessage {
  type: MessageType;
  id: string;
  timestamp: number;
}

export interface AIRequestMessage extends BaseMessage {
  type: 'AI_REQUEST';
  prompt: string;
  context?: PageContext;
  conversationId: string;
  history: ConversationMessage[];
  taskCategory?: TaskCategory;
  agentMode?: boolean;
  vaultIsLocked?: boolean;
  tabId?: number;
}

// ── Workflows ────────────────────────────────────────────────────────────────

export type WorkflowStepType = 'navigate' | 'click' | 'type' | 'extract' | 'ai_prompt' | 'condition';

export interface WorkflowStep {
  id: string;
  type: WorkflowStepType;
  description: string;
  params: Record<string, any>;
  nextStepId?: string; // If undefined, this is the last step
}

export interface Workflow {
  id: string;
  name: string;
  description: string;
  steps: WorkflowStep[];
  startingStepId: string;
}

export interface WorkflowContext {
  variables: Record<string, any>;
  currentStepId: string;
}

export interface ExecuteWorkflowMessage extends BaseMessage {
  type: 'EXECUTE_WORKFLOW';
  workflow: Workflow;
}

export interface AIResponseChunkMessage extends BaseMessage {
  type: 'AI_RESPONSE_CHUNK';
  chunk: string;
  conversationId: string;
}

export interface AIResponseDoneMessage extends BaseMessage {
  type: 'AI_RESPONSE_DONE';
  conversationId: string;
  fullResponse: string;
}

export interface AIResponseErrorMessage extends BaseMessage {
  type: 'AI_RESPONSE_ERROR';
  conversationId: string;
  error: string;
  code?: string;
}

export interface GetPageContextMessage extends BaseMessage {
  type: 'GET_PAGE_CONTEXT';
}

export interface PageContextResultMessage extends BaseMessage {
  type: 'PAGE_CONTEXT_RESULT';
  context: PageContext;
}

export interface GetAccessibilityTreeMessage extends BaseMessage {
  type: 'GET_ACCESSIBILITY_TREE';
}

export interface AccessibilityTreeResultMessage extends BaseMessage {
  type: 'ACCESSIBILITY_TREE_RESULT';
  tree: AccessibilityNode[];
}

export interface SelectionActionMessage extends BaseMessage {
  type: 'SELECTION_ACTION';
  action: 'explain' | 'summarize' | 'translate' | 'expand' | 'simplify';
  selectedText: string;
  pageUrl: string;
}

export interface ContextMenuActionMessage extends BaseMessage {
  type: 'CONTEXT_MENU_ACTION';
  action: string;
  selectedText?: string;
  pageUrl: string;
}

export interface OpenCommandPaletteMessage extends BaseMessage {
  type: 'OPEN_COMMAND_PALETTE';
}

export interface ToggleFloatingBarMessage extends BaseMessage {
  type: 'TOGGLE_FLOATING_BAR';
  visible: boolean;
}

export interface FetchModelsMessage extends BaseMessage {
  type: 'FETCH_MODELS';
  providerId: string;
  apiKey?: string;
  baseUrl?: string;
}

export interface ModelsFetchedMessage extends BaseMessage {
  type: 'MODELS_FETCHED';
  providerId: string;
  models: FetchedModel[];
}

export type ExtensionMessage =
  | AIRequestMessage
  | AIResponseChunkMessage
  | AIResponseDoneMessage
  | AIResponseErrorMessage
  | GetPageContextMessage
  | PageContextResultMessage
  | GetAccessibilityTreeMessage
  | AccessibilityTreeResultMessage
  | SelectionActionMessage
  | ContextMenuActionMessage
  | OpenCommandPaletteMessage
  | ToggleFloatingBarMessage
  | FetchModelsMessage
  | ModelsFetchedMessage;

// ── Page Context ────────────────────────────────────────────────────────────

export interface PageContext {
  url: string;
  title: string;
  description: string;
  mainContent: string;
  headings: Heading[];
  links: LinkInfo[];
  images: ImageInfo[];
  tables: TableInfo[];
  selectedText?: string;
  screenshotBase64?: string;
}

export interface Heading {
  level: number;
  text: string;
}

export interface LinkInfo {
  text: string;
  href: string;
}

export interface ImageInfo {
  alt: string;
  src: string;
}

export interface TableInfo {
  headers: string[];
  rows: string[][];
}

// ── Accessibility ───────────────────────────────────────────────────────────

export interface AccessibilityNode {
  role: string;
  name: string;
  description?: string;
  value?: string;
  state: Record<string, boolean>;
  selector: string;
  children?: AccessibilityNode[];
  tagName: string;
  isInteractive: boolean;
}

// ── Conversation ────────────────────────────────────────────────────────────

export interface ConversationMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: number;
  isStreaming?: boolean;
  context?: PageContext;
  toolCalls?: ToolCall[];
}

export interface Conversation {
  id: string;
  title: string;
  messages: ConversationMessage[];
  createdAt: number;
  updatedAt: number;
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  status: 'pending' | 'running' | 'completed' | 'error';
  result?: string;
}

// ── Settings ────────────────────────────────────────────────────────────────

export interface AppSettings {
  theme: 'auto' | 'dark' | 'light';
  fontSize: number;
  animationsEnabled: boolean;
  floatingBarVisible: boolean;
  selectionToolbarVisible: boolean;
  historyRetention: '7d' | '30d' | 'forever' | 'never';
  defaultProvider: ProviderId | null;
  taskRouting: TaskRouting[];
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'auto',
  fontSize: 14,
  animationsEnabled: true,
  floatingBarVisible: true,
  selectionToolbarVisible: true,
  historyRetention: '30d',
  defaultProvider: null,
  taskRouting: [],
};

// ── Commands ────────────────────────────────────────────────────────────────

export interface Command {
  id: string;
  label: string;
  description: string;
  category: 'ai' | 'navigation' | 'settings';
  icon?: string;
  shortcut?: string;
  action: () => void;
}

// ── Utilities ───────────────────────────────────────────────────────────────

export function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
}

export function createMessage<T extends ExtensionMessage>(
  partial: Omit<T, 'id' | 'timestamp'>
): T {
  return {
    ...partial,
    id: generateId(),
    timestamp: Date.now(),
  } as T;
}
