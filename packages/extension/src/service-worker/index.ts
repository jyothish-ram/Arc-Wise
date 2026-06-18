/* ─────────────────────────────────────────────────────────────────────────────
 * Arc-Wise Service Worker — Complete Implementation
 *
 * Architecture mirrors production AI browser tools (Anthropic Computer Use,
 * MS Magentic-One WebSurfer, OpenAI Operator):
 *   - Strict observation-action loop: one tool call → observe → repeat
 *   - Native function calling where supported (OpenAI/Anthropic tool_use)
 *   - Text-parsing fallback for local models (Ollama/LM Studio)
 *   - ARIA-first element location via content script
 *   - Service-worker keep-alive via chrome.storage heartbeat (Chrome 110+)
 * ─────────────────────────────────────────────────────────────────────────── */

import { fetchModelsForProvider } from './model-fetcher';
import type { FetchModelsMessage, SelectionActionMessage, AIRequestMessage } from '../types';
import { TabManager } from './tab-manager';
import { MessageRouter } from './message-router';
import { AIOrchestrator } from './ai-orchestrator';
import { AgentOrchestrator } from './agent-orchestrator';
import { WorkflowExecutor } from './workflow-executor';

const tabManager = new TabManager();
const messageRouter = new MessageRouter();
const aiOrchestrator = new AIOrchestrator();
const agentOrchestrator = new AgentOrchestrator(aiOrchestrator, tabManager);
const workflowExecutor = new WorkflowExecutor(agentOrchestrator);

// ── Sidebar (Arc-compatible) ──────────────────────────────────────────────

let cachedLayoutMode = 'injected-sidebar';

function openSidebar(tabId?: number, windowId?: number) {
  if (cachedLayoutMode === 'native-sidebar') {
    if (chrome.sidePanel) {
      if (windowId) {
        chrome.sidePanel.open({ windowId }).catch(e => console.error('[Arc-Wise] Native side panel error:', e));
      } else if (tabId) {
        chrome.sidePanel.open({ tabId }).catch(e => console.error('[Arc-Wise] Native side panel error:', e));
      } else {
        chrome.tabs.query({ active: true, currentWindow: true }).then(tabs => {
          if (tabs[0]?.id) chrome.sidePanel.open({ tabId: tabs[0].id }).catch(() => {});
        });
      }
    }
  } else {
    if (tabId) {
      chrome.tabs.sendMessage(tabId, { type: 'TOGGLE_SIDEBAR', forceOpen: true }).catch(() => {});
    } else {
      chrome.tabs.query({ active: true, currentWindow: true }).then(tabs => {
        if (tabs[0]?.id) {
          chrome.tabs.sendMessage(tabs[0].id, { type: 'TOGGLE_SIDEBAR', forceOpen: true }).catch(() => {});
        }
      });
    }
  }
}

if (chrome.sidePanel) {
  // Disable native side panel opening on action click globally
  // This must be set at the top level to guarantee action.onClicked fires
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
}

// ── Lifecycle ─────────────────────────────────────────────────────────────

chrome.runtime.onInstalled.addListener((details) => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'aw-summarize', title: 'Summarize with Arc-Wise', contexts: ['selection', 'page'] });
    chrome.contextMenus.create({ id: 'aw-explain',   title: 'Explain with Arc-Wise',   contexts: ['selection'] });
    chrome.contextMenus.create({ id: 'aw-translate', title: 'Translate with Arc-Wise', contexts: ['selection'] });
  });
  
  chrome.storage.local.get('settings', (res) => {
    if (res.settings?.layoutMode) {
      cachedLayoutMode = res.settings.layoutMode;
    }
  });

  if (details.reason === 'install') chrome.runtime.openOptionsPage();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.settings) {
    if (changes.settings.newValue?.layoutMode) {
      cachedLayoutMode = changes.settings.newValue.layoutMode;
    }
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  // Clean up per-tab UI state
  chrome.storage.local.remove(`aw_ui_open_${tabId}`).catch(() => {});
});

chrome.action.onClicked.addListener(() => {
  chrome.runtime.openOptionsPage();
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab?.id) return;
  await openSidebar(tab.id);
  await new Promise(r => setTimeout(r, 400));
  const actions: Record<string, string> = { 'aw-summarize': 'summarize', 'aw-explain': 'explain', 'aw-translate': 'translate' };
  const action = actions[info.menuItemId as string];
  if (!action) return;
  chrome.runtime.sendMessage({
    type: 'SELECTION_ACTION_RELAY',
    action,
    selectedText: info.selectionText ?? '',
    pageUrl: info.pageUrl ?? tab.url ?? '',
  }).catch(() => {});
});

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === 'open-command-palette' && tab?.id) {
    chrome.tabs.sendMessage(tab.id, { type: 'OPEN_COMMAND_PALETTE' }).catch(() => {});
  } else if (command === 'open-sidebar') {
    openSidebar(tab?.id, tab?.windowId);
  } else if (command === 'open-options') {
    chrome.runtime.openOptionsPage();
  }
});

