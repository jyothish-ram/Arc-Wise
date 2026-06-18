import { useRef, useEffect, useState, useCallback, type FormEvent } from 'react';
import { useStreaming, type ConversationMessage } from '../hooks/useStreaming.js';
import { useAI } from '../hooks/useAI.js';
import { useConversationStore } from '../hooks/useConversationStore.js';
import { MessageBubble } from './MessageBubble.js';
import { AgentOverlay } from './AgentOverlay.js';
import { ConversationSwitcher } from './ConversationSwitcher.js';
import { ConversationHistory } from './ConversationHistory.js';

const SUGGESTED_ACTIONS = [
  { label: 'Summarize page',  prompt: 'Summarize the current page for me.' },
  { label: 'Key points',      prompt: 'Extract the key points from this page.' },
  { label: 'Simplify',        prompt: 'Explain this page in simple terms.' },
  { label: 'Q&A',             prompt: 'What questions does this page answer?' },
];

interface ChatViewProps {
  isCompact?: boolean;
  onExpand?:  () => void;
  onShrink?:  () => void;
  layoutMode?: string;
  onOpenSettings?: () => void;
}

export function ChatView({ isCompact, onExpand, onShrink, layoutMode = 'native-sidebar', onOpenSettings }: ChatViewProps) {
  const store = useConversationStore();

  const activeIdRef = useRef(store.activeConversation.id);
  activeIdRef.current = store.activeConversation.id;

  const handleMessagesChange = useCallback((msgs: ConversationMessage[]) => {
    store.updateConversation(activeIdRef.current, msgs);
  }, [store]);

  const {
    messages, isStreaming,
    sendMessage, clearMessages, loadMessages: rawLoadMessages,
    interruptAgent, sendGuidance,
  } = useStreaming(handleMessagesChange);

  const loadMessages = useCallback((saved: ConversationMessage[]) => {
    // If the page reloads, any previously streaming message is disconnected.
    // Clean it up so it doesn't get stuck spinning forever.
    const clean = saved.map(m => m.isStreaming ? { ...m, isStreaming: false } : m);
    rawLoadMessages(clean);
  }, [rawLoadMessages]);

  const [input,     setInput]     = useState('');
  const [agentMode, setAgentMode] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const listRef  = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // ── Sync streaming state with active conversation ─────────────────────────
  const lastSyncId = useRef<string | null>(null);
  useEffect(() => {
    if (!store.hydrated) return;
    if (store.activeConversation.id !== lastSyncId.current) {
      lastSyncId.current = store.activeConversation.id;
      const saved = store.activeConversation.messages;
      loadMessages(saved);

      // In bottom-bar mode, expand immediately so messages are visible.
      if (layoutMode === 'bottom-bar' && isCompact && saved.length > 0) {
        onExpand?.();
      }
    }
  }, [store.hydrated, store.activeConversation.id, store.activeConversation.messages, layoutMode, isCompact, onExpand, loadMessages]);

  // ── Handle history item click: load a past conversation ─────────────────
  useEffect(() => {
    const handler = (e: MessageEvent) => {
      // Only accept messages from same extension or empty origin (injector iframe messages)
      const origin = e.origin || '';
      if (origin && !origin.startsWith('chrome-extension://')) return;

      if (e.data?.type !== 'HISTORY_ITEM_LOAD') return;
      const conv = store.allConversations.find(c => c.id === e.data.id);
      if (!conv) return;

      if (conv.id === 'global') {
        store.setActiveMode('global');
      } else {
        store.setActiveMode('tab');
      }
      loadMessages(conv.messages);
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.allConversations, store.setActiveMode, loadMessages]);

  useAI({ onAutoSend: sendMessage });

  // Keep messages scrolled to bottom while streaming
  useEffect(() => {
    if (autoScroll && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, autoScroll]);

  // Re-focus input after AI finishes
  useEffect(() => {
    if (!isStreaming && messages.length > 0) {
      setTimeout(() => inputRef.current?.focus(), 150);
    }
  }, [isStreaming, messages.length]);

  const onScroll = () => {
    if (!listRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = listRef.current;
    setAutoScroll(scrollHeight - scrollTop - clientHeight < 60);
  };

  // Expand/shrink bottom-bar via onExpand/onShrink callbacks.
  // App.handleExpand/handleShrink is the SOLE place that posts EXPAND/SHRINK_BOTTOM_BAR
  // to the injector — ChatView only signals intent, App posts the message.
  useEffect(() => {
    if (layoutMode !== 'bottom-bar') return;
    if (messages.length > 0) {
      if (isCompact) onExpand?.();   // App will post EXPAND_BOTTOM_BAR
    } else {
      if (!isCompact) onShrink?.();  // App will post SHRINK_BOTTOM_BAR
    }
  }, [layoutMode, messages.length, isCompact, onExpand, onShrink]);

  // Dynamic height reporting for the bottom-bar injected layout
  useEffect(() => {
    if (layoutMode !== 'bottom-bar') return;
    const updateHeight = () => {
      if (!listRef.current) return;
      const controlsEl = document.querySelector('.aw-chat__controls') as HTMLElement;
      if (!controlsEl) return;
      let msgHeight = 0;
      for (const child of Array.from(listRef.current.children)) {
        msgHeight += (child as HTMLElement).offsetHeight;
      }
      window.parent.postMessage(
        { type: 'UPDATE_HEIGHT', height: msgHeight + 32 + controlsEl.offsetHeight + 8 },
        '*'
      );
    };
    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    if (listRef.current) {
      observer.observe(listRef.current);
      Array.from(listRef.current.children).forEach(c => observer.observe(c));
    }
    const ctrl = document.querySelector('.aw-chat__controls');
    if (ctrl) observer.observe(ctrl);
    const t = setTimeout(updateHeight, 50);
    return () => { observer.disconnect(); clearTimeout(t); };
  }, [messages.length, layoutMode, isStreaming]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed) return;
    if (isStreaming) {
      if (agentMode) { sendGuidance(trimmed); setInput(''); inputRef.current?.focus(); }
      return;
    }
    if (isCompact) onExpand?.();
    sendMessage(trimmed, agentMode, false);
    setInput('');
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSubmit(e as unknown as FormEvent); }
  };

  const handleSuggestion = (prompt: string) => {
    if (isCompact) onExpand?.();
    sendMessage(prompt);
  };

  // Clear both streaming state and persisted store state
  const handleClear = useCallback(() => {
    clearMessages();     // clears useStreaming state + notifies store via onMessagesChange([])
    store.clearMessages(); // clears the store's persisted entry
  }, [clearMessages, store]);

  const isEmpty           = messages.length === 0;
  const hasPendingQuestion = messages.some(m => m.agentQuestion);

  // Auto-expand when a stream starts from outside (context menu, floating bar)
  useEffect(() => {
    if (isCompact && !isEmpty) onExpand?.();
  }, [isCompact, isEmpty, onExpand]);

  const placeholder = hasPendingQuestion
    ? "Answer the agent's question above…"
    : isStreaming && agentMode
      ? 'Add guidance while running…'
      : store.activeMode === 'global'
        ? 'Ask anything — I remember across tabs…'
        : agentMode
          ? 'Tell me what to do on this page…'
          : 'Ask anything about this page…';

  /* ── Bottom-bar layout (injected floating bar) ─────────────────────────── */
  if (layoutMode === 'bottom-bar') {
    return (
      <div className="aw-chat aw-chat--bottom-bar">
        {/* Messages (shown when expanded) */}
        {!isCompact && (
          <div className="aw-chat__messages aw-animate-in" ref={listRef} onScroll={onScroll}
            role="log" aria-live="polite" aria-label="Conversation">
            {isEmpty ? (
              <EmptyState onSuggestion={handleSuggestion} isGlobal={store.activeMode === 'global'} compact />
            ) : (
              messages.map(msg => (
                <MessageBubble key={msg.id} message={msg}
                  onAnswer={msg.agentQuestion ? sendGuidance : undefined} />
              ))
            )}
          </div>
        )}

        {/* Inline pill controls */}
        <form className="aw-chat__controls" onSubmit={handleSubmit}>
          <button type="button" className={`aw-chip${agentMode ? ' aw-chip--on' : ''}`}
            onClick={() => setAgentMode(v => !v)} aria-pressed={agentMode} title="Toggle Agent mode">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="11" width="18" height="11" rx="2"/><path d="M12 2v4"/><circle cx="12" cy="6" r="2"/>
            </svg>
            {agentMode ? 'Agent' : 'Chat'}
          </button>

          <ConversationHistory conversations={store.allConversations} onDelete={store.deleteConversation} />

          <div className="aw-input-pill">
            <textarea ref={inputRef} className="aw-input-pill__textarea"
              placeholder={placeholder} value={input}
              onChange={e => setInput(e.target.value)} onKeyDown={handleKeyDown}
              rows={1} disabled={isStreaming && !agentMode} aria-label="Message input" />
            {isStreaming && agentMode ? (
              <button type="button" className="aw-input-pill__stop" onClick={interruptAgent} aria-label="Stop agent">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>
              </button>
            ) : (
              <button type="submit" className="aw-input-pill__send" disabled={!input.trim() || isStreaming} aria-label="Send">
                {isStreaming ? <span className="aw-spinner" aria-hidden="true"/> : (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
                )}
              </button>
            )}
          </div>

          <ConversationSwitcher activeMode={store.activeMode} onModeChange={store.setActiveMode} pageTitle={store.activePageTitle} />

          <button type="button" className="aw-chip" style={{ padding: '0 8px' }} onClick={onOpenSettings} aria-label="Settings" title="Settings">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg>
          </button>

          <button type="button" className="aw-chip" onClick={() => { if (isStreaming) interruptAgent(); window.parent.postMessage({ type: 'CLOSE_SIDEBAR' }, '*'); }} aria-label="Close">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </form>
      </div>
    );
  }

  /* ── Sidebar layout (injected sidebar + native side panel) ─────────────── */
  return (
    <div className={`aw-chat${isCompact ? ' aw-chat--compact' : ''}`}>

      {!isCompact && (
        <>
          {/* ── Toolbar (restored) ─────────────────────────────────────────── */}
          <div className="aw-toolbar" role="toolbar" aria-label="Chat controls">
            <div className="aw-toolbar__left">
              <ConversationSwitcher activeMode={store.activeMode} onModeChange={store.setActiveMode} pageTitle={store.activePageTitle} />
            </div>
            <div className="aw-toolbar__right">
              {messages.length > 0 && (
                <button type="button" className="aw-chip aw-chip--icon" onClick={handleClear} title="Clear conversation" aria-label="Clear conversation">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2m2 0v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/></svg>
                </button>
              )}
              <ConversationHistory conversations={store.allConversations} onDelete={store.deleteConversation} />
            </div>
          </div>

          {/* ── Messages ───────────────────────────────────────────────────── */}
          <div className="aw-chat__messages aw-animate-in"
            ref={listRef} onScroll={onScroll}
            role="log" aria-live="polite" aria-label="Conversation">
            {isEmpty ? (
              <EmptyState
                onSuggestion={handleSuggestion}
                isGlobal={store.activeMode === 'global'}
              />
            ) : (
              messages.map(msg => (
                <MessageBubble key={msg.id} message={msg}
                  onAnswer={msg.agentQuestion ? sendGuidance : undefined} />
              ))
            )}
          </div>

          <AgentOverlay />

          {!autoScroll && (
            <button className="aw-chat__scroll-btn"
              onClick={() => { setAutoScroll(true); listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' }); }}
              aria-label="Scroll to latest">↓</button>
          )}
        </>
      )}

      {/* ── Bottom-bar style unified controls ──────────────────────────────── */}
      <form className="aw-chat__controls" onSubmit={handleSubmit}>
        <button type="button" className={`aw-chip${agentMode ? ' aw-chip--on' : ''}`} onClick={() => setAgentMode(v => !v)} aria-pressed={agentMode} title="Agent mode">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M12 2v4"/><circle cx="12" cy="6" r="2"/></svg>
          {agentMode ? 'Agent' : 'Chat'}
        </button>
        
        <div className="aw-input-pill">
          <textarea ref={inputRef} className="aw-input-pill__textarea"
            placeholder={placeholder} value={input}
            onChange={e => setInput(e.target.value)} onKeyDown={handleKeyDown}
            rows={1} disabled={isStreaming && !agentMode} aria-label="Message input" />
          {isStreaming && agentMode ? (
            <button type="button" className="aw-input-pill__stop" onClick={interruptAgent} aria-label="Stop agent">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>
            </button>
          ) : (
            <button type="submit" className="aw-input-pill__send" disabled={!input.trim() || isStreaming} aria-label="Send">
              {isStreaming ? <span className="aw-spinner" aria-hidden="true"/> : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>}
            </button>
          )}
        </div>
      </form>
    </div>
  );
}

/* ── Empty state ─────────────────────────────────────────────────────────── */

interface EmptyStateProps {
  onSuggestion: (prompt: string) => void;
  isGlobal:     boolean;
  compact?:     boolean;
}

function EmptyState({ onSuggestion, isGlobal, compact }: EmptyStateProps) {
  const actions = isGlobal
    ? [{ label: 'Recall past context', prompt: 'What have we discussed before?' },
       { label: 'Track research',     prompt: 'Help me keep track of my research across tabs.' }]
    : SUGGESTED_ACTIONS;

  if (compact) {
    return (
      <div className="aw-empty-state aw-empty-state--row aw-animate-in">
        <span className="aw-empty-state__icon" aria-hidden="true">
          <svg width="24" height="24" viewBox="0 0 512 512" fill="none" xmlns="http://www.w3.org/2000/svg">
            <g filter="url(#glass-icon-chat-empty-row)">
              <path d="M 70 240 C 120 320 120 380 160 380 M 352 380 C 392 380 392 320 442 240" stroke="currentColor" opacity="0.4" strokeWidth="72" strokeLinecap="round"/>
              <path d="M 160 380 C 200 380 200 100 256 100 C 312 100 312 380 352 380" stroke="currentColor" strokeWidth="72" strokeLinecap="round"/>
            </g>
            <defs>
              <filter id="glass-icon-chat-empty-row" x="-20%" y="-20%" width="140%" height="140%">
                <feDropShadow dx="0" dy="16" stdDeviation="24" floodColor="#000000" floodOpacity="0.25"/>
              </filter>
            </defs>
          </svg>
        </span>
        <ul className="aw-empty-state__chips" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {actions.map(a => (
            <li key={a.label} style={{ display: 'inline' }}>
              <button className="aw-suggestion-chip" onClick={() => onSuggestion(a.prompt)}>
                {a.label}
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div className="aw-empty-state aw-animate-in">
      <div className="aw-empty-state__icon" aria-hidden="true">
        {isGlobal ? (
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10"/>
            <line x1="2" y1="12" x2="22" y2="12"/>
            <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>
          </svg>
        ) : (
          <svg width="24" height="24" viewBox="0 0 512 512" fill="none" xmlns="http://www.w3.org/2000/svg">
            <g filter="url(#glass-icon-chat-empty)">
              <path d="M 70 240 C 120 320 120 380 160 380 M 352 380 C 392 380 392 320 442 240" stroke="currentColor" opacity="0.4" strokeWidth="72" strokeLinecap="round"/>
              <path d="M 160 380 C 200 380 200 100 256 100 C 312 100 312 380 352 380" stroke="currentColor" strokeWidth="72" strokeLinecap="round"/>
            </g>
            <defs>
              <filter id="glass-icon-chat-empty" x="-20%" y="-20%" width="140%" height="140%">
                <feDropShadow dx="0" dy="16" stdDeviation="24" floodColor="#000000" floodOpacity="0.25"/>
              </filter>
            </defs>
          </svg>
        )}
      </div>
      <h2 className="aw-empty-state__title">{isGlobal ? 'Global Memory' : 'Arc-Wise'}</h2>
      <p className="aw-empty-state__subtitle">
        {isGlobal ? 'Persistent conversation across all tabs' : 'Your AI companion for this page'}
      </p>
      <ul className="aw-empty-state__chips" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {actions.map(a => (
          <li key={a.label} style={{ display: 'inline' }}>
            <button className="aw-suggestion-chip" onClick={() => onSuggestion(a.prompt)}>
              {a.label}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
