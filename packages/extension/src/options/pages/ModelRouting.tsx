import { useState, useEffect, useCallback, useRef } from 'react';
import type { FetchedModel, ProviderId } from '../../types';

type TaskType = 'default' | 'summarization' | 'qa' | 'translation' | 'code' | 'creative' | 'agent';

interface TaskConfig {
  label: string;
  description: string;
  icon: string;
}

interface RoutingEntry {
  providerId: string;
  modelId: string;
}

interface ProviderInfo {
  id: string;
  name: string;
  hasKey: boolean;
  baseUrl?: string;
  apiKey?: string;
}

const TASKS: Record<TaskType, TaskConfig> = {
  default: { label: 'Default', description: 'Fallback when no specific route matches', icon: '*' },
  summarization: { label: 'Summarization', description: 'Page summaries, key points extraction', icon: '=' },
  qa: { label: 'Q&A', description: 'Answering questions about content', icon: '?' },
  translation: { label: 'Translation', description: 'Translate content to other languages', icon: '@' },
  code: { label: 'Code', description: 'Code explanation and generation', icon: '>' },
  creative: { label: 'Creative', description: 'Rewrites, emails, creative content', icon: '~' },
  agent: { label: 'Agent Actions', description: 'DOM automation and multi-step tasks', icon: '#' },
};

const TASK_ORDER: TaskType[] = ['default', 'summarization', 'qa', 'translation', 'code', 'creative', 'agent'];

const ALL_PROVIDER_IDS: ProviderId[] = ['openai', 'anthropic', 'gemini', 'ollama', 'lmstudio', 'openrouter', 'gemini-nano'];

const PROVIDER_NAMES: Record<string, string> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  gemini: 'Google Gemini',
  ollama: 'Ollama',
  lmstudio: 'LM Studio',
  openrouter: 'OpenRouter',
  'gemini-nano': 'Gemini Nano (On-Device)',
};

