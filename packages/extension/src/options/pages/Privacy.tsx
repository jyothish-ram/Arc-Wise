import { useState, useEffect } from 'react';

type RetentionPeriod = '7d' | '30d' | 'forever' | 'never';

interface PrivacySettings {
  historyRetention: RetentionPeriod;
  telemetryEnabled: boolean;
}

const RETENTION_OPTIONS: { value: RetentionPeriod; label: string; desc: string }[] = [
  { value: 'never', label: 'Never', desc: 'Conversations are not saved' },
  { value: '7d', label: '7 days', desc: 'Automatically deleted after 7 days' },
  { value: '30d', label: '30 days', desc: 'Automatically deleted after 30 days' },
  { value: 'forever', label: 'Forever', desc: 'Kept until you manually clear' },
];

const PERMISSIONS_USED = [
  { permission: 'tabs', why: 'Read the current tab URL and title to provide page context to the AI.' },
  { permission: 'scripting', why: 'Inject content scripts to extract page content and enable DOM automation.' },
  { permission: 'storage', why: 'Store your encrypted API keys, settings, and conversation history locally.' },
  { permission: 'sidePanel', why: 'Show the AI chat interface in Chrome\'s built-in side panel.' },
  { permission: 'contextMenus', why: 'Add "Summarize" and "Explain" options to the right-click context menu.' },
  { permission: 'alarms', why: 'Schedule recurring workflows (e.g. "Check this page daily for changes").' },
  { permission: 'notifications', why: 'Notify you when a background workflow completes.' },
  { permission: '<all_urls>', why: 'Allow the AI to read and interact with any webpage you navigate to. You can restrict this in Chrome\'s extension settings.' },
];

