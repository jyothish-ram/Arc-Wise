import { useState, useEffect, useCallback } from 'react';

interface ProviderConfig {
  id: string;
  name: string;
  description: string;
  docsUrl: string;
  keyPrefix?: string;
  supportsCustomEndpoint?: boolean;
  isOnDevice?: boolean;
}

const PROVIDERS: ProviderConfig[] = [
  {
    id: 'openai',
    name: 'OpenAI',
    description: 'GPT-4o, o3, o4-mini and more.',
    docsUrl: 'https://platform.openai.com/api-keys',
    keyPrefix: 'sk-',
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    description: 'Claude 4 Opus, Sonnet, Haiku.',
    docsUrl: 'https://console.anthropic.com/settings/keys',
    keyPrefix: 'sk-ant-',
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    description: 'Gemini 2.5 Pro and Flash.',
    docsUrl: 'https://aistudio.google.com/apikey',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    description: '100+ models via a single API.',
    docsUrl: 'https://openrouter.ai/keys',
    keyPrefix: 'sk-or-',
  },
  {
    id: 'ollama',
    name: 'Ollama (Local)',
    description: 'Run models locally — no API key needed.',
    docsUrl: 'https://ollama.com',
    supportsCustomEndpoint: true,
  },
  {
    id: 'lmstudio',
    name: 'LM Studio (Local)',
    description: 'Local models via LM Studio — no API key needed.',
    docsUrl: 'https://lmstudio.ai',
    supportsCustomEndpoint: true,
  },
  {
    id: 'gemini-nano',
    name: 'Gemini Nano (On-Device)',
    description: "Chrome's built-in AI — zero network calls.",
    docsUrl: 'https://developer.chrome.com/docs/ai/built-in',
    isOnDevice: true,
  },
];

interface StoredProviderConfig {
  apiKey?: string;
  endpoint?: string;
  isValid?: boolean;
}

// ── Gemini Nano Types & Hook ──
interface LanguageModelCapabilities {
  available: 'readily' | 'after-download' | 'no';
}
interface LanguageModelSession {
  destroy(): void;
}
interface LanguageModelFactory {
  capabilities(): Promise<LanguageModelCapabilities>;
  create(options?: {
    monitor?: (m: EventTarget) => void;
  }): Promise<LanguageModelSession>;
}
declare global {
  interface Window {
    ai?: { languageModel: LanguageModelFactory };
  }
}

type NanoStatus = 'checking' | 'unsupported' | 'download-required' | 'ready' | 'downloading';

