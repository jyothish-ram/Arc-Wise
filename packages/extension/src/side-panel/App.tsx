import { useState, useEffect, useCallback } from 'react';
import { ChatView } from './components/ChatView.js';
import { CommandPalette } from './components/CommandPalette.js';
import { useArcTheme } from './hooks/useArcTheme.js';

type View = 'chat' | 'settings';

/** Root component for the Arc-Wise side panel. */
export default function App() {
  const [view, setView] = useState<View>('chat');
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const { theme } = useArcTheme();
  
  // Layout mode from query param
  const urlParams = new URLSearchParams(window.location.search);
  const layoutMode = urlParams.get('layout') || 'native-sidebar';
  const [isExpanded, setIsExpanded] = useState(false);

  const handleExpand = useCallback(() => {
    setIsExpanded(true);
    window.parent.postMessage({ type: 'EXPAND_BOTTOM_BAR' }, '*');
  }, []);

  const handleShrink = useCallback(() => {
    setIsExpanded(false);
    window.parent.postMessage({ type: 'SHRINK_BOTTOM_BAR' }, '*');
  }, []);

  // Listen for command palette shortcut from service worker
  useEffect(() => {
    const handler = (msg: { type: string }) => {
      if (msg.type === 'OPEN_COMMAND_PALETTE') {
        handleExpand();
        setCommandPaletteOpen(true);
      }
    };
    chrome.runtime.onMessage.addListener(handler);
    return () => chrome.runtime.onMessage.removeListener(handler);
  }, [handleExpand]);

  // Keyboard shortcut Cmd/Ctrl+K inside the panel
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        handleExpand();
        setCommandPaletteOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleExpand]);

  const openSettings = useCallback(() => {
    handleExpand();
    setView('settings');
  }, [handleExpand]);
  const closeSidebar = useCallback(() => {
    window.parent.postMessage({ type: 'CLOSE_SIDEBAR' }, '*');
  }, []);



  const isCompactBottomBar = layoutMode === 'bottom-bar' && !isExpanded;

  return (
    <div
      className={`aw-panel aw-panel--${layoutMode}`}
      data-theme={theme}
      role="main"
      aria-label="Arc-Wise AI panel"
      style={isCompactBottomBar ? { background: 'transparent', boxShadow: 'none' } : undefined}
    >


      {/* Header (hidden completely in bottom bar layout) */}
      {layoutMode !== 'bottom-bar' && (
        <header className="aw-panel__header">
          <div className="aw-panel__logo">
            <span className="aw-panel__icon" aria-hidden="true" style={{ display: 'flex', alignItems: 'center' }}>
              <svg width="24" height="24" viewBox="0 0 512 512" fill="none" xmlns="http://www.w3.org/2000/svg">
                <g filter="url(#glass-icon-panel)">
                  <path d="M 70 240 C 120 320 120 380 160 380 M 352 380 C 392 380 392 320 442 240" stroke="currentColor" opacity="0.4" strokeWidth="72" strokeLinecap="round"/>
                  <path d="M 160 380 C 200 380 200 100 256 100 C 312 100 312 380 352 380" stroke="currentColor" strokeWidth="72" strokeLinecap="round"/>
                </g>
                <defs>
                  <filter id="glass-icon-panel" x="-20%" y="-20%" width="140%" height="140%">
                    <feDropShadow dx="0" dy="16" stdDeviation="24" floodColor="#000000" floodOpacity="0.25"/>
                  </filter>
                </defs>
              </svg>
            </span>
            <span className="aw-panel__logo-text">Arc-Wise</span>
          </div>
          <nav className="aw-panel__nav" aria-label="Panel navigation" style={{ display: 'flex', gap: '8px' }}>
            <button
              className="aw-panel__icon-btn"
              onClick={openSettings}
              aria-label="Settings"
              title="Settings"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>
            </button>
            <button
              className="aw-panel__close-btn"
              onClick={closeSidebar}
              aria-label="Close panel"
              title="Close panel"
            >
              ✕
            </button>
          </nav>
        </header>
      )}

      {/* Main content */}
      <main className="aw-main" style={{ flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        {view === 'chat' && (
          <ChatView 
            isCompact={isCompactBottomBar} 
            onExpand={handleExpand}
            onShrink={handleShrink}
            layoutMode={layoutMode} 
            onOpenSettings={openSettings}
          />
        )}
        {view === 'settings' && <SettingsRedirect onBack={() => setView('chat')} layoutMode={layoutMode} />}
      </main>

      {/* Command palette overlay */}
      {commandPaletteOpen && (
        <CommandPalette onClose={() => setCommandPaletteOpen(false)} />
      )}
    </div>
  );
}

/** Prompts user to open the full options page. */
function SettingsRedirect({ onBack, layoutMode }: { onBack: () => void, layoutMode?: string }) {
  const openOptions = () => {
    chrome.runtime.openOptionsPage();
  };

  useEffect(() => {
    if (layoutMode === 'bottom-bar') {
      window.parent.postMessage({ type: 'UPDATE_HEIGHT', height: 360 }, '*');
    }
  }, [layoutMode]);

  return (
    <div className="aw-settings-redirect aw-animate-in" style={{ padding: '24px', display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Top Spacer to balance the bottom footer */}
      <div style={{ flex: 1, minHeight: '24px' }}></div>

      {/* Centered Main Content */}
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
        <div style={{ marginBottom: '24px' }}>
          <span aria-hidden="true" style={{ fontSize: '48px', opacity: 0.8 }}>⚙️</span>
        </div>
        <h2 style={{ fontSize: '18px', fontWeight: 600, marginBottom: '8px' }}>Settings</h2>
        <p style={{ fontSize: '14px', color: 'var(--aw-text-secondary)', marginBottom: '24px', lineHeight: 1.5 }}>
          Configure API keys, model routing, appearance, and privacy options in the full dashboard.
        </p>
        <div style={{ display: 'flex', gap: '12px', width: '100%' }}>
          <button 
            onClick={onBack}
            style={{ flex: 1, padding: '10px', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px', color: 'rgba(255,255,255,0.9)', cursor: 'pointer', transition: 'background 0.2s' }}
          >
            Back to Chat
          </button>
          <button 
            onClick={openOptions}
            style={{ flex: 1, padding: '10px', background: 'rgba(255,255,255,0.9)', border: 'none', borderRadius: '8px', color: '#000000', fontWeight: 600, cursor: 'pointer', transition: 'background 0.2s' }}
          >
            Open Dashboard
          </button>
        </div>
      </div>

      {/* Bottom Footer wrapped in flex spacer */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', minHeight: '64px' }}>
        <div style={{ paddingTop: '24px', borderTop: '1px solid rgba(255,255,255,0.1)', width: '100%', display: 'flex', justifyContent: 'center' }}>
          <a 
            href="https://buymeacoffee.com/jyothish.ram" 
            target="_blank" 
            rel="noopener noreferrer"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', color: 'rgba(255,255,255,0.6)', textDecoration: 'none', fontSize: '13px', transition: 'color 0.2s' }}
            onMouseEnter={(e) => e.currentTarget.style.color = '#FCD34D'}
            onMouseLeave={(e) => e.currentTarget.style.color = 'rgba(255,255,255,0.6)'}
          >
            <span>☕</span> Support the Developer
          </a>
        </div>
      </div>
    </div>
  );
}