/** Per-task model routing configuration with dynamic model fetching. */
export function ModelRouting() {
  const [routing, setRouting] = useState<Record<TaskType, RoutingEntry>>({
    default: { providerId: '', modelId: '' },
    summarization: { providerId: '', modelId: '' },
    qa: { providerId: '', modelId: '' },
    translation: { providerId: '', modelId: '' },
    code: { providerId: '', modelId: '' },
    creative: { providerId: '', modelId: '' },
    agent: { providerId: '', modelId: '' },
  });
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [modelsMap, setModelsMap] = useState<Record<string, FetchedModel[]>>({});
  const [loadingModels, setLoadingModels] = useState<Record<string, boolean>>({});
  const [saved, setSaved] = useState(false);
  const listenerAttached = useRef(false);

  // Listen for MODELS_FETCHED messages from the service worker
  useEffect(() => {
    if (listenerAttached.current) return;
    listenerAttached.current = true;

    const handleMessage = (message: { type?: string; providerId?: string; models?: FetchedModel[] }) => {
      if (message.type === 'MODELS_FETCHED' && message.providerId) {
        setModelsMap((prev) => ({
          ...prev,
          [message.providerId!]: message.models ?? [],
        }));
        setLoadingModels((prev) => ({
          ...prev,
          [message.providerId!]: false,
        }));
      }
    };

    chrome.runtime.onMessage.addListener(handleMessage);
    return () => {
      chrome.runtime.onMessage.removeListener(handleMessage);
      listenerAttached.current = false;
    };
  }, []);

  // Load saved routing and provider configs on mount
  useEffect(() => {
    chrome.storage.local.get(['settings', 'providers'], (result) => {
      // Load routing
      const savedRouting = result.settings?.modelRouting as Record<TaskType, RoutingEntry> | undefined;
      if (savedRouting) {
        setRouting((prev) => ({ ...prev, ...savedRouting }));
      }

      // Load provider info from the canonical providers array
      const storedProviders = (result.providers ?? []) as Array<{ id: string; apiKey?: string; baseUrl?: string; enabled?: boolean }>;
      const storedMap = new Map(storedProviders.map(p => [p.id, p]));
      const LOCAL_IDS = new Set(['ollama', 'lmstudio']);

      const providerList: ProviderInfo[] = ALL_PROVIDER_IDS.map((id) => {
        const stored = storedMap.get(id);
        const needsKey = !LOCAL_IDS.has(id);
        const hasKey = needsKey ? !!stored?.apiKey : !!stored;
        return {
          id,
          name: PROVIDER_NAMES[id] ?? id,
          hasKey,
          baseUrl: stored?.baseUrl,
          apiKey: stored?.apiKey,
        };
      });
      setProviders(providerList);
    });
  }, []);

  // Fetch models for a provider
  const requestModels = useCallback((providerId: string, force = false) => {
    if (loadingModels[providerId]) return;
    if (!force && modelsMap[providerId] !== undefined) return;

    const provider = providers.find((p) => p.id === providerId);
    if (!provider) return;

    setLoadingModels((prev) => ({ ...prev, [providerId]: true }));

    chrome.runtime.sendMessage({
      type: 'FETCH_MODELS',
      providerId,
      apiKey: provider.apiKey,
      baseUrl: provider.baseUrl,
      id: `fetch-${Date.now()}`,
      timestamp: Date.now(),
    });

    // Timeout: stop loading after 8 seconds if no response
    setTimeout(() => {
      setLoadingModels((prev) => {
        if (prev[providerId]) return { ...prev, [providerId]: false };
        return prev;
      });
    }, 8000);
  }, [loadingModels, modelsMap, providers]);

  // Fetch models for initially saved providers
  useEffect(() => {
    if (providers.length === 0) return;
    
    const activeProviders = new Set<string>();
    Object.values(routing).forEach((entry) => {
      if (entry.providerId) activeProviders.add(entry.providerId);
    });

    activeProviders.forEach((providerId) => {
      requestModels(providerId);
    });
  }, [providers, routing, requestModels]);

  // When a provider is selected for a task, fetch its models
  const handleProviderChange = (task: TaskType, providerId: string) => {
    setRouting((prev) => ({
      ...prev,
      [task]: { providerId, modelId: '' },
    }));

    if (providerId && !modelsMap[providerId]) {
      requestModels(providerId);
    }
  };

  const handleModelChange = (task: TaskType, modelId: string) => {
    setRouting((prev) => ({
      ...prev,
      [task]: { ...prev[task], modelId },
    }));
  };

  const saveRouting = async () => {
    const result = await chrome.storage.local.get('settings');
    const settings = result.settings ?? {};
    settings.modelRouting = routing;
    await chrome.storage.local.set({ settings });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <div className="aw-page">
      <header className="aw-page__header">
        <h1 className="aw-page__title">Model Routing</h1>
        <p className="aw-page__subtitle">
          Assign different providers and models to different tasks for optimal cost and quality.
        </p>
      </header>

      <section className="aw-section">
        <table className="aw-routing-table">
          <thead>
            <tr>
              <th>Task</th>
              <th>Provider</th>
              <th>Model</th>
            </tr>
          </thead>
          <tbody>
            {TASK_ORDER.map((taskId) => {
              const task = TASKS[taskId];
              const entry = routing[taskId];
              const models = entry.providerId ? (modelsMap[entry.providerId] ?? []) : [];
              const isLoading = entry.providerId ? (loadingModels[entry.providerId] ?? false) : false;

              return (
                <tr key={taskId}>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <span
                        style={{
                          width: '24px',
                          height: '24px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          borderRadius: '6px',
                          background: 'var(--aw-layer-2)',
                          fontSize: '12px',
                          fontFamily: 'var(--aw-font-mono)',
                          flexShrink: 0,
                        }}
                        aria-hidden="true"
                      >
                        {task.icon}
                      </span>
                      <div>
                        <div style={{ fontWeight: 500, color: 'var(--aw-text-title)' }}>
                          {task.label}
                        </div>
                        <div style={{ fontSize: 'var(--aw-text-xs)', color: 'var(--aw-text-tertiary)' }}>
                          {task.description}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <select
                      className="aw-select"
                      value={entry.providerId}
                      onChange={(e) => handleProviderChange(taskId, e.target.value)}
                      aria-label={`Provider for ${task.label}`}
                      style={{ minWidth: '140px' }}
                    >
                      <option value="">-- Select --</option>
                      {providers.map((p) => (
                        <option key={p.id} value={p.id} disabled={!p.hasKey}>
                          {p.name}{!p.hasKey ? ' (no key)' : ''}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: '180px' }}>
                      <select
                        className="aw-select"
                        value={entry.modelId}
                        onChange={(e) => handleModelChange(taskId, e.target.value)}
                        disabled={!entry.providerId || isLoading}
                        aria-label={`Model for ${task.label}`}
                        style={{ flex: 1 }}
                      >
                        <option value="">
                          {!entry.providerId ? '— select provider first —'
                            : isLoading ? 'Loading models…'
                            : models.length === 0 ? '— no models available —'
                            : '— select model —'}
                        </option>
                        {models.map((m) => (
                          <option key={m.id} value={m.id}>{m.name}</option>
                        ))}
                      </select>
                      {isLoading && (
                        <span
                          style={{ width: 16, height: 16, border: '2px solid var(--aw-border-subtle)', borderTopColor: 'var(--aw-accent-base)', borderRadius: '50%', animation: 'aw-spin 0.6s linear infinite', flexShrink: 0 }}
                          aria-label="Loading"
                        />
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <div className="aw-page__footer" style={{ display: 'flex', alignItems: 'center', gap: 'var(--aw-space-3)' }}>
        <button className="aw-btn aw-btn--primary" onClick={saveRouting}>
          Save Routing
        </button>
        {saved && <span className="aw-save-confirm" aria-live="polite">Saved</span>}
      </div>

      <div className="aw-info-box aw-glass">
        <strong>Tip:</strong> The "Default" row is used as a fallback when no specific route is configured for a task.
        Use local models (Ollama, LM Studio) for privacy-sensitive tasks. Use cloud models for tasks
        requiring stronger reasoning.
      </div>
    </div>
  );
}
