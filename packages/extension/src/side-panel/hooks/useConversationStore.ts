import { useState, useEffect, useCallback, useRef } from 'react';
import type { ConversationMessage } from './useStreaming.js';

/* ──────────────────────────────────────────────────────────────────────────────
 * Types
 * ────────────────────────────────────────────────────────────────────────── */

export interface Conversation {
  id: string;
  title: string;
  messages: ConversationMessage[];
  createdAt: number;
  updatedAt: number;
  /** Number of messages (cached for list display). */
  messageCount: number;
}

export type ConversationMode = 'global' | 'tab';

interface ConversationStoreState {
  /** The global (cross-tab) conversation. */
  globalConversation: Conversation;
  /** Per-tab conversations keyed by tabId. */
  tabConversations: Record<number, Conversation>;
  /** Which mode is active: 'global' or 'tab'. */
  activeMode: ConversationMode;
  /** The currently active tab ID. */
  activeTabId: number | null;
  /** Page title of the active tab. */
  activePageTitle: string;
}

interface UseConversationStoreResult {
  activeConversation: Conversation;
  activeMode: ConversationMode;
  setActiveMode: (mode: ConversationMode) => void;
  activePageTitle: string;
  updateConversation: (id: string, messages: ConversationMessage[]) => void;
  clearMessages: () => void;
  allConversations: Conversation[];
  deleteConversation: (id: string) => void;
  /** Whether the initial storage load is complete */
  hydrated: boolean;
}

/* ──────────────────────────────────────────────────────────────────────────────
 * Constants
 * ────────────────────────────────────────────────────────────────────────── */

const STORAGE_KEY = 'aw_conversations';
const GLOBAL_ID = 'global';

function createEmptyConversation(id: string, title: string): Conversation {
  return {
    id,
    title,
    messages: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
    messageCount: 0,
  };
}

/* ──────────────────────────────────────────────────────────────────────────────
 * Auto-title generation
 * ────────────────────────────────────────────────────────────────────────── */

function generateTitle(messages: ConversationMessage[]): string {
  const firstUserMsg = messages.find(m => m.role === 'user');
  if (!firstUserMsg) return 'New conversation';
  const text = firstUserMsg.content.trim();
  if (text.length <= 40) return text;
  return text.slice(0, 37) + '...';
}

/* ──────────────────────────────────────────────────────────────────────────────
 * Storage helpers
 * ────────────────────────────────────────────────────────────────────────── */

interface StoredData {
  globalConversation: Conversation;
  tabConversations: Record<string, Conversation>;
}

async function loadFromStorage(): Promise<StoredData | null> {
  try {
    const result = await chrome.storage.local.get(STORAGE_KEY);
    const data = result[STORAGE_KEY] as StoredData | undefined;
    return data ?? null;
  } catch {
    return null;
  }
}

async function saveToStorage(data: StoredData): Promise<void> {
  try {
    await chrome.storage.local.set({ [STORAGE_KEY]: data });
  } catch {
    // Storage write failed — non-critical
  }
}

/* ──────────────────────────────────────────────────────────────────────────────
 * Hook
 * ────────────────────────────────────────────────────────────────────────── */

