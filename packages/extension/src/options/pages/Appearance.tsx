import { useState, useEffect } from 'react';

interface AppearanceSettings {
  theme: 'auto' | 'dark' | 'light';
  fontSize: 'sm' | 'md' | 'lg';
  layoutMode: 'native-sidebar' | 'injected-sidebar' | 'bottom-bar';
  animations: boolean;
  showFloatingBar: boolean;
  showSelectionToolbar: boolean;
  panelWidth: number;
}

const DEFAULT_SETTINGS: AppearanceSettings = {
  theme: 'auto',
  fontSize: 'md',
  layoutMode: 'injected-sidebar',
  animations: true,
  showFloatingBar: true,
  showSelectionToolbar: true,
  panelWidth: 380,
};

/** Appearance and display settings. */
export function Appearance() {
  const [settings, setSettings] = useState<AppearanceSettings>(DEFAULT_SETTINGS);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    chrome.storage.local.get('settings', result => {
      if (result.settings) {
        setSettings(prev => ({ ...prev, ...result.settings }));
      }
    });
  }, []);

  const update = async <K extends keyof AppearanceSettings>(key: K, value: AppearanceSettings[K]) => {
    setSettings(prev => {
      const next = { ...prev, [key]: value };
      chrome.storage.local.get('settings').then(({ settings: currentSettings }) => {
        chrome.storage.local.set({ 
          settings: { ...currentSettings, ...next } 
        });
      });
      return next;
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };


  return (
    <div className="aw-page">
      <header className="aw-page__header">
        <h1 className="aw-page__title">Appearance</h1>
        <p className="aw-page__subtitle">Customize how Arc-Wise looks and behaves.</p>
      </header>

      {/* Theme */}
      <section className="aw-section aw-glass aw-glass--card" aria-labelledby="theme-heading">
        <h2 id="theme-heading" className="aw-section__title">Theme</h2>
        <div className="aw-radio-group" role="radiogroup" aria-labelledby="theme-heading">
          {(['auto', 'dark', 'light'] as const).map(t => (
            <label key={t} className={`aw-radio-card${settings.theme === t ? ' aw-radio-card--selected' : ''}`}>
              <input
                type="radio"
                name="theme"
                value={t}
                checked={settings.theme === t}
                onChange={() => update('theme', t)}
                className="aw-sr-only"
              />
              <span className="aw-radio-card__icon" aria-hidden="true">
                {t === 'auto' ? '🌓' : t === 'dark' ? '🌙' : '☀️'}
              </span>
              <span className="aw-radio-card__label">
                {t === 'auto' ? 'Auto' : t === 'dark' ? 'Dark' : 'Light'}
              </span>
              {t === 'auto' && (
                <span className="aw-radio-card__hint">Follows Arc / system</span>
              )}
            </label>
          ))}
        </div>
      </section>

      {/* Font size */}
      <section className="aw-section aw-glass aw-glass--card" aria-labelledby="font-heading">
        <h2 id="font-heading" className="aw-section__title">Font Size</h2>
        <div className="aw-radio-group" role="radiogroup" aria-labelledby="font-heading">
          {(['sm', 'md', 'lg'] as const).map(size => (
            <label key={size} className={`aw-radio-card${settings.fontSize === size ? ' aw-radio-card--selected' : ''}`}>
              <input
                type="radio"
                name="fontSize"
                value={size}
                checked={settings.fontSize === size}
                onChange={() => update('fontSize', size)}
                className="aw-sr-only"
              />
              <span style={{ fontSize: size === 'sm' ? '12px' : size === 'md' ? '14px' : '16px' }} aria-hidden="true">Aa</span>
              <span className="aw-radio-card__label">
                {size === 'sm' ? 'Small' : size === 'md' ? 'Medium' : 'Large'}
              </span>
            </label>
          ))}
        </div>
      </section>

      {/* Layout Mode */}
      <section className="aw-section aw-glass aw-glass--card" aria-labelledby="layout-heading">
        <h2 id="layout-heading" className="aw-section__title">Display Layout</h2>
        <div className="aw-radio-group" role="radiogroup" aria-labelledby="layout-heading">
          {[
            { id: 'injected-sidebar', icon: '◨', label: 'Floating Sidebar', desc: 'Arc-native edge panel' },
            { id: 'bottom-bar', icon: '▭', label: 'Bottom Bar', desc: 'Floating bottom widget' },
            { id: 'native-sidebar', icon: '☰', label: 'Native Sidebar', desc: 'Chrome default Side Panel' },
          ].map(opt => (
            <label key={opt.id} className={`aw-radio-card${settings.layoutMode === opt.id ? ' aw-radio-card--selected' : ''}`}>
              <input
                type="radio"
                name="layoutMode"
                value={opt.id}
                checked={settings.layoutMode === opt.id}
                onChange={() => update('layoutMode', opt.id as AppearanceSettings['layoutMode'])}
                className="aw-sr-only"
              />
              <span className="aw-radio-card__icon" aria-hidden="true">{opt.icon}</span>
              <span className="aw-radio-card__label">{opt.label}</span>
              <span className="aw-radio-card__hint">{opt.desc}</span>
            </label>
          ))}
        </div>
      </section>

      {/* Toggles */}
      <section className="aw-section aw-glass aw-glass--card" aria-labelledby="toggles-heading">
        <h2 id="toggles-heading" className="aw-section__title">Features</h2>

        <ToggleRow
          id="toggle-animations"
          label="Animations"
          description="Enable micro-animations and transitions"
          checked={settings.animations}
          onChange={v => update('animations', v)}
        />
        <ToggleRow
          id="toggle-floating-bar"
          label="Floating Command Bar"
          description="Show the bottom floating bar on every page"
          checked={settings.showFloatingBar}
          onChange={v => update('showFloatingBar', v)}
        />
        <ToggleRow
          id="toggle-selection-toolbar"
          label="Selection Toolbar"
          description="Show AI toolbar when you select text"
          checked={settings.showSelectionToolbar}
          onChange={v => update('showSelectionToolbar', v)}
        />
      </section>

      {/* Keyboard Shortcuts */}
      <section className="aw-section aw-glass aw-glass--card" aria-labelledby="shortcuts-heading">
        <h2 id="shortcuts-heading" className="aw-section__title">Keyboard Shortcuts</h2>
        <div className="aw-shortcuts-container" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', background: 'var(--aw-layer-1)', borderRadius: '8px', border: '1px solid var(--aw-border-subtle)' }}>
          <div>
            <div style={{ fontWeight: 500, color: 'var(--aw-text-title)', fontSize: '14px', marginBottom: '4px' }}>Toggle Arc-Wise Panel</div>
            <div style={{ color: 'var(--aw-text-secondary)', fontSize: '13px' }}>Default: Cmd/Ctrl + Shift + E</div>
          </div>
          <button 
            onClick={() => chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })}
            style={{ padding: '6px 12px', background: 'var(--aw-layer-2)', border: '1px solid var(--aw-border-subtle)', borderRadius: '6px', color: 'var(--aw-text-primary)', fontSize: '13px', cursor: 'pointer', fontWeight: 500 }}
          >
            Customize
          </button>
        </div>
      </section>

      <div className="aw-page__footer">
        {saved && <span className="aw-save-confirm" aria-live="polite">✓ Saved</span>}
      </div>
    </div>
  );
}

interface ToggleRowProps {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}

function ToggleRow({ id, label, description, checked, onChange }: ToggleRowProps) {
  return (
    <div className="aw-toggle-row">
      <div className="aw-toggle-row__text">
        <label htmlFor={id} className="aw-toggle-row__label">{label}</label>
        <p className="aw-toggle-row__desc">{description}</p>
      </div>
      <button
        id={id}
        role="switch"
        aria-checked={checked}
        className={`aw-toggle${checked ? ' aw-toggle--on' : ''}`}
        onClick={() => onChange(!checked)}
        aria-label={label}
      >
        <span className="aw-toggle__thumb" />
      </button>
    </div>
  );
}
