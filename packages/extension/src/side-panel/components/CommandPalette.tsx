import { useState, useEffect, useRef, useCallback } from 'react';

interface CommandAction {
  id: string;
  label: string;
  description: string;
  category: 'ai' | 'page' | 'settings';
  icon: string;
  action: () => void;
}

interface CommandPaletteProps {
  onClose: () => void;
}

/** Fuzzy-search command palette triggered by Cmd/Ctrl+K. */
export function CommandPalette({ onClose }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const commands: CommandAction[] = [
    {
      id: 'summarize',
      label: 'Summarize page',
      description: 'Get a concise summary of the current page',
      category: 'ai',
      icon: '📋',
      action: () => {
        chrome.runtime.sendMessage({ type: 'QUICK_ACTION', payload: { action: 'summarize' } });
        onClose();
      },
    },
    {
      id: 'keypoints',
      label: 'Extract key points',
      description: 'List the main takeaways from this page',
      category: 'ai',
      icon: '🎯',
      action: () => {
        chrome.runtime.sendMessage({ type: 'QUICK_ACTION', payload: { action: 'keypoints' } });
        onClose();
      },
    },
    {
      id: 'explain',
      label: 'Explain simply',
      description: 'Explain this page in plain language',
      category: 'ai',
      icon: '💡',
      action: () => {
        chrome.runtime.sendMessage({ type: 'QUICK_ACTION', payload: { action: 'explain' } });
        onClose();
      },
    },
    {
      id: 'translate',
      label: 'Translate page',
      description: 'Translate the page content to English',
      category: 'ai',
      icon: '🌐',
      action: () => {
        chrome.runtime.sendMessage({ type: 'QUICK_ACTION', payload: { action: 'translate' } });
        onClose();
      },
    },
    {
      id: 'extract-data',
      label: 'Extract structured data',
      description: 'Extract tables, prices, contacts as JSON',
      category: 'page',
      icon: '📊',
      action: () => {
        chrome.runtime.sendMessage({ type: 'QUICK_ACTION', payload: { action: 'extract' } });
        onClose();
      },
    },
    {
      id: 'screenshot',
      label: 'Analyze screenshot',
      description: 'Capture and analyze the current view',
      category: 'page',
      icon: '📸',
      action: () => {
        chrome.runtime.sendMessage({ type: 'QUICK_ACTION', payload: { action: 'screenshot' } });
        onClose();
      },
    },
    {
      id: 'settings',
      label: 'Open settings',
      description: 'Configure API keys, models, and appearance',
      category: 'settings',
      icon: '⚙️',
      action: () => {
        chrome.runtime.openOptionsPage();
        onClose();
      },
    },
  ];

  const filtered = query
    ? commands.filter(
        c =>
          c.label.toLowerCase().includes(query.toLowerCase()) ||
          c.description.toLowerCase().includes(query.toLowerCase())
      )
    : commands;

  // Reset selected index when filter changes
  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  // Focus input on mount
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Keyboard navigation
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex(i => Math.min(i + 1, filtered.length - 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex(i => Math.max(i - 1, 0));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        filtered[selectedIndex]?.action();
      }
    },
    [filtered, onClose, selectedIndex]
  );

  // Scroll selected item into view
  useEffect(() => {
    const item = listRef.current?.children[selectedIndex] as HTMLElement | undefined;
    item?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selectedIndex]);

  const categoryLabel = {
    ai: 'AI Actions',
    page: 'Page Tools',
    settings: 'Settings',
  } as const;

  return (
    /* Backdrop */
    <div
      className="aw-palette-backdrop"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="aw-palette aw-glass aw-glass--elevated aw-animate-scale-in"
        onClick={e => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
      >
        {/* Search input */}
        <div className="aw-palette__search">
          <svg className="aw-palette__search-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            ref={inputRef}
            className="aw-palette__input"
            type="search"
            placeholder="Search commands…"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            aria-label="Search commands"
            aria-controls="aw-palette-list"
            aria-activedescendant={filtered[selectedIndex] ? `aw-cmd-${filtered[selectedIndex].id}` : undefined}
          />
          <kbd className="aw-palette__esc-hint">esc</kbd>
        </div>

        {/* Command list */}
        <ul
          id="aw-palette-list"
          ref={listRef}
          className="aw-palette__list"
          role="listbox"
          aria-label="Available commands"
        >
          {filtered.length === 0 && (
            <li className="aw-palette__empty" role="option" aria-selected="false">
              No commands match "{query}"
            </li>
          )}
          {filtered.map((cmd, idx) => (
            <li
              key={cmd.id}
              id={`aw-cmd-${cmd.id}`}
              className={`aw-palette__item${idx === selectedIndex ? ' aw-palette__item--selected' : ''}`}
              role="option"
              aria-selected={idx === selectedIndex}
              onClick={cmd.action}
              onMouseEnter={() => setSelectedIndex(idx)}
            >
              <span className="aw-palette__item-icon" aria-hidden="true">{cmd.icon}</span>
              <span className="aw-palette__item-content">
                <span className="aw-palette__item-label">{cmd.label}</span>
                <span className="aw-palette__item-desc">{cmd.description}</span>
              </span>
              <span className="aw-palette__item-category">
                {categoryLabel[cmd.category]}
              </span>
            </li>
          ))}
        </ul>

        {/* Footer */}
        <div className="aw-palette__footer" aria-hidden="true">
          <span><kbd>↑↓</kbd> navigate</span>
          <span><kbd>↵</kbd> select</span>
          <span><kbd>esc</kbd> close</span>
        </div>
      </div>
    </div>
  );
}