export function useConversationStore(): UseConversationStoreResult {
  const [state, setState] = useState<ConversationStoreState>({
    globalConversation: createEmptyConversation(GLOBAL_ID, 'Memory'),
    tabConversations: {},
    activeMode: 'tab',
    activeTabId: null,
    activePageTitle: '',
  });
  const [hydrated, setHydrated] = useState(false);

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  // ── Load from storage on mount ──────────────────────────────────────────
  useEffect(() => {
    const init = async () => {
      const stored = await loadFromStorage();

      // Get current tab info
      let tabId: number | null = null;
      let pageTitle = '';
      
      const params = new URLSearchParams(window.location.search);
      const urlTabId = params.get('tabId');
      
      if (urlTabId) {
        tabId = parseInt(urlTabId, 10);
      }
      
      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab?.id) {
          if (!tabId) tabId = tab.id;
          pageTitle = tab.title ?? '';
        }
      } catch {
        // Tab API not available
      }

      setState(prev => {
        const globalConv = stored?.globalConversation ?? prev.globalConversation;
        const tabConvs: Record<number, Conversation> = {};

        if (stored?.tabConversations) {
          for (const [key, conv] of Object.entries(stored.tabConversations)) {
            tabConvs[Number(key)] = conv;
          }
        }

        return {
          ...prev,
          globalConversation: globalConv,
          tabConversations: tabConvs,
          activeTabId: tabId,
          activePageTitle: pageTitle,
        };
      });
      setHydrated(true);
    };

    init();
  }, []);

  // ── Track active tab changes ────────────────────────────────────────────
  useEffect(() => {
    // Only the native sidebar should track global tab changes.
    // Injected iframes ALWAYS stay attached to their single host tab.
    const params = new URLSearchParams(window.location.search);
    const layout = params.get('layout');
    const isNative = layout === 'native-sidebar' || !layout;
    
    if (!isNative) return;

    const onActivated = (activeInfo: chrome.tabs.TabActiveInfo) => {
      chrome.tabs.get(activeInfo.tabId).then(tab => {
        setState(prev => ({
          ...prev,
          activeTabId: tab.id ?? null,
          activePageTitle: tab.title ?? '',
        }));
      }).catch(() => { /* tab not accessible */ });
    };

    const onUpdated = (_tabId: number, changeInfo: chrome.tabs.TabChangeInfo, tab: chrome.tabs.Tab) => {
      if (changeInfo.status === 'complete' && tab.active) {
        setState(prev => ({
          ...prev,
          activeTabId: tab.id ?? null,
          activePageTitle: tab.title ?? '',
        }));
      }
    };

    chrome.tabs.onActivated.addListener(onActivated);
    chrome.tabs.onUpdated.addListener(onUpdated);

    return () => {
      chrome.tabs.onActivated.removeListener(onActivated);
      chrome.tabs.onUpdated.removeListener(onUpdated);
    };
  }, []);

  // ── Debounced persistence ───────────────────────────────────────────────
  const scheduleSave = useCallback(() => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      const current = stateRef.current;
      const data: StoredData = {
        globalConversation: current.globalConversation,
        tabConversations: current.tabConversations as unknown as Record<string, Conversation>,
      };
      saveToStorage(data);
    }, 500);
  }, []);

  // ── Public API ──────────────────────────────────────────────────────────

  const setActiveMode = useCallback((mode: ConversationMode) => {
    setState(prev => ({ ...prev, activeMode: mode }));
  }, []);

  const getActiveConversation = (): Conversation => {
    if (state.activeMode === 'global') {
      return state.globalConversation;
    }
    // Use same fallback key (-1) as setMessages so we always look in the right place
    const tabKey = state.activeTabId ?? -1;
    if (state.tabConversations[tabKey]) {
      return state.tabConversations[tabKey];
    }
    return createEmptyConversation(
      `tab-${tabKey}`,
      state.activePageTitle || 'This Page'
    );
  };

  const updateConversation = useCallback((id: string, messages: ConversationMessage[]) => {
    setState(prev => {
      const title = messages.length > 0 ? generateTitle(messages) : 'New conversation';

      if (id === GLOBAL_ID) {
        const updated: Conversation = {
          ...prev.globalConversation,
          messages,
          title: prev.globalConversation.messages.length === 0 && messages.length > 0
            ? title
            : prev.globalConversation.title,
          updatedAt: Date.now(),
          messageCount: messages.length,
        };
        return { ...prev, globalConversation: updated };
      }

      const tabKeyStr = id.replace('tab-', '');
      const tabKey = parseInt(tabKeyStr, 10);

      const existing = prev.tabConversations[tabKey];
      const updated: Conversation = {
        id: existing?.id ?? `tab-${tabKey}`,
        title: (!existing || existing.messages.length === 0) && messages.length > 0
          ? (prev.activePageTitle || title)
          : (existing?.title ?? prev.activePageTitle ?? title),
        messages,
        createdAt: existing?.createdAt ?? Date.now(),
        updatedAt: Date.now(),
        messageCount: messages.length,
      };

      return {
        ...prev,
        tabConversations: {
          ...prev.tabConversations,
          [tabKey]: updated,
        },
      };
    });

    scheduleSave();
  }, [scheduleSave]);

  const clearMessages = useCallback(() => {
    setState(prev => {
      if (prev.activeMode === 'global') {
        return {
          ...prev,
          globalConversation: createEmptyConversation(GLOBAL_ID, 'Memory'),
        };
      }

      const tabKey = prev.activeTabId ?? -1;
      const updated = { ...prev.tabConversations };
      delete updated[tabKey];

      return { ...prev, tabConversations: updated };
    });

    scheduleSave();
  }, [scheduleSave]);

  const deleteConversation = useCallback((id: string) => {
    setState(prev => {
      if (id === GLOBAL_ID) {
        return {
          ...prev,
          globalConversation: createEmptyConversation(GLOBAL_ID, 'Memory'),
        };
      }

      // Find and remove from tabConversations
      const updated = { ...prev.tabConversations };
      for (const [key, conv] of Object.entries(updated)) {
        if (conv.id === id) {
          delete updated[Number(key)];
          break;
        }
      }

      return { ...prev, tabConversations: updated };
    });

    scheduleSave();
  }, [scheduleSave]);

  // Gather all non-empty conversations for history
  const allConversations: Conversation[] = [];
  if (state.globalConversation.messages.length > 0) {
    allConversations.push(state.globalConversation);
  }
  for (const conv of Object.values(state.tabConversations)) {
    if (conv.messages.length > 0) {
      allConversations.push(conv);
    }
  }
  // Sort by most recently updated
  allConversations.sort((a, b) => b.updatedAt - a.updatedAt);

  return {
    activeConversation: getActiveConversation(),
    activeMode: state.activeMode,
    setActiveMode,
    activePageTitle: state.activePageTitle,
    updateConversation,
    clearMessages,
    allConversations,
    deleteConversation,
    hydrated,
  };
}
