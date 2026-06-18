import type { ConversationMode } from '../hooks/useConversationStore.js';

interface ConversationSwitcherProps {
  activeMode:   ConversationMode;
  onModeChange: (mode: ConversationMode) => void;
  pageTitle?:   string;
}

/** Single toggle button showing current scope (Current Tab ↔ All Tabs). */
export function ConversationSwitcher({ activeMode, onModeChange, pageTitle }: ConversationSwitcherProps) {
  const isGlobal = activeMode === 'global';
  const label    = isGlobal
    ? 'All Tabs'
    : (pageTitle ? (pageTitle.length > 16 ? pageTitle.slice(0, 14) + '…' : pageTitle) : 'Current Tab');

  return (
    <button
      type="button"
      className="aw-chip"
      onClick={() => onModeChange(isGlobal ? 'tab' : 'global')}
      title={isGlobal ? 'Switch to Current Tab' : 'Switch to All Tabs'}
      aria-label={`Scope: ${label}. Click to toggle.`}
    >
      {isGlobal ? (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 7l10-5 10 5-10 5z"/>
          <path d="M2 12l10 5 10-5"/>
          <path d="M2 17l10 5 10-5"/>
        </svg>
      ) : (
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="2" y="4" width="20" height="16" rx="2"/>
          <line x1="2" y1="10" x2="22" y2="10"/>
          <path d="M8 4v6"/>
        </svg>
      )}
      <span className="aw-chip__label">{label}</span>
    </button>
  );
}
