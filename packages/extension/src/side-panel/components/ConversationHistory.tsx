import { useState, useRef, useEffect, useCallback } from 'react';
import type { Conversation } from '../hooks/useConversationStore.js';

interface ConversationHistoryProps {
  conversations: Conversation[];
  onDelete:      (id: string) => void;
  onToggle?:     (isOpen: boolean) => void;
}

// Message to injector to show/hide the history panel
// The injector renders it as a real Shadow DOM element above the iframe
function postPanelMsg(type: string, payload?: Record<string, unknown>) {
  window.parent.postMessage({ type, ...payload }, '*');
}

export function ConversationHistory({ conversations, onDelete, onToggle }: ConversationHistoryProps) {
  const [isOpen, setIsOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);

  const getPos = useCallback(() => {
    if (!btnRef.current) return null;
    const r = btnRef.current.getBoundingClientRect();
    // These are iframe-relative. The injector adds iframe's page offset.
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width };
  }, []);

  const openPanel = useCallback(() => {
    const pos = getPos();
    if (!pos) return;
    const items = conversations.map(c => ({
      id: c.id, title: c.title,
      meta: `${formatRelDate(c.updatedAt)} · ${c.messageCount} msg${c.messageCount !== 1 ? 's' : ''}`,
    }));
    postPanelMsg('HISTORY_PANEL_OPEN', { pos, items });
    setIsOpen(true);
    onToggle?.(true);
  }, [conversations, getPos, onToggle]);

  const closePanel = useCallback(() => {
    postPanelMsg('HISTORY_PANEL_CLOSE');
    setIsOpen(false);
    onToggle?.(false);
  }, [onToggle]);

  const toggle = () => { isOpen ? closePanel() : openPanel(); };

  // Listen for delete/close messages from the injector panel
  useEffect(() => {
    const handler = (e: MessageEvent) => {
      if (e.data?.type === 'HISTORY_ITEM_DELETE') {
        onDelete(e.data.id);
        // Reopen with updated list
        setTimeout(() => {
          const pos = getPos();
          if (!pos) return;
          const items = conversations
            .filter(c => c.id !== e.data.id)
            .map(c => ({
              id: c.id, title: c.title,
              meta: `${formatRelDate(c.updatedAt)} · ${c.messageCount} msg${c.messageCount !== 1 ? 's' : ''}`,
            }));
          postPanelMsg('HISTORY_PANEL_OPEN', { pos, items });
        }, 0);
      }
      if (e.data?.type === 'HISTORY_PANEL_CLOSED') {
        setIsOpen(false);
        onToggle?.(false);
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [conversations, onDelete, onToggle, getPos]);

  // Close on outside click within iframe
  useEffect(() => {
    if (!isOpen) return;
    const handler = () => closePanel();
    // Small delay so the open click doesn't immediately close
    const t = setTimeout(() => document.addEventListener('click', handler), 100);
    return () => { clearTimeout(t); document.removeEventListener('click', handler); };
  }, [isOpen, closePanel]);

  return (
    <button
      type="button"
      ref={btnRef}
      className={`aw-chip aw-chip--icon${isOpen ? ' aw-chip--on' : ''}`}
      onClick={toggle}
      aria-expanded={isOpen}
      aria-label="Conversation history"
      title="History"
      disabled={conversations.length === 0}
      style={conversations.length === 0 ? { opacity: 0.35, cursor: 'not-allowed' } : undefined}
    >
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="10"/>
        <polyline points="12 6 12 12 16 14"/>
      </svg>
    </button>
  );
}

function formatRelDate(ts: number): string {
  const diff = Date.now() - ts;
  const m = Math.floor(diff / 60000);
  const h = Math.floor(diff / 3600000);
  const d = Math.floor(diff / 86400000);
  if (m < 1) return 'Just now';
  if (m < 60) return `${m}m ago`;
  if (h < 24) return `${h}h ago`;
  if (d < 7)  return `${d}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
