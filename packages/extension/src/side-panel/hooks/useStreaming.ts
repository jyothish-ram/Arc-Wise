import { useState, useCallback, useRef } from 'react';

export interface AgentQuestion {
  question: string;
  options: string[];
}

export interface ConversationMessage {
  id: string;
  role: 'user' | 'assistant' | 'error';
  content: string;
  isStreaming?: boolean;
  timestamp: number;
  agentQuestion?: AgentQuestion;
}

interface UseStreamingResult {
  messages:       ConversationMessage[];
  isStreaming:    boolean;
  sendMessage:    (content: string, agentMode?: boolean, multiTab?: boolean) => void;
  clearMessages:  () => void;
  loadMessages:   (msgs: ConversationMessage[]) => void;
  interruptAgent: () => void;
  sendGuidance:   (guidance: string) => void;
}

let counter = 0;
const uid = () => `msg-${Date.now()}-${++counter}`;

export function useStreaming(
  onMessagesChange?: (msgs: ConversationMessage[]) => void
): UseStreamingResult {
  const [messages, setMessages]      = useState<ConversationMessage[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);

  // Ref-based guard for sendMessage — prevents re-entry before state update commits
  const isStreamingRef = useRef(false);
  const portRef        = useRef<chrome.runtime.Port | null>(null);
  const messagesRef    = useRef<ConversationMessage[]>([]);
  const onChangeRef    = useRef(onMessagesChange);
  onChangeRef.current  = onMessagesChange;

  // Persists stable messages to the store — called outside setState to avoid
  // side effects inside the React updater function (violates React strict mode)
  const persistToStore = useCallback((msgs: ConversationMessage[]) => {
    onChangeRef.current?.(msgs);
  }, []);

  const updateMessages = useCallback(
    (updater: (prev: ConversationMessage[]) => ConversationMessage[]) => {
      setMessages(prev => {
        const next = updater(prev);
        messagesRef.current = next;
        return next;
      });
    },
    []
  );

  const loadMessages = useCallback((msgs: ConversationMessage[]) => {
    const clean = msgs.map(m => ({ ...m, isStreaming: false, agentQuestion: undefined }));
    setMessages(clean);
    messagesRef.current = clean;
    isStreamingRef.current = false;
    setIsStreaming(false);
    if (portRef.current) {
      try { portRef.current.disconnect(); } catch { /* ok */ }
      portRef.current = null;
    }
  }, []);

  const sendMessage = useCallback(
    (content: string, agentMode = false, multiTab = false) => {
      // Synchronous ref guard prevents re-entry during the async tabs.query gap
      if (isStreamingRef.current) return;
      isStreamingRef.current = true;

      const userMsg: ConversationMessage = {
        id: uid(), role: 'user', content, timestamp: Date.now(),
      };
      const assistantId = uid();
      const assistantMsg: ConversationMessage = {
        id: assistantId, role: 'assistant', content: '', isStreaming: true, timestamp: Date.now(),
      };

      // Build history from CURRENT messages before mutation
      const history = messagesRef.current
        .filter(m => m.role !== 'error' && !m.isStreaming && !m.agentQuestion && m.content.trim())
        .slice(-20)
        .map(m => ({ role: m.role as 'user' | 'assistant', content: m.content }));

      updateMessages(prev => [...prev, userMsg, assistantMsg]);
      setIsStreaming(true);

      // Disconnect stale port
      if (portRef.current) {
        try { portRef.current.disconnect(); } catch { /* ok */ }
        portRef.current = null;
      }

      const openPort = (tabId: number | null) => {
        const port = chrome.runtime.connect({ name: `stream-${assistantId}` });
        portRef.current = port;

        let completed = false; // guard against late messages after done/error

        port.onMessage.addListener((msg: Record<string, unknown>) => {
          if (completed) return;

          if (msg.type === 'AI_RESPONSE_CHUNK') {
            const chunk = (msg.chunk as string) ?? '';
            if (!chunk) return;
            updateMessages(prev =>
              prev.map(m => m.id === assistantId
                ? { ...m, content: m.content + chunk, agentQuestion: undefined }
                : m
              )
            );

          } else if (msg.type === 'AGENT_QUESTION') {
            const question = (msg.question as string) ?? '';
            // Validate options are all strings
            const options = Array.isArray(msg.options)
              ? (msg.options as unknown[]).map(String)
              : [];
            updateMessages(prev =>
              prev.map(m => m.id === assistantId ? { ...m, agentQuestion: { question, options } } : m)
            );

          } else if (msg.type === 'AI_RESPONSE_DONE') {
            completed = true;
            updateMessages(prev => {
              const next = prev.map(m => {
                if (m.id !== assistantId) return m;
                // Use fullResponse as canonical final content
                const finalContent = (msg.fullResponse as string) || m.content || '';
                return { ...m, content: finalContent, isStreaming: false, agentQuestion: undefined };
              });
              // Persist after done — outside setState is not possible here so
              // we defer via setTimeout to avoid updater side-effect
              setTimeout(() => persistToStore(next), 0);
              return next;
            });
            isStreamingRef.current = false;
            setIsStreaming(false);
            try { port.disconnect(); } catch { /* ok */ }
            portRef.current = null;

          } else if (msg.type === 'AI_RESPONSE_ERROR') {
            completed = true;
            const err = (msg.error as string) ?? 'An unexpected error occurred';
            updateMessages(prev =>
              prev.map(m => m.id === assistantId
                ? { ...m, role: 'error' as const, content: err, isStreaming: false, agentQuestion: undefined }
                : m
              )
            );
            isStreamingRef.current = false;
            setIsStreaming(false);
            try { port.disconnect(); } catch { /* ok */ }
            portRef.current = null;
          }
        });

        port.onDisconnect.addListener(() => {
          if (portRef.current !== port) return;
          // Read lastError synchronously — only valid in this callback
          const lastError = chrome.runtime.lastError?.message ?? null;
          if (!completed) {
            updateMessages(prev =>
              prev.map(m => {
                if (m.id !== assistantId || !m.isStreaming) return m;
                if (!m.content && lastError) {
                  return { ...m, role: 'error' as const, content: `Connection error: ${lastError}`, isStreaming: false };
                }
                return { ...m, isStreaming: false };
              })
            );
          }
          isStreamingRef.current = false;
          setIsStreaming(false);
          portRef.current = null;
        });

        port.postMessage({
          type: 'AI_REQUEST',
          conversationId: assistantId,
          prompt: content,
          history,
          agentMode,
          multiTab,
          tabId,
        });
      };

      chrome.tabs.query({ active: true, currentWindow: true })
        .then(([tab]) => openPort(tab?.id ?? null))
        .catch(() => openPort(null));
    },
    [updateMessages, persistToStore]
    // Note: isStreaming state is NOT in deps — we use isStreamingRef for re-entry guard
  );

  const clearMessages = useCallback(() => {
    setMessages([]);
    messagesRef.current = [];
    isStreamingRef.current = false;
    setIsStreaming(false);
    // Do NOT call onChangeRef here — let the caller (handleClear in ChatView)
    // call store.clearMessages() directly to avoid double-clear
  }, []);

  const interruptAgent = useCallback(() => {
    // Use ref for reliable check — not stale closure
    if (portRef.current && isStreamingRef.current) {
      portRef.current.postMessage({ type: 'AGENT_INTERRUPT' });
    }
  }, []); // stable — no deps needed

  const sendGuidance = useCallback((guidance: string) => {
    if (portRef.current && isStreamingRef.current) {
      portRef.current.postMessage({ type: 'AGENT_GUIDANCE', guidance });
      updateMessages(prev => {
        const cleared = prev.map(m => m.agentQuestion ? { ...m, agentQuestion: undefined } : m);
        return [...cleared, { id: uid(), role: 'user' as const, content: guidance, timestamp: Date.now() }];
      });
    }
  }, [updateMessages]); // stable isStreamingRef, no isStreaming dep

  return { messages, isStreaming, sendMessage, clearMessages, loadMessages, interruptAgent, sendGuidance };
}
