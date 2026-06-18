/* ──────────────────────────────────────────────────────────────────────────────
 * Selection Toolbar — Floating AI action bar on text selection
 *
 * Detects text selection, shows a glassmorphic toolbar near the selection
 * with quick AI actions (Explain, Summarize, Translate, Expand, Simplify).
 * Uses Shadow DOM for complete style isolation from the host page.
 * ────────────────────────────────────────────────────────────────────────── */

import type { SelectionActionMessage } from '../types';

// Inline the toolbar CSS (bundled by Vite)
const TOOLBAR_CSS = `
.aw-selection-toolbar {
  position: fixed;
  z-index: 2147483645;
  font-family: 'Inter', -apple-system, BlinkMacSystemFont, system-ui, sans-serif;
  font-size: 13px;
  line-height: 1.4;
  color: #e8e8ed;
  -webkit-font-smoothing: antialiased;
  animation: aw-st-popIn 250ms cubic-bezier(0.34, 1.56, 0.64, 1) both;
}
.aw-selection-toolbar__panel {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 4px;
  background: rgba(18, 18, 26, 0.94);
  backdrop-filter: blur(24px);
  -webkit-backdrop-filter: blur(24px);
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 12px;
  box-shadow: 0 8px 32px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.06);
}
.aw-selection-toolbar__btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 10px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: rgba(255, 255, 255, 0.7);
  cursor: pointer;
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  transition: color 150ms, background 150ms;
}
.aw-selection-toolbar__btn:hover {
  color: #ffffff;
  background: rgba(255, 255, 255, 0.1);
}
.aw-selection-toolbar__btn:active {
  background: rgba(255, 255, 255, 0.15);
  transform: scale(0.96);
}
.aw-selection-toolbar__sep {
  width: 1px;
  height: 18px;
  background: rgba(255, 255, 255, 0.1);
  margin: 0 2px;
  flex-shrink: 0;
}
.aw-selection-toolbar--closing {
  animation: aw-st-popOut 150ms ease-in both;
  pointer-events: none;
}
@keyframes aw-st-popIn {
  0% { opacity: 0; transform: scale(0.85) translateY(4px); }
  70% { transform: scale(1.02) translateY(0); }
  100% { opacity: 1; transform: scale(1) translateY(0); }
}
@keyframes aw-st-popOut {
  from { opacity: 1; transform: scale(1); }
  to { opacity: 0; transform: scale(0.9); }
}
@media (prefers-reduced-motion: reduce) {
  .aw-selection-toolbar { animation: none !important; }
  .aw-selection-toolbar--closing { animation: none !important; }
}
`;

interface ToolbarAction {
  id: SelectionActionMessage['action'];
  label: string;
  icon: string;
}

const ACTIONS: ToolbarAction[] = [
  { id: 'explain', label: 'Explain', icon: '💡' },
  { id: 'summarize', label: 'Summarize', icon: '📝' },
  { id: 'translate', label: 'Translate', icon: '🌐' },
  { id: 'expand', label: 'Expand', icon: '📖' },
  { id: 'simplify', label: 'Simplify', icon: '✨' },
];

class SelectionToolbar {
  private host: HTMLElement | null = null;
  private shadow: ShadowRoot | null = null;
  private toolbar: HTMLElement | null = null;
  private selectedText = '';
  private hideTimeout: ReturnType<typeof setTimeout> | null = null;
  private isVisible = false;

  constructor() {
    this.init();
  }

  private init(): void {
    // Check if toolbar is enabled
    chrome.storage.local.get('settings', (result) => {
      const settings = result.settings;
      if (settings && settings.selectionToolbarVisible === false) return;

      document.addEventListener('mouseup', this.handleMouseUp);
      document.addEventListener('mousedown', this.handleMouseDown);
    });
  }

  private handleMouseDown = (e: MouseEvent): void => {
    // If clicking outside toolbar, hide it
    if (this.isVisible && this.host && !this.host.contains(e.target as Node)) {
      this.hide();
    }
  };

  private handleMouseUp = (): void => {
    // Clear any pending hide
    if (this.hideTimeout) {
      clearTimeout(this.hideTimeout);
    }

    // Small delay to let selection stabilize
    this.hideTimeout = setTimeout(() => {
      const selection = window.getSelection();
      const text = selection?.toString().trim() ?? '';

      if (text.length > 3 && text.length < 10000) {
        this.selectedText = text;
        this.show(selection!);
      } else {
        this.hide();
      }
    }, 200);
  };

  private show(selection: Selection): void {
    const range = selection.getRangeAt(0);
    const rect = range.getBoundingClientRect();

    if (!rect.width && !rect.height) return;

    this.createToolbar();
    this.position(rect);
    this.isVisible = true;
  }

  private hide(): void {
    if (!this.toolbar || !this.isVisible) return;

    this.toolbar.classList.add('aw-selection-toolbar--closing');
    setTimeout(() => {
      this.host?.remove();
      this.host = null;
      this.shadow = null;
      this.toolbar = null;
      this.isVisible = false;
    }, 150);
  }

  private createToolbar(): void {
    // Remove existing
    this.host?.remove();

    // Create shadow host
    this.host = document.createElement('arc-wise-selection-toolbar');
    this.host.style.cssText = 'all: initial; position: fixed; z-index: 2147483645;';

    this.shadow = this.host.attachShadow({ mode: 'closed' });

    // Add styles
    const style = document.createElement('style');
    style.textContent = TOOLBAR_CSS;
    this.shadow.appendChild(style);

    // Create toolbar element
    this.toolbar = document.createElement('div');
    this.toolbar.className = 'aw-selection-toolbar';

    const panel = document.createElement('div');
    panel.className = 'aw-selection-toolbar__panel';

    ACTIONS.forEach((action, index) => {
      if (index > 0) {
        const sep = document.createElement('div');
        sep.className = 'aw-selection-toolbar__sep';
        panel.appendChild(sep);
      }

      const btn = document.createElement('button');
      btn.className = 'aw-selection-toolbar__btn';
      btn.innerHTML = `<span class="aw-selection-toolbar__icon">${action.icon}</span> ${action.label}`;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.handleAction(action.id);
      });
      panel.appendChild(btn);
    });

    this.toolbar.appendChild(panel);
    this.shadow.appendChild(this.toolbar);
    document.body.appendChild(this.host);
  }

  private position(rect: DOMRect): void {
    if (!this.host) return;

    const toolbarHeight = 40;
    const gap = 8;
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    // Estimate toolbar width (roughly)
    const toolbarWidth = 380;

    // Position above selection by default
    let top = rect.top - toolbarHeight - gap;
    let left = rect.left + rect.width / 2 - toolbarWidth / 2;

    // If no room above, position below
    if (top < gap) {
      top = rect.bottom + gap;
    }

    // Keep within viewport horizontally
    left = Math.max(gap, Math.min(left, viewportWidth - toolbarWidth - gap));

    // Keep within viewport vertically
    top = Math.max(gap, Math.min(top, viewportHeight - toolbarHeight - gap));

    this.host.style.left = `${left}px`;
    this.host.style.top = `${top}px`;
  }

  private handleAction(action: SelectionActionMessage['action']): void {
    chrome.runtime.sendMessage({
      type: 'SELECTION_ACTION',
      action,
      selectedText: this.selectedText,
      pageUrl: window.location.href,
    });
    this.hide();
  }
}

// Initialize
new SelectionToolbar();