// ── Message Routing ───────────────────────────────────────────────────────

messageRouter.register('OPEN_SIDE_PANEL', async (_message, sender) => {
  await openSidebar(sender.tab?.id);
});

messageRouter.register('SELECTION_ACTION', async (message) => {
  const m = message as SelectionActionMessage;
  chrome.runtime.sendMessage({ type: 'SELECTION_ACTION_RELAY', action: m.action, selectedText: m.selectedText, pageUrl: m.pageUrl }).catch(() => {});
});

messageRouter.register('FETCH_MODELS', async (message) => {
  const m = message as FetchModelsMessage;
  try {
    const models = await fetchModelsForProvider(m.providerId, m.apiKey, m.baseUrl);
    chrome.runtime.sendMessage({ type: 'MODELS_FETCHED', providerId: m.providerId, models, id: `m-${Date.now()}`, timestamp: Date.now() }).catch(() => {});
  } catch {
    chrome.runtime.sendMessage({ type: 'MODELS_FETCHED', providerId: m.providerId, models: [], id: `m-${Date.now()}`, timestamp: Date.now() }).catch(() => {});
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'GET_TAB_ID') {
    sendResponse({ tabId: sender.tab?.id });
    return false;
  }
  return messageRouter.route(message, sender, sendResponse);
});

// ── Port-based streaming ──────────────────────────────────────────────────

chrome.runtime.onConnect.addListener(port => {
  if (!port.name.startsWith('stream-')) return;

  port.onMessage.addListener(async (raw) => {
    if (raw.type === 'EXECUTE_WORKFLOW') {
      const req = raw as import('../types').ExecuteWorkflowMessage;
      try {
        await workflowExecutor.execute(req, port);
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : String(err);
        port.postMessage({ type: 'AI_RESPONSE_ERROR', error: errorMsg });
      }
      return;
    }

    if (raw.type === 'AGENT_INTERRUPT') {
      agentOrchestrator.abortTask(port.name);
      return;
    }

    if (raw.type === 'AGENT_GUIDANCE') {
      agentOrchestrator.addGuidance(port.name, (raw as any).guidance);
      return;
    }

    if (raw.type !== 'AI_REQUEST') return;

    const req = raw as AIRequestMessage;
    const { prompt, agentMode } = req;
    const multiTab = (raw as Record<string, unknown>).multiTab === true;

    try {
      if (agentMode) {
        // Run full autonomous loop
        await agentOrchestrator.executeTask(prompt, port, multiTab);
      } else {
        // Fetch context from the active tab if not already provided
        if (!req.context) {
          try {
            const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
            const activeTabId = req.tabId ?? tabs[0]?.id;
            if (activeTabId) {
              const ctx = await chrome.tabs.sendMessage(activeTabId, { type: 'GET_PAGE_CONTEXT' });
              if (ctx) req.context = ctx;
            }
          } catch (e) {
            // Context fetch failed (e.g. restricted page), proceed without it
            console.warn('[Arc-Wise] Failed to fetch page context:', e);
          }
        }
        
        // Run standard chat/streaming
        await aiOrchestrator.handleAIRequest(req, port);
      }
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      port.postMessage({ type: 'AI_RESPONSE_ERROR', error: errorMsg });
    }
  });
});

// ── Utilities ─────────────────────────────────────────────────────────────

function keepAlive(): ReturnType<typeof setInterval> {
  return setInterval(() => chrome.storage.local.get('_keepalive').catch(() => {}), 20000);
}
keepAlive();

// ── Alarms ────────────────────────────────────────────────────────────────

chrome.alarms.onAlarm.addListener(async alarm => {
  if (alarm.name !== 'history-cleanup') return;
  const { settings } = await chrome.storage.local.get('settings');
  if (!settings || settings.historyRetention === 'forever') return;
  const { conversations = [] } = await chrome.storage.local.get('conversations');
  const ms: Record<string, number> = { '7d': 604800000, '30d': 2592000000, never: 0 };
  const maxAge = ms[settings.historyRetention] ?? 0;
  if (!maxAge) { await chrome.storage.local.set({ conversations: [] }); return; }
  const cutoff = Date.now() - maxAge;
  await chrome.storage.local.set({ conversations: (conversations as Array<{ updatedAt: number }>).filter(c => c.updatedAt > cutoff) });
});

chrome.alarms.create('history-cleanup', { periodInMinutes: 1440 });
