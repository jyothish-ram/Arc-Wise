/* ──────────────────────────────────────────────────────────────────────────────
 * UI Injector (Sidebar & Bottom Bar)
 *
 * Injects the Arc-Wise UI as an iframe inside a Shadow DOM overlay on the page.
 * Supports multiple layout modes based on user settings.
 * ────────────────────────────────────────────────────────────────────────── */

const INJECTOR_CSS = `
:host {
  all: initial;
}

/* Injected Sidebar Trigger (<) */
.aw-trigger--sidebar {
  position: fixed;
  right: 0;
  top: 50%;
  transform: translateY(-50%);
  width: 24px;
  height: 64px;
  background: rgba(128, 128, 128, 0.2);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  border: 1px solid rgba(255,255,255,0.1);
  border-right: none;
  border-radius: 12px 0 0 12px;
  cursor: pointer;
  z-index: 2147483646;
  display: flex;
  align-items: center;
  justify-content: center;
  color: white;
  transition: width 0.2s, background 0.2s;
}
.aw-trigger--sidebar:hover { 
  width: 32px; 
  background: rgba(128, 128, 128, 0.3); 
}

/* Bottom Bar Trigger (✦) */
.aw-trigger--bottom {
  position: fixed;
  left: 50%;
  bottom: 24px;
  width: 56px;
  height: 32px;
  border-radius: 16px;
  background: rgba(128, 128, 128, 0.15);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  border: 1px solid rgba(255,255,255,0.1);
  box-shadow: 0 4px 24px rgba(0,0,0,0.2), inset 0 1px 0 rgba(255,255,255,0.1);
  cursor: pointer;
  z-index: 2147483646;
  display: flex;
  align-items: center;
  justify-content: center;
  color: white;
  font-size: 20px;
  transform: translateX(-50%);
  transform-origin: center center;
  transition: transform 0.4s cubic-bezier(0.34, 1.56, 0.64, 1), opacity 0.3s, background 0.2s;
}
.aw-trigger--bottom:hover { 
  transform: translateX(-50%) scale(1.08); 
  background: rgba(128, 128, 128, 0.25);
}
.aw-trigger--sidebar.aw-hidden {
  opacity: 0;
  pointer-events: none;
  transform: translateY(-50%) translateX(32px);
}
.aw-trigger--bottom.aw-hidden {
  opacity: 0;
  pointer-events: none;
  transform: translateX(-50%) scale(0.5);
}

/* Shared Container Base */
.aw-container {
  position: fixed;
  z-index: 2147483647;
  overflow: hidden;
  display: flex;
  transition: all 0.45s cubic-bezier(0.2, 0.8, 0.2, 1);
  pointer-events: none;
  opacity: 0;
  border-radius: 16px;
}

/* Sidebar mode: transparent container itself so content stays crisp */
.aw-container--sidebar {
  background: transparent;
  box-shadow: none;
  border: none;
}

/* Bottom bar container — transparent, no box */
.aw-container--bottom {
  background: transparent;
}
.aw-container--bottom.aw-open     { background: transparent; }
.aw-container--bottom.aw-expanded { background: transparent; border: none; box-shadow: none; }

/* ── Glass surface ────────────────────────────────────────────────────────
 * FIXED element — sibling of the container in the shadow root.
 * Using position:fixed it is completely independent of the container,
 * so it freely bleeds beyond the 80vw boundary on all sides.
 * The four-edge mask dissolves it into the page with no visible edges.
 * ─────────────────────────────────────────────────────────────────────── */
.aw-blur-backdrop {
  position: fixed;   /* escapes the container entirely */
  pointer-events: none;
  z-index: 2147483646; /* just below the container (2147483647) */

  /* Populated dynamically in JS to match container bounds + bleed */
  /* Default hidden */
  opacity: 0;
  visibility: hidden;
  transition: opacity 0.45s cubic-bezier(0.2, 0.8, 0.2, 1), visibility 0.45s;

  /* Real frosted glass: blur + saturate pulls the page colours through vibrantly. */
  backdrop-filter: blur(28px) saturate(180%);
  -webkit-backdrop-filter: blur(28px) saturate(180%);

  /* Neutral dark tint at low opacity to anchor text.
     The page's actual colours bleed through heavily, making it feel inline. */
  background: rgba(8, 8, 12, 0.22);
}

.aw-blur-backdrop.aw-blur-backdrop--visible {
  opacity: 1;
  visibility: visible;
}

/* Sidebar Blur Mask: Floating 4-sided fade into the page. */
.aw-blur-backdrop.aw-blur-backdrop--sidebar {
  /* Container is at top:16px, right:16px, width:380px, height:calc(100vh - 32px) */
  /* Bleed left: 160px, top/right/bottom: 16px (to reach edge of screen) */
  top: 0;
  right: 0;
  width: calc(380px + 160px + 16px);
  height: 100vh;
  
  /* Solid opacity so the content doesn't fade in while the glass slides */
  opacity: 1 !important;
  border: none;
  border-radius: 0;
  box-shadow: none;

  /* Only fade the left edge to blend with the website. 
     Top, right, and bottom edges stay solid black to hit the browser borders. */
  mask-image: linear-gradient(to right, transparent 0px, rgba(0,0,0,0.03) 40px, rgba(0,0,0,0.15) 80px, rgba(0,0,0,0.4) 120px, black 160px);
  -webkit-mask-image: linear-gradient(to right, transparent 0px, rgba(0,0,0,0.03) 40px, rgba(0,0,0,0.15) 80px, rgba(0,0,0,0.4) 120px, black 160px);

  /* Translate out of screen entirely */
  transform: translateX(100%) !important;
  transition: transform 0.45s cubic-bezier(0.2, 0.8, 0.2, 1) !important;
}

.aw-blur-backdrop.aw-blur-backdrop--sidebar.aw-blur-backdrop--visible {
  transform: translateX(0) !important;
}

/* Bottom Bar Blur Mask: Precise fading on the exact bleed pixels.
   Left/Right bleed: 2000px. Top bleed: 120px. Bottom bleed: 80px. */
.aw-blur-backdrop.aw-blur-backdrop--bottom {
  mask-image: 
    linear-gradient(to bottom, transparent 0px, black 120px, black calc(100% - 80px), transparent 100%),
    linear-gradient(to right, transparent 0px, black 2000px, black calc(100% - 2000px), transparent 100%);
  -webkit-mask-image: 
    linear-gradient(to bottom, transparent 0px, black 120px, black calc(100% - 80px), transparent 100%),
    linear-gradient(to right, transparent 0px, black 2000px, black calc(100% - 2000px), transparent 100%);
  mask-composite: intersect;
  -webkit-mask-composite: source-in;
}

/* ── History panel — rendered in Shadow DOM above the iframe ──────────────
   Position set via JS from button coordinates + iframe offset. */
.aw-history-popup {
  position: fixed;
  width: 260px;
  max-height: min(320px, 60vh);
  background: #1a1a1e;
  border: 1px solid rgba(255,255,255,0.12);
  border-radius: 14px;
  box-shadow: 0 8px 40px rgba(0,0,0,0.65), 0 2px 12px rgba(0,0,0,0.40);
  overflow: hidden;
  display: flex;
  flex-direction: column;
  z-index: 2147483648;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif;
  font-size: 13px;
  color: rgba(255,255,255,0.88);
  animation: aw-popup-in 200ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
}
@keyframes aw-popup-in {
  from { opacity: 0; transform: translateY(6px) scale(0.97); }
  to   { opacity: 1; transform: translateY(0) scale(1); }
}
.aw-history-popup__header {
  display: flex; align-items: center; justify-content: space-between;
  padding: 10px 14px 8px;
  border-bottom: 1px solid rgba(255,255,255,0.07);
  flex-shrink: 0;
}
.aw-history-popup__title {
  font-size: 11px; font-weight: 600; letter-spacing: 0.05em;
  text-transform: uppercase; color: rgba(255,255,255,0.35);
}
.aw-history-popup__close {
  display: flex; align-items: center; justify-content: center;
  width: 22px; height: 22px; border-radius: 6px;
  border: none; background: transparent;
  color: rgba(255,255,255,0.35); cursor: pointer;
  transition: background 120ms, color 120ms;
}
.aw-history-popup__close:hover { background: rgba(255,255,255,0.08); color: rgba(255,255,255,0.80); }
.aw-history-popup__list {
  overflow-y: auto; padding: 6px;
  scrollbar-width: none;
}
.aw-history-popup__list::-webkit-scrollbar { display: none; }
.aw-history-popup__item {
  display: flex; align-items: center; gap: 10px;
  padding: 8px 10px; border-radius: 8px;
  cursor: pointer; user-select: none;
  transition: background 100ms;
}
.aw-history-popup__item:hover { background: rgba(255,255,255,0.07); }
.aw-history-popup__body { flex: 1; min-width: 0; }
.aw-history-popup__item-title {
  font-size: 13px; font-weight: 500; color: rgba(255,255,255,0.88);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.aw-history-popup__item-meta {
  font-size: 11px; color: rgba(255,255,255,0.35); margin-top: 1px;
}
.aw-history-popup__delete {
  display: flex; align-items: center; justify-content: center;
  width: 20px; height: 20px; border-radius: 5px;
  border: none; background: transparent;
  color: rgba(255,255,255,0.25); cursor: pointer;
  opacity: 0; transition: opacity 100ms, background 100ms, color 100ms;
  flex-shrink: 0;
}
.aw-history-popup__item:hover .aw-history-popup__delete { opacity: 1; }
.aw-history-popup__delete:hover { background: rgba(239,68,68,0.15); color: #f87171; }

.aw-container.aw-open {
  pointer-events: auto;
  opacity: 1;
}

/* Sidebar Specific Container: Floating Rounded Rectangle */
.aw-container--sidebar {
  top: 16px;
  right: 16px;
  width: 380px;
  height: calc(100vh - 32px);
  /* Translate out of screen entirely */
  transform: translateX(calc(100% + 16px));
  /* Solid opacity so the content doesn't fade in while the glass slides */
  opacity: 1 !important;
  background: transparent;
  box-shadow: none;
  border-radius: 16px;
  border: none;
}
.aw-container--sidebar.aw-open { 
  transform: translateX(0); 
}

/* Bottom Bar Specific Container */
.aw-container--bottom {
  bottom: 24px;
  left: 50%;
  width: 80vw; /* 80% of screen width */
  max-width: 1200px;
  height: 56px; /* Highly compact height for input */
  transform-origin: bottom center;
  transform: translateX(-50%) scale(0.8) translateY(20px);
  transition: transform 0.45s cubic-bezier(0.2, 0.8, 0.2, 1), opacity 0.3s;
}
.aw-container--bottom.aw-open { 
  transform: translateX(-50%) scale(1) translateY(0); 
}
.aw-container--bottom.aw-expanded { 
  max-height: 50vh; 
}

.aw-iframe {
  width: 100%;
  height: 100%;
  border: none;
  background: transparent;
  color-scheme: dark;
}

@media (max-width: 640px) {
  .aw-container--bottom {
    width: calc(100vw - 32px);
  }
  .aw-container--sidebar,
  .aw-blur-backdrop--sidebar {
    width: calc(100vw - 32px);
  }
}
`;