/** Privacy and data control settings. */
export function Privacy() {
  const [settings, setSettings] = useState<PrivacySettings>({
    historyRetention: '30d',
    telemetryEnabled: false,
  });
  const [clearing, setClearing] = useState(false);
  const [clearDone, setClearDone] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [saved, setSaved] = useState(false);
  const [storageBytes, setStorageBytes] = useState<number | null>(null);

  const fetchStorageSize = () => {
    if (chrome.storage && chrome.storage.local.getBytesInUse) {
      chrome.storage.local.getBytesInUse(null, (bytes) => setStorageBytes(bytes));
    }
  };

  useEffect(() => {
    fetchStorageSize();
    chrome.storage.local.get('settings', result => {
      if (result.settings) {
        setSettings({
          historyRetention: result.settings.historyRetention || '30d',
          telemetryEnabled: result.settings.telemetryEnabled || false
        });
      }
    });
  }, []);

  const save = async () => {
    const { settings: currentSettings } = await chrome.storage.local.get('settings');
    await chrome.storage.local.set({ 
      settings: { ...currentSettings, historyRetention: settings.historyRetention, telemetryEnabled: settings.telemetryEnabled } 
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const clearAllData = async () => {
    if (!confirm('This will delete all conversations, settings, and encrypted keys. This cannot be undone. Continue?')) return;
    setClearing(true);
    await chrome.storage.local.clear();
    setClearDone(true);
    setClearing(false);
    fetchStorageSize();
    setTimeout(() => setClearDone(false), 3000);
  };

  const exportData = async () => {
    setExporting(true);
    const data = await chrome.storage.local.get(null);
    const safeData = { ...data };
    delete safeData.providerConfigs;
    delete safeData.providers;
    delete safeData.arc_wise_vault;
    delete safeData.masterPasswordSet;
    const blob = new Blob([JSON.stringify(safeData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `arc-wise-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setExporting(false);
  };

  return (
    <div className="aw-page">
      <header className="aw-page__header">
        <h1 className="aw-page__title">Privacy</h1>
        <p className="aw-page__subtitle">
          Arc-Wise is 100% client-side. Your data never leaves your browser.
        </p>
      </header>

      {/* Data retention */}
      <section className="aw-section aw-glass aw-glass--card" aria-labelledby="retention-heading">
        <h2 id="retention-heading" className="aw-section__title">Conversation History</h2>
        <div
          className="aw-radio-group aw-radio-group--vertical"
          role="radiogroup"
          aria-labelledby="retention-heading"
        >
          {RETENTION_OPTIONS.map(opt => (
            <label
              key={opt.value}
              className={`aw-radio-row${settings.historyRetention === opt.value ? ' aw-radio-row--selected' : ''}`}
            >
              <input
                type="radio"
                name="retention"
                value={opt.value}
                checked={settings.historyRetention === opt.value}
                onChange={() => setSettings(prev => ({ ...prev, historyRetention: opt.value }))}
                className="aw-radio aw-sr-only"
              />
              <div className="aw-radio-row__indicator" />
              <div className="aw-radio-row__text">
                <span className="aw-radio-row__label">{opt.label}</span>
                <span className="aw-radio-row__desc">{opt.desc}</span>
              </div>
            </label>
          ))}
        </div>
      </section>

      {/* Telemetry */}
      <section className="aw-section aw-glass aw-glass--card" aria-labelledby="telemetry-heading">
        <div className="aw-section__header">
          <h2 id="telemetry-heading" className="aw-section__title">Anonymous Usage Data</h2>
          <span className="aw-badge">Off by default</span>
        </div>
        <p className="aw-text-sm">
          Help improve Arc-Wise by sharing anonymous usage statistics (feature usage counts,
          error rates). No conversation content, API keys, or personal data is ever collected.
        </p>
        <label className="aw-toggle-row">
          <div className="aw-toggle-row__text">
            <span className="aw-toggle-row__label">Share anonymous statistics</span>
          </div>
          <button
            role="switch"
            aria-checked={settings.telemetryEnabled}
            className={`aw-toggle${settings.telemetryEnabled ? ' aw-toggle--on' : ''}`}
            onClick={() => setSettings(prev => ({ ...prev, telemetryEnabled: !prev.telemetryEnabled }))}
            aria-label="Share anonymous statistics"
          >
            <span className="aw-toggle__thumb" />
          </button>
        </label>
      </section>

      {/* Permissions transparency */}
      <section className="aw-section aw-glass aw-glass--card" aria-labelledby="perms-heading">
        <h2 id="perms-heading" className="aw-section__title">Permissions Explained</h2>
        <dl className="aw-permissions-list">
          {PERMISSIONS_USED.map(({ permission, why }) => (
            <div key={permission} className="aw-permission-item">
              <dt className="aw-permission-item__name">
                <code className="aw-inline-code">{permission}</code>
              </dt>
              <dd className="aw-permission-item__reason">{why}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* Data controls */}
      <section className="aw-section aw-glass aw-glass--card" aria-labelledby="data-heading">
        <div className="aw-section__header">
          <h2 id="data-heading" className="aw-section__title">Data Controls</h2>
          {storageBytes !== null && (
            <span className="aw-badge">
              Storage Used: {storageBytes > 1024 * 1024 ? (storageBytes / 1024 / 1024).toFixed(2) + ' MB' : (storageBytes / 1024).toFixed(2) + ' KB'}
            </span>
          )}
        </div>
        <div className="aw-data-controls">
          <div className="aw-data-controls__item">
            <div>
              <p className="aw-data-controls__label">Export Data</p>
              <p className="aw-data-controls__desc">Download your settings and conversations as JSON. API keys are excluded.</p>
            </div>
            <button
              className="aw-btn aw-btn--secondary aw-btn--sm"
              onClick={exportData}
              disabled={exporting}
              aria-label="Export Arc-Wise data as JSON"
            >
              {exporting ? 'Exporting…' : 'Export JSON'}
            </button>
          </div>

          <div className="aw-data-controls__item aw-data-controls__item--danger">
            <div>
              <p className="aw-data-controls__label">Clear All Data</p>
              <p className="aw-data-controls__desc">Delete all conversations, settings, and encrypted API keys. Cannot be undone.</p>
            </div>
            <button
              className="aw-btn aw-btn--ghost aw-btn--sm aw-btn--danger"
              onClick={clearAllData}
              disabled={clearing}
              aria-label="Clear all Arc-Wise data permanently"
            >
              {clearing ? 'Clearing…' : clearDone ? '✓ Cleared' : 'Clear All Data'}
            </button>
          </div>
        </div>
      </section>

      <div className="aw-page__footer">
        <button className="aw-btn aw-btn--primary" onClick={save}>
          Save Privacy Settings
        </button>
        {saved && <span className="aw-save-confirm" aria-live="polite">✓ Saved</span>}
      </div>
    </div>
  );
}
