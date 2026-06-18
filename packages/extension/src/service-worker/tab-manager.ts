/**
 * @arc-wise/extension - Tab Manager
 * Handles Cross-Tab Intelligence features.
 */

export interface TabContext {
  id: number;
  url: string;
  title: string;
  windowId: number;
  active: boolean;
  status: 'unloaded' | 'loading' | 'complete' | string;
}

export class TabManager {
  private tabs = new Map<number, TabContext>();

  constructor() {
    this.init();
  }

  private async init() {
    // Load all current tabs
    const currentTabs = await chrome.tabs.query({});
    for (const tab of currentTabs) {
      if (tab.id && tab.url && !tab.url.startsWith('chrome://')) {
        this.tabs.set(tab.id, {
          id: tab.id,
          url: tab.url,
          title: tab.title ?? '',
          windowId: tab.windowId,
          active: tab.active,
          status: tab.status ?? 'complete'
        });
      }
    }

    // Listeners for updates
    chrome.tabs.onCreated.addListener((tab) => {
      if (tab.id && tab.url && !tab.url.startsWith('chrome://')) {
        this.tabs.set(tab.id, {
          id: tab.id,
          url: tab.url,
          title: tab.title ?? '',
          windowId: tab.windowId,
          active: tab.active,
          status: tab.status ?? 'loading'
        });
      }
    });

    chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
      if (tab.url && tab.url.startsWith('chrome://')) return;
      const existing = this.tabs.get(tabId);
      if (existing) {
        this.tabs.set(tabId, {
          ...existing,
          url: tab.url ?? existing.url,
          title: tab.title ?? existing.title,
          status: changeInfo.status ?? existing.status
        });
      } else if (tab.url) {
        this.tabs.set(tabId, {
          id: tabId,
          url: tab.url,
          title: tab.title ?? '',
          windowId: tab.windowId,
          active: tab.active,
          status: tab.status ?? 'loading'
        });
      }
    });

    chrome.tabs.onRemoved.addListener((tabId) => {
      this.tabs.delete(tabId);
    });

    chrome.tabs.onActivated.addListener((activeInfo) => {
      // Mark old active tab as inactive
      for (const tab of this.tabs.values()) {
        if (tab.windowId === activeInfo.windowId) {
          tab.active = tab.id === activeInfo.tabId;
        }
      }
    });
  }

  /**
   * Returns a formatted summary of all open tabs for the AI to understand.
   */
  public getTabSummary(): string {
    const activeTabs = Array.from(this.tabs.values());
    if (activeTabs.length === 0) return 'No open tabs.';

    let summary = 'Currently Open Tabs:\n';
    activeTabs.forEach(tab => {
      summary += `- [Tab ${tab.id}] ${tab.title} (${tab.url}) ${tab.active ? '(ACTIVE)' : ''}\n`;
    });
    return summary;
  }

  /**
   * Retrieves the URL of a specific tab ID.
   */
  public getTabUrl(tabId: number): string | null {
    return this.tabs.get(tabId)?.url ?? null;
  }

  /**
   * Captures a screenshot of the active tab.
   * Requires 'activeTab' or '<all_urls>' permission.
   */
  public async getVisualContext(): Promise<string | null> {
    try {
      const activeTabs = await chrome.tabs.query({ active: true, currentWindow: true });
      if (activeTabs.length === 0 || !activeTabs[0].id) {
        return null;
      }
      
      // Capture the visible area of the currently active tab in the specified window
      const dataUrl = await chrome.tabs.captureVisibleTab(activeTabs[0].windowId, {
        format: 'jpeg',
        quality: 40 // Heavy compression to save tokens, as requested
      });
      return dataUrl;
    } catch (error) {
      console.error('[Arc-Wise] Failed to capture visual context:', error);
      return null;
    }
  }
}