class UIInjector {
  private host: HTMLElement | null = null;
  private shadow: ShadowRoot | null = null;
  private container: HTMLElement | null = null;
  private iframe: HTMLIFrameElement | null = null;
  private trigger: HTMLElement | null = null;
  private blurBackdrop: HTMLElement | null = null;
  private historyPopup: HTMLElement | null = null;
  private resizeObs: ResizeObserver | null = null;
  private isOpen = false;
  private tabId: number | null = null;
  private layoutMode: 'native-sidebar' | 'injected-sidebar' | 'bottom-bar' = 'injected-sidebar';

  private get bleed() {
    return this.layoutMode === 'injected-sidebar'
      ? { top: 0, bottom: 0, left: 0, right: 0 }
      : { top: 120, bottom: 80, left: 2000, right: 2000 };
  }

  private initialUiOpen = false;

  constructor() {
    // Initial fetch of settings
    chrome.storage.local.get('settings', (result) => {
      if (result.settings?.layoutMode) {
        // Handle legacy 'sidebar' setting
        if (result.settings.layoutMode === 'sidebar') {
          this.layoutMode = 'injected-sidebar';
        } else {
          this.layoutMode = result.settings.layoutMode;
        }
      }
      this.init();
    });

    // Listen for settings changes
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.settings) {
        let newMode = changes.settings.newValue?.layoutMode;
        if (newMode === 'sidebar') newMode = 'injected-sidebar'; // Handle legacy string
        if (newMode && newMode !== this.layoutMode) {
          this.layoutMode = newMode;
          this.rebuild();
        }
      }
    });
  }

  private listenersAttached = false;

  private attachListenersOnce() {
    if (this.listenersAttached) return;
    this.listenersAttached = true;

    chrome.runtime.onMessage.addListener((message) => {
      if (message.type === 'TOGGLE_SIDEBAR') {
        if (message.forceOpen) {
          this.open();
        } else {
          this.isOpen ? this.close() : this.open();
        }
      } else if (message.type === 'CLOSE_SIDEBAR') {
        this.close();
      }
    });

    window.addEventListener('message', (event) => {
      const d = event.data;
      if (!d?.type) return;

      if (d.type === 'CHANGE_LAYOUT') {
      this.layoutMode = d.layout;
      this.container?.classList.remove('aw-expanded');
        this.syncBlur();

      } else if (d.type === 'CLOSE_SIDEBAR') {
        this.close();

      } else if (d.type === 'EXPAND_BOTTOM_BAR') {
        this.container?.classList.add('aw-expanded');
        this.syncBlur();

      } else if (d.type === 'SHRINK_BOTTOM_BAR') {
        this.container?.classList.remove('aw-expanded');
        this.container!.style.height = '56px';
        this.syncBlur();

      } else if (d.type === 'UPDATE_HEIGHT' && this.container?.classList.contains('aw-expanded')) {
        const h = Math.min(d.height, window.innerHeight * 0.5);
        this.container.style.height = `${h}px`;
        this.syncBlur();

      } else if (d.type === 'HISTORY_PANEL_OPEN' && this.iframe) {
        // History button was clicked — get iframe's page position and open popup
        const iframeRect = this.iframe.getBoundingClientRect();
        this.openHistoryPopup(iframeRect, d.pos, d.items);

      } else if (d.type === 'HISTORY_PANEL_CLOSE') {
        this.closeHistoryPopup();
      }
    });
  }

  private async init() {
    if (this.layoutMode === 'native-sidebar') {
      this.destroy();
      return;
    }

    await this.create();
    this.attachListenersOnce();
  }

  private rebuild() {
    this.destroy();
    this.init();
  }

  private destroy() {
    this.resizeObs?.disconnect();
    this.resizeObs = null;
    this.closeHistoryPopup();
    if (this.host) {
      this.host.remove();
      this.host = null;
      this.shadow = null;
      this.container = null;
      this.iframe = null;
      this.trigger = null;
      this.blurBackdrop = null;
      this.historyPopup = null;
      this.isOpen = false;
    }
  }

  private closeHistoryPopup() {
    if (this.historyPopup) {
      this.historyPopup.remove();
      this.historyPopup = null;
    }
  }

  private openHistoryPopup(
    iframeRect: DOMRect,
    buttonPos: { top: number; bottom: number; left: number; right: number; width: number },
    items: Array<{ id: string; title: string; meta: string }>
  ) {
    if (!this.shadow) return;
    this.closeHistoryPopup();

    const popup = document.createElement('div');
    popup.className = 'aw-history-popup';

    // Convert iframe-relative button position to page-absolute
    const btnAbsTop = iframeRect.top + buttonPos.top;
    const btnAbsBottom = iframeRect.top + buttonPos.bottom;
    const absRight  = window.innerWidth - (iframeRect.left + buttonPos.right);

    // Smart positioning: open downwards if in top half, upwards if in bottom half
    if (btnAbsTop < window.innerHeight / 2) {
      popup.style.top = `${btnAbsBottom + 8}px`;
    } else {
      popup.style.bottom = `${window.innerHeight - btnAbsTop + 8}px`;
    }
    popup.style.right  = `${absRight}px`;

    // Header — built with DOM methods, no innerHTML on user data
    const header = document.createElement('div');
    header.className = 'aw-history-popup__header';

    const titleSpan = document.createElement('span');
    titleSpan.className = 'aw-history-popup__title';
    titleSpan.textContent = 'History';

    const closeBtn = document.createElement('button');
    closeBtn.className = 'aw-history-popup__close';
    closeBtn.setAttribute('aria-label', 'Close history');
    // SVG is static markup (no user data) — safe to set once
    closeBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';
    closeBtn.addEventListener('click', () => {
      this.closeHistoryPopup();
      this.iframe?.contentWindow?.postMessage({ type: 'HISTORY_PANEL_CLOSED' }, '*');
    });

    header.appendChild(titleSpan);
    header.appendChild(closeBtn);

    // List
    const list = document.createElement('div');
    list.className = 'aw-history-popup__list';

    if (items.length === 0) {
      const empty = document.createElement('div');
      Object.assign(empty.style, { padding: '20px', textAlign: 'center', color: 'rgba(255,255,255,0.35)', fontSize: '12px' });
      empty.textContent = 'No conversations yet';
      list.appendChild(empty);
    } else {
      items.forEach(item => {
        const el = document.createElement('div');
        el.className = 'aw-history-popup__item';

        const body = document.createElement('div');
        body.className = 'aw-history-popup__body';

        const titleEl = document.createElement('div');
        titleEl.className = 'aw-history-popup__item-title';
        titleEl.textContent = item.title; // textContent — safe, no HTML injection

        const metaEl = document.createElement('div');
        metaEl.className = 'aw-history-popup__item-meta';
        metaEl.textContent = item.meta; // textContent — safe

        body.appendChild(titleEl);
        body.appendChild(metaEl);

        // Click on the body row loads this conversation
        el.addEventListener('click', () => {
          this.iframe?.contentWindow?.postMessage({ type: 'HISTORY_ITEM_LOAD', id: item.id }, '*');
          this.closeHistoryPopup();
          this.iframe?.contentWindow?.postMessage({ type: 'HISTORY_PANEL_CLOSED' }, '*');
        });

        const delBtn = document.createElement('button');
        delBtn.className = 'aw-history-popup__delete';
        delBtn.setAttribute('aria-label', 'Delete');
        delBtn.innerHTML = '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';
        delBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.iframe?.contentWindow?.postMessage({ type: 'HISTORY_ITEM_DELETE', id: item.id }, '*');
        });

        el.appendChild(body);
        el.appendChild(delBtn);
        list.appendChild(el);
      });
    }

    popup.appendChild(header);
    popup.appendChild(list);
    this.shadow.appendChild(popup);
    this.historyPopup = popup;

    // Close on outside click
    const onOutside = (e: MouseEvent) => {
      if (!popup.contains(e.target as Node)) {
        this.closeHistoryPopup();
        this.iframe?.contentWindow?.postMessage({ type: 'HISTORY_PANEL_CLOSED' }, '*');
        document.removeEventListener('click', onOutside, true);
      }
    };
    setTimeout(() => document.addEventListener('click', onOutside, true), 100);
  }

  // Position the blur backdrop relative to the container with bleed on all sides.
  // Must use fixed positioning from page viewport, not container-relative.
  private syncBlur() {
    if (!this.blurBackdrop || !this.container) return;
    // Only dynamically position the bottom bar. The sidebar has fixed CSS bounds
    // to prevent double-transforming during animations since it slides in.
    if (this.layoutMode === 'bottom-bar') {
      const B = this.bleed;
      const r = this.container.getBoundingClientRect();
      this.blurBackdrop.style.top    = `${r.top    - B.top}px`;
      this.blurBackdrop.style.left   = `${r.left   - B.left}px`;
      this.blurBackdrop.style.width  = `${r.width  + B.left + B.right}px`;
      this.blurBackdrop.style.height = `${r.height + B.top  + B.bottom}px`;
    }

    // For bottom-bar, only show blur when expanded.
    // For sidebar, always show blur when open.
    const shouldShow = this.layoutMode === 'injected-sidebar' 
      ? this.isOpen 
      : (this.container?.classList.contains('aw-expanded') || false);

    if (shouldShow) {
      this.blurBackdrop.classList.add('aw-blur-backdrop--visible');
    } else {
      this.blurBackdrop.classList.remove('aw-blur-backdrop--visible');
    }
  }

  private async create() {
    if (this.host) return;

    // Clean up any stale instances from previous HMR or script injections
    const staleHosts = document.querySelectorAll('arc-wise-ui');
    staleHosts.forEach(h => h.remove());

    this.host = document.createElement('arc-wise-ui');
    this.host.setAttribute('data-darkreader-ignore', 'true');
    this.host.style.cssText = 'all: initial; display: block;';
    
    this.shadow = this.host.attachShadow({ mode: 'closed' });

    const style = document.createElement('style');
    style.textContent = INJECTOR_CSS;
    this.shadow.appendChild(style);

    // Create trigger button
    this.trigger = document.createElement('div');
    if (this.layoutMode === 'injected-sidebar') {
      this.trigger.className = 'aw-trigger--sidebar';
      this.trigger.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>';
    } else {
      // Re-added the icon only mode for bottom bar!
      this.trigger.className = 'aw-trigger--bottom';
      this.trigger.style.color = '#FFFFFF';
      this.trigger.innerHTML = '<svg width="24" height="24" viewBox="0 0 512 512" fill="none" xmlns="http://www.w3.org/2000/svg"><g filter="url(#glass-icon-trigger)"><path d="M 70 240 C 120 320 120 380 160 380 M 352 380 C 392 380 392 320 442 240" stroke="rgba(255,255,255,0.4)" stroke-width="72" stroke-linecap="round"/><path d="M 160 380 C 200 380 200 100 256 100 C 312 100 312 380 352 380" stroke="#FFFFFF" stroke-width="72" stroke-linecap="round"/></g><defs><filter id="glass-icon-trigger" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="16" stdDeviation="24" flood-color="#000000" flood-opacity="0.25"/></filter></defs></svg>';
    }
    
    this.trigger.addEventListener('click', () => {
      this.isOpen ? this.close() : this.open();
    });
    this.shadow.appendChild(this.trigger);

    // Create container
    this.container = document.createElement('div');
    this.container.className = `aw-container aw-container--${this.layoutMode === 'bottom-bar' ? 'bottom' : 'sidebar'}`;

    this.iframe = document.createElement('iframe');
    this.iframe.className = 'aw-iframe';
    
    // Securely fetch our exact tab ID from the background script
    const response = await chrome.runtime.sendMessage({ type: 'GET_TAB_ID' }).catch(() => ({}));
    this.tabId = response?.tabId ?? null;
    
    if (this.tabId) {
      const stateKey = `aw_ui_open_${this.tabId}`;
      const stateResult = await chrome.storage.local.get(stateKey);
      this.initialUiOpen = stateResult[stateKey] === true;
    }
    
    const tabIdQuery = this.tabId ? `&tabId=${this.tabId}` : '';
    this.iframe.src = chrome.runtime.getURL(`side-panel/index.html?layout=${this.layoutMode}${tabIdQuery}`);
    
    this.iframe.allow = 'clipboard-read; clipboard-write';

    this.container.appendChild(this.iframe);

    // We now use the massive blurBackdrop for BOTH injected layouts.
    // This allows the gorgeous spread of glass to bleed outside container bounds
    // seamlessly merging with the website, exactly like the bottom bar!
    if (this.layoutMode === 'bottom-bar' || this.layoutMode === 'injected-sidebar') {
      this.blurBackdrop = document.createElement('div');
      this.blurBackdrop.className = `aw-blur-backdrop aw-blur-backdrop--${this.layoutMode === 'bottom-bar' ? 'bottom' : 'sidebar'}`;
      this.shadow.appendChild(this.blurBackdrop);

      this.resizeObs = new ResizeObserver(() => this.syncBlur());
      this.resizeObs.observe(this.container);
      window.addEventListener('resize', () => this.syncBlur(), { passive: true });
    }

    this.shadow.appendChild(this.container);
    document.body.appendChild(this.host);

    if (this.initialUiOpen) {
      // Small timeout to allow CSS transitions to initialize so it slides in smoothly
      setTimeout(() => this.open(), 50);
    }
  }

  private open() {
    if (this.isOpen) return;
    this.isOpen = true;
    if (this.tabId) {
      chrome.storage.local.set({ [`aw_ui_open_${this.tabId}`]: true });
    }
    this.container?.classList.add('aw-open');
    this.trigger?.classList.add('aw-hidden');
    this.syncBlur();
    this.iframe?.contentWindow?.postMessage({ type: 'SIDEBAR_OPENED' }, '*');
  }

  private close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    if (this.tabId) {
      chrome.storage.local.set({ [`aw_ui_open_${this.tabId}`]: false });
    }
    this.closeHistoryPopup();
    this.container?.classList.remove('aw-open');
    this.container?.classList.remove('aw-expanded');
    this.trigger?.classList.remove('aw-hidden');
    
    if (this.container) this.container.style.height = '';
    this.syncBlur();
    this.iframe?.contentWindow?.postMessage({ type: 'SIDEBAR_CLOSED' }, '*');
  }
}

// Initialize
new UIInjector();
