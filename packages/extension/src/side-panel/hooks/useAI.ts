import { useEffect, useCallback, useState } from 'react';

interface UseAIOptions {
  /** Called with a pre-filled user message that should be auto-sent. */
  onAutoSend?: (message: string) => void;
}

interface PageInfo {
  url: string;
  title: string;
}

/**
 * Top-level AI hook — handles:
 * 1. Auto-sending messages relayed from context menus or the floating bar.
 * 2. Providing current page info for the AI context.
 * 3. Quick actions (summarize, explain, translate, extract).
 */
export function useAI({ onAutoSend }: UseAIOptions = {}) {
  const [pageInfo, setPageInfo] = useState<PageInfo | null>(null);

  // Fetch current page info when panel opens
  useEffect(() => {
    const fetchPage = async () => {
      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab) {
          setPageInfo({ url: tab.url ?? '', title: tab.title ?? '' });
        }
      } catch {
        // not available
      }
    };
    fetchPage();

    const onTabUpdated = (_id: number, info: chrome.tabs.TabChangeInfo) => {
      if (info.status === 'complete') fetchPage();
    };
    chrome.tabs.onUpdated.addListener(onTabUpdated);
    return () => chrome.tabs.onUpdated.removeListener(onTabUpdated);
  }, []);

  // Listen for relayed SELECTION_ACTION_RELAY messages (from context menu / floating bar)
  useEffect(() => {
    if (!onAutoSend) return;

    const handler = (msg: Record<string, unknown>) => {
      if (msg.type !== 'SELECTION_ACTION_RELAY') return;

      const action = msg.action as string;
      const selectedText = (msg.selectedText as string) ?? '';

      const prompts: Record<string, string> = {
        summarize: selectedText ? `Summarize this:\n\n${selectedText}` : 'Summarize the current page.',
        explain:   selectedText ? `Explain this in simple terms:\n\n${selectedText}` : 'Explain this page simply.',
        translate: selectedText ? `Translate to English:\n\n${selectedText}` : 'Translate this page to English.',
        ask:       selectedText ? `Tell me about: "${selectedText}"` : 'Key points on this page?',
        keypoints: 'Key takeaways from this page.',
        extract:   'Extract structured data (tables, prices, contacts) as JSON.',
        screenshot:'Analyze what is visible on screen.',
      };

      const prompt = prompts[action] ?? (selectedText || 'Help me with this page.');
      onAutoSend(prompt);
    };

    chrome.runtime.onMessage.addListener(handler);
    return () => chrome.runtime.onMessage.removeListener(handler);
  }, [onAutoSend]);

  // Also handle QUICK_ACTION from the command palette
  useEffect(() => {
    if (!onAutoSend) return;
    const handler = (msg: Record<string, unknown>) => {
      if (msg.type !== 'QUICK_ACTION') return;
      const actionMap: Record<string, string> = {
        summarize: 'Please summarize the current page.',
        keypoints: 'List the key takeaways from the current page.',
        explain: 'Explain this page in simple, plain language.',
        translate: 'Translate the main content of this page to English.',
        extract: 'Extract any structured data from this page as formatted JSON.',
        screenshot: 'Analyze what is visible on the current page.',
      };
      const payload = msg.payload as { action?: string };
      const prompt = actionMap[payload?.action ?? ''];
      if (prompt) onAutoSend(prompt);
    };
    chrome.runtime.onMessage.addListener(handler);
    return () => chrome.runtime.onMessage.removeListener(handler);
  }, [onAutoSend]);

  /** Request the active tab's full page context. */
  const requestPageContext = useCallback(() => {
    chrome.runtime.sendMessage({
      type: 'GET_PAGE_CONTEXT',
      id: `ctx-${Date.now()}`,
      timestamp: Date.now(),
    });
  }, []);

  return { pageInfo, requestPageContext };
}
