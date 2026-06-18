import { useState, useEffect } from 'react';

interface ContextChip {
  id: string;
  label: string;
  type: 'page' | 'selection' | 'screenshot';
  icon: string;
  preview?: string;
}

/**
 * Displays active context chips (current page, text selection, screenshot)
 * that represent what information is available to the AI.
 */
export function ContextChips() {
  const [chips, setChips] = useState<ContextChip[]>([]);

  // Auto-add current page chip
  useEffect(() => {
    const addPageChip = async () => {
      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab?.url && !tab.url.startsWith('chrome://')) {
          setChips([
            {
              id: 'page',
              label: tab.title ?? 'Current page',
              type: 'page',
              icon: '🌐',
              preview: tab.url,
            },
          ]);
        }
      } catch {
        // Tab access not available
      }
    };

    addPageChip();

    const onTabUpdated = (_id: number, info: chrome.tabs.TabChangeInfo) => {
      if (info.status === 'complete') addPageChip();
    };
    chrome.tabs.onUpdated.addListener(onTabUpdated);
    return () => chrome.tabs.onUpdated.removeListener(onTabUpdated);
  }, []);

  // Listen for selection context from content script
  useEffect(() => {
    const handler = (msg: { type: string; payload?: { text?: string } }) => {
      if (msg.type === 'SELECTION_CONTEXT' && msg.payload?.text) {
        const text = msg.payload.text;
        setChips(prev => {
          const without = prev.filter(c => c.id !== 'selection');
          return [
            ...without,
            {
              id: 'selection',
              label: 'Selection',
              type: 'selection',
              icon: '✏️',
              preview: text.length > 80 ? text.slice(0, 80) + '…' : text,
            },
          ];
        });
      }
    };
    chrome.runtime.onMessage.addListener(handler);
    return () => chrome.runtime.onMessage.removeListener(handler);
  }, []);

  const removeChip = (id: string) => {
    setChips(prev => prev.filter(c => c.id !== id));
  };

  if (chips.length === 0) return null;

  return (
    <div className="aw-context-bar" role="region" aria-label="Active context">
      {chips.map(chip => (
        <div
          key={chip.id}
          className={`aw-context-chip aw-context-chip--${chip.type}`}
          title={chip.preview}
          role="status"
        >
          <span aria-hidden="true">{chip.icon}</span>
          <span className="aw-context-chip__label">{chip.label}</span>
          <button
            className="aw-context-chip__remove"
            onClick={() => removeChip(chip.id)}
            aria-label={`Remove ${chip.label} context`}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