function useGeminiNanoStatus() {
  const [status, setStatus] = useState<NanoStatus>('checking');
  const [progress, setProgress] = useState<{ loaded: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const getAiModel = () => {
    const g = globalThis as any;
    if (g.ai?.languageModel) return g.ai.languageModel;
    if (g.chrome?.aiOriginTrial?.languageModel) return g.chrome.aiOriginTrial.languageModel;
    return null;
  };

  const checkStatus = useCallback(async () => {
    try {
      const ai = getAiModel();
      if (!ai) {
        setStatus('unsupported');
        return;
      }
      const caps = await ai.capabilities();
      if (caps.available === 'no') {
        setStatus('unsupported');
      } else if (caps.available === 'after-download') {
        setStatus('download-required');
      } else if (caps.available === 'readily') {
        setStatus('ready');
      }
    } catch (err: any) {
      console.error('Failed to check Gemini Nano status:', err);
      setStatus('unsupported');
    }
  }, []);

  useEffect(() => {
    checkStatus();
  }, [checkStatus]);

  const download = async () => {
    setStatus('downloading');
    setProgress(null);
    setError(null);
    try {
      const ai = getAiModel();
      if (!ai) throw new Error('Prompt API not found');
      
      const session = await ai.create({
        monitor(m: EventTarget) {
          m.addEventListener('downloadprogress', (e: any) => {
            setProgress({ loaded: e.loaded, total: e.total });
          });
        }
      });
      // Destroy the dummy session immediately after it's downloaded
      session.destroy();
      setStatus('ready');
    } catch (err: any) {
      console.error('Download failed:', err);
      setError(err.message || 'Failed to download model.');
      setStatus('download-required');
    }
  };

  return { status, progress, error, download, checkStatus };
}

/** BYOK API key management page. */
export function APIKeys() {
  const [configs, setConfigs] = useState<Record<string, StoredProviderConfig>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [draftKey, setDraftKey] = useState('');
  const [draftEndpoint, setDraftEndpoint] = useState('');
  const [validating, setValidating] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<Record<string, 'saved' | 'error' | null>>({});

  const nano = useGeminiNanoStatus();

  // Load stored configs on mount
  useEffect(() => {
    chrome.storage.local.get(['providers'], (result) => {
      if (result.providers) {
        const loaded: Record<string, StoredProviderConfig> = {};
        for (const p of result.providers as Array<{ id: string; apiKey?: string; baseUrl?: string }>) {
          loaded[p.id] = {
            apiKey: p.apiKey ? '***configured***' : (p.baseUrl ? 'local' : undefined),
            endpoint: p.baseUrl,
            isValid: true,
          };
        }
        setConfigs(loaded);
      }
    });
  }, []);

  const startEditing = (providerId: string) => {
    setEditing(providerId);
    setDraftKey('');
    const config = configs[providerId];
    setDraftEndpoint(config?.endpoint ?? '');
  };

  const cancelEditing = () => {
    setEditing(null);
    setDraftKey('');
    setDraftEndpoint('');
  };

  const saveKey = useCallback(async (provider: ProviderConfig) => {
    setValidating(provider.id);
    try {
      const isLocal = !!provider.supportsCustomEndpoint || !!provider.isOnDevice;
      const endpoint = draftEndpoint || undefined;

      // Build the providers array that the service worker expects
      // This is the canonical storage format used by both orchestrators
      const existingResult = await chrome.storage.local.get('providers');
      const providers: Array<{ id: string; name: string; apiKey?: string; baseUrl?: string; enabled: boolean }> =
        existingResult.providers ?? [];

      // Update or add this provider
      const existingIdx = providers.findIndex(p => p.id === provider.id);
      const providerEntry = {
        id: provider.id,
        name: provider.name,
        apiKey: draftKey || undefined,
        baseUrl: endpoint,
        enabled: true,
      };

      if (existingIdx >= 0) {
        providers[existingIdx] = providerEntry;
      } else {
        providers.push(providerEntry);
      }

      // Save to chrome.storage.local
      await chrome.storage.local.set({ providers });

      // Always set the most recently configured provider as default
      const settingsResult = await chrome.storage.local.get('settings');
      const settings = settingsResult.settings ?? {};
      await chrome.storage.local.set({ settings: { ...settings, defaultProvider: provider.id } });

      // Update local state for display
      const updated = {
        ...configs,
        [provider.id]: {
          apiKey: draftKey ? '***configured***' : (isLocal ? 'local' : undefined),
          endpoint,
          isValid: true,
        },
      };
      setConfigs(updated);

      setSaveStatus(prev => ({ ...prev, [provider.id]: 'saved' }));
      setTimeout(() => setSaveStatus(prev => ({ ...prev, [provider.id]: null })), 3000);
      setEditing(null);
    } catch (err) {
      console.error('Failed to save provider:', err);
      setSaveStatus(prev => ({ ...prev, [provider.id]: 'error' }));
    } finally {
      setValidating(null);
    }
  }, [configs, draftKey, draftEndpoint]);

  const removeKey = async (providerId: string) => {
    const updated = { ...configs };
    delete updated[providerId];
    setConfigs(updated);

    // Remove from the providers array
    const existingResult = await chrome.storage.local.get('providers');
    const providers: Array<{ id: string }> = existingResult.providers ?? [];
    const filtered = providers.filter(p => p.id !== providerId);
    await chrome.storage.local.set({ providers: filtered });
  };



  return (
    <div className="aw-page">
      <header className="aw-page__header">
        <h1 className="aw-page__title">API Keys</h1>
        <p className="aw-page__subtitle">
          Your keys are encrypted locally and never leave your browser.
        </p>
      </header>



      {/* Provider cards */}
      <section aria-labelledby="providers-heading">
        <h2 id="providers-heading" className="aw-sr-only">AI Providers</h2>
        <div className="aw-provider-grid">
          {PROVIDERS.map(provider => {
            const config = configs[provider.id];
            const isEditing = editing === provider.id;
            const status = saveStatus[provider.id];

            return (
              <article
                key={provider.id}
                className={`aw-provider-card aw-glass aw-glass--card${config?.isValid ? ' aw-provider-card--valid' : ''}`}
                aria-label={`${provider.name} configuration`}
              >
                <div className="aw-provider-card__header">
                  <div>
                    <h3 className="aw-provider-card__name">{provider.name}</h3>
                    <p className="aw-provider-card__desc">{provider.description}</p>
                  </div>
                  <div className="aw-provider-card__status">
                    {config?.isValid ? (
                      <span className="aw-badge aw-badge--success" aria-label="Connected">✓</span>
                    ) : config?.apiKey ? (
                      <span className="aw-badge aw-badge--error" aria-label="Invalid key">✗</span>
                    ) : provider.isOnDevice ? (
                      <span className="aw-badge aw-badge--info" aria-label="Built-in">Built-in</span>
                    ) : (
                      <span className="aw-badge" aria-label="Not configured">—</span>
                    )}
                  </div>
                </div>

                {!provider.isOnDevice && (
                  <>
                    {isEditing ? (
                      <div className="aw-provider-card__edit aw-animate-in">
                        {!provider.supportsCustomEndpoint && (
                          <>
                        <label className="aw-label" htmlFor={`key-${provider.id}`}>
                          API Key
                          {provider.keyPrefix && (
                            <span className="aw-label__hint">starts with {provider.keyPrefix}</span>
                          )}
                        </label>
                        <input
                          id={`key-${provider.id}`}
                          type="password"
                          className="aw-input aw-input--mono"
                          placeholder={`Enter your ${provider.name} API key…`}
                          value={draftKey}
                          onChange={e => setDraftKey(e.target.value)}
                          autoComplete="off"
                          aria-describedby={`key-help-${provider.id}`}
                        />
                          </>
                        )}
                        <p id={`key-help-${provider.id}`} className="aw-input-help">
                          <a
                            href={provider.docsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="aw-link"
                          >
                            Get your API key ↗
                          </a>
                        </p>

                        {provider.supportsCustomEndpoint && (
                          <>
                            <label className="aw-label" htmlFor={`endpoint-${provider.id}`}>
                              Endpoint URL
                              <span className="aw-label__hint">
                                default: {provider.id === 'lmstudio' ? 'http://localhost:1234' : 'http://localhost:11434'}
                              </span>
                            </label>
                            <input
                              id={`endpoint-${provider.id}`}
                              type="url"
                              className="aw-input aw-input--mono"
                              placeholder={provider.id === 'lmstudio' ? 'http://localhost:1234' : 'http://localhost:11434'}
                              value={draftEndpoint}
                              onChange={e => setDraftEndpoint(e.target.value)}
                              autoComplete="off"
                            />
                          </>
                        )}

                        {status === 'error' && (
                          <p className="aw-input-error" role="alert">
                            Key validation failed. Please check your key and try again.
                          </p>
                        )}

                        <div className="aw-provider-card__actions">
                          <button
                            className="aw-btn aw-btn--primary aw-btn--sm"
                            onClick={() => saveKey(provider)}
                            disabled={validating === provider.id || (!draftKey && !provider.supportsCustomEndpoint && !provider.isOnDevice)}
                          >
                            {validating === provider.id ? 'Validating…' : provider.supportsCustomEndpoint ? 'Save' : 'Save & Validate'}
                          </button>
                          <button
                            className="aw-btn aw-btn--ghost aw-btn--sm"
                            onClick={cancelEditing}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="aw-provider-card__actions">
                        <button
                          className="aw-btn aw-btn--secondary aw-btn--sm"
                          onClick={() => startEditing(provider.id)}
                          aria-label={config?.apiKey ? `Edit ${provider.name} API key` : `Add ${provider.name} API key`}
                        >
                          {config?.apiKey ? 'Edit Key' : 'Add Key'}
                        </button>
                        {config?.apiKey && (
                          <button
                            className="aw-btn aw-btn--ghost aw-btn--sm aw-btn--danger"
                            onClick={() => removeKey(provider.id)}
                            aria-label={`Remove ${provider.name} API key`}
                          >
                            Remove
                          </button>
                        )}
                        {status === 'saved' && (
                          <span className="aw-save-confirm" aria-live="polite">✓ Saved</span>
                        )}
                      </div>
                    )}
                  </>
                )}

                {provider.isOnDevice && (
                  <div className="aw-mt-4 aw-p-4 aw-bg-gray-800/50 aw-rounded-lg aw-border aw-border-white/5">
                    <h4 className="aw-text-sm aw-font-semibold aw-mb-2">On-Device AI Status</h4>
                    
                    {nano.status === 'checking' && <p className="aw-text-sm aw-text--muted">Checking device capabilities...</p>}
                    
                    {nano.status === 'unsupported' && (
                      <div className="aw-text-sm aw-text--muted">
                        <p className="aw-mb-2">⚠️ Your browser does not support the Prompt API.</p>
                        <p>To use Gemini Nano, ensure you are on Chrome 129+ and have enabled the following flags:</p>
                        <ul className="aw-list-disc aw-pl-5 aw-mt-1 aw-space-y-1">
                          <li><code className="aw-bg-black/30 aw-px-1 aw-rounded">chrome://flags/#prompt-api-for-extension</code> (or <code>#prompt-api-for-gemini-nano</code>)</li>
                          <li><code className="aw-bg-black/30 aw-px-1 aw-rounded">chrome://flags/#optimization-guide-on-device-model</code> (Set to <strong>Enabled BypassPerfRequirement</strong>)</li>
                        </ul>
                      </div>
                    )}

                    {nano.status === 'download-required' && (
                      <div className="aw-text-sm aw-text--muted">
                        <p className="aw-mb-3">The model is available but needs to be downloaded to your device (approx. 1.5GB).</p>
                        <button onClick={nano.download} className="aw-btn aw-btn--primary">
                          Download & Enable
                        </button>
                        {nano.error && <p className="aw-text-red-400 aw-mt-2">{nano.error}</p>}
                      </div>
                    )}

                    {nano.status === 'downloading' && (
                      <div className="aw-text-sm aw-text--muted">
                        <p className="aw-mb-2">Downloading model...</p>
                        {nano.progress && (
                          <div className="aw-w-full aw-bg-black/30 aw-rounded-full aw-h-2 aw-overflow-hidden">
                            <div 
                              className="aw-bg-purple-500 aw-h-full aw-transition-all aw-duration-300"
                              style={{ width: `${(nano.progress.loaded / nano.progress.total) * 100}%` }}
                            />
                          </div>
                        )}
                        {nano.progress && (
                          <p className="aw-text-xs aw-mt-1 aw-text-right">
                            {Math.round(nano.progress.loaded / 1024 / 1024)} / {Math.round(nano.progress.total / 1024 / 1024)} MB
                          </p>
                        )}
                      </div>
                    )}

                    {nano.status === 'ready' && (
                      <div className="aw-text-sm aw-text--muted">
                        <p className="aw-mb-3 aw-text-green-400">✓ Model is downloaded and ready.</p>
                        {!configs[provider.id]?.isValid ? (
                          <button 
                            onClick={() => saveKey(provider)} 
                            className="aw-btn aw-btn--primary"
                          >
                            Register in Arc-Wise
                          </button>
                        ) : (
                          <div className="aw-flex aw-items-center aw-gap-3">
                            <span className="aw-bg-green-500/20 aw-text-green-300 aw-px-2 aw-py-1 aw-rounded aw-text-xs">Active</span>
                            <button 
                              onClick={() => removeKey(provider.id)} 
                              className="aw-btn aw-btn--ghost aw-btn--sm aw-btn--danger"
                              title="Unregisters the model from Arc-Wise. To delete files from disk, visit chrome://components."
                            >
                              Remove
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
