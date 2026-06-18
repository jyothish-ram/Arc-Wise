import { useState, useEffect } from 'react';
import { APIKeys } from './pages/APIKeys.js';
import { ModelRouting } from './pages/ModelRouting.js';
import { Appearance } from './pages/Appearance.js';
import { Privacy } from './pages/Privacy.js';

type Tab = 'api-keys' | 'model-routing' | 'appearance' | 'privacy';

const TABS: { id: Tab; label: string; icon: React.ReactNode }[] = [
  { id: 'api-keys', label: 'API Keys', icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/></svg> },
  { id: 'model-routing', label: 'Model Routing', icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg> },
  { id: 'appearance', label: 'Appearance', icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.124-.224-.251-.394-.576-.394-.925 0-.748.604-1.353 1.353-1.353h2.155c3.314 0 6-2.686 6-6 0-4.97-4.478-9-10-9z"/></svg> },
  { id: 'privacy', label: 'Privacy', icon: <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg> },
];

/** Root options page with segmented navigation. */
export default function App() {
  const [activeTab, setActiveTab] = useState<Tab>('api-keys');

  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    let currentTheme = 'auto';

    const applyTheme = (t: string) => {
      if (t === 'auto') {
        const isDark = mediaQuery.matches;
        document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
      } else {
        document.documentElement.setAttribute('data-theme', t);
      }
    };

    const listener = () => {
      if (currentTheme === 'auto') applyTheme('auto');
    };

    chrome.storage.local.get('settings', (result) => {
      currentTheme = result.settings?.theme || 'auto';
      applyTheme(currentTheme);
    });

    mediaQuery.addEventListener('change', listener);
    return () => mediaQuery.removeEventListener('change', listener);
  }, []);

  return (
    <div className="aw-options">
      {/* Top Header Navigation */}
      <header className="aw-options__header">
        <div className="aw-options__logo-minimal">
          <span className="aw-options__logo-icon" aria-hidden="true" style={{ display: 'flex', alignItems: 'center' }}>
            <svg width="24" height="24" viewBox="0 0 512 512" fill="none" xmlns="http://www.w3.org/2000/svg">
              <g filter="url(#glass-icon-options)">
                <path d="M 70 240 C 120 320 120 380 160 380 M 352 380 C 392 380 392 320 442 240" stroke="currentColor" opacity="0.4" strokeWidth="72" strokeLinecap="round"/>
                <path d="M 160 380 C 200 380 200 100 256 100 C 312 100 312 380 352 380" stroke="currentColor" strokeWidth="72" strokeLinecap="round"/>
              </g>
              <defs>
                <filter id="glass-icon-options" x="-20%" y="-20%" width="140%" height="140%">
                  <feDropShadow dx="0" dy="16" stdDeviation="24" floodColor="#000000" floodOpacity="0.25"/>
                </filter>
              </defs>
            </svg>
          </span>
          <span className="aw-options__logo-text">Arc-Wise</span>
        </div>
        
        <nav className="aw-options__nav" aria-label="Settings navigation">
          {TABS.map(tab => (
            <button
              key={tab.id}
              className={`aw-options__nav-item${activeTab === tab.id ? ' aw-options__nav-item--active' : ''}`}
              onClick={() => setActiveTab(tab.id)}
              aria-current={activeTab === tab.id ? 'page' : undefined}
            >
              <span className="aw-options__nav-icon" aria-hidden="true">{tab.icon}</span>
              <span className="aw-options__nav-label">{tab.label}</span>
            </button>
          ))}
        </nav>

        <div className="aw-options__header-actions">
          <a
            href="https://github.com/jyothish-ram/Arc-Wise"
            target="_blank"
            rel="noopener noreferrer"
            className="aw-options__github-link"
            aria-label="View Arc-Wise on GitHub (opens in new tab)"
            title="GitHub Repository"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 0C5.374 0 0 5.373 0 12c0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23A11.509 11.509 0 0112 5.803c1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576C20.566 21.797 24 17.3 24 12c0-6.627-5.373-12-12-12z" />
            </svg>
          </a>
        </div>
      </header>

      {/* Content area */}
      <main className="aw-options__main" id="options-main">
        <div key={activeTab} className="aw-options__content-wrapper aw-animate-in">
          {activeTab === 'api-keys' && <APIKeys />}
          {activeTab === 'model-routing' && <ModelRouting />}
          {activeTab === 'appearance' && <Appearance />}
          {activeTab === 'privacy' && <Privacy />}
        </div>
      </main>
    </div>
  );
}
