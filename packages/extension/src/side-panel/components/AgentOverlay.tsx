import { useState, useEffect, useRef } from 'react';

interface Step {
  tool: string;
  description: string;
  status: 'running' | 'done' | 'error';
  timestamp: number;
}

interface AgentState {
  active: boolean;
  currentStep: string;
  currentTool: string;
  stepIndex: number;
  totalSteps: number;
  history: Step[];
  showLog: boolean;
  currentTabId?: number;
  currentTabTitle?: string;
}

const TOOL_ICONS: Record<string, string> = {
  thinking:     '✦',
  ask_user:     '?',
  observe:      '👁',
  observe_all:  '⊞',
  click:        '↖',
  type:         'T',
  clear_and_type: 'T',
  key_press:    '⌘',
  drag_drop:    '⇄',
  select:       '☑',
  scroll:       '↕',
  hover:        '↗',
  extract:      '⊡',
  get_page_text:'¶',
  find_text:    '🔍',
  screenshot:   '⊞',
  navigate:     '→',
  open_tab:     '+',
  switch_tab:   '⇥',
  close_tab:    '✕',
  list_tabs:    '⊟',
  go_back:      '←',
  go_forward:   '→',
  reload:       '↻',
  wait:         '…',
  remember:     '◆',
  recall:       '◇',
  scroll_to_text: '↕',
  copy_text:    '⊕',
  count_elements: '#',
  check_element: '?',
  dismiss_modal: '✕',
  done:         '✓',
  error:        '⚠',
};

export function AgentOverlay() {
  const [state, setState] = useState<AgentState>({
    active: false, currentStep: '', currentTool: '', stepIndex: 0,
    totalSteps: 0, history: [], showLog: false,
  });
  const clearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const logEndRef     = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (msg: Record<string, unknown>) => {
      if (msg.type !== 'AGENT_UPDATE') return;

      const payload = msg.payload as {
        step: { tool: string; description: string; status: string };
        stepIndex: number;
        totalSteps: number;
        tabId?: number;
        tabTitle?: string;
      };

      const { step, stepIndex, totalSteps, tabId, tabTitle } = payload;
      if (clearTimerRef.current) { clearTimeout(clearTimerRef.current); clearTimerRef.current = null; }

      const isDone = step.tool === 'done' || (step.status === 'done' && stepIndex + 1 >= totalSteps);

      setState(prev => {
        const newHistory = [...prev.history];
        let existing = -1;
        for (let i = newHistory.length - 1; i >= 0; i--) {
          if (newHistory[i].tool === step.tool && newHistory[i].description === step.description) { existing = i; break; }
        }
        const entry: Step = { tool: step.tool, description: step.description, status: step.status as Step['status'], timestamp: Date.now() };
        if (existing >= 0) newHistory[existing] = entry;
        else if (step.tool !== 'thinking') newHistory.push(entry);

        return {
          ...prev,
          active: !isDone,
          currentStep: step.description,
          currentTool: step.tool,
          stepIndex, totalSteps,
          history: newHistory,
          currentTabId: tabId ?? prev.currentTabId,
          currentTabTitle: tabTitle ?? prev.currentTabTitle,
        };
      });

      if (isDone) {
        clearTimerRef.current = setTimeout(() => {
          setState(prev => ({ ...prev, active: false, history: [] }));
        }, 3500);
      }
    };

    chrome.runtime.onMessage.addListener(handler);
    return () => {
      chrome.runtime.onMessage.removeListener(handler);
      if (clearTimerRef.current) clearTimeout(clearTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (state.showLog) logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [state.history, state.showLog]);

  if (!state.active && state.history.length === 0) return null;

  const progress    = state.totalSteps > 0 ? (state.stepIndex / state.totalSteps) * 100 : 0;
  const icon        = TOOL_ICONS[state.currentTool] ?? '•';
  const isFinished  = !state.active;
  const isAskUser   = state.currentTool === 'ask_user';

  return (
    <div
      className={`aw-agent-overlay${isFinished ? ' aw-agent-overlay--done' : ''}${isAskUser ? ' aw-agent-overlay--asking' : ''}`}
      role="status"
      aria-live="polite"
    >
      {/* Progress bar */}
      <div className="aw-agent-overlay__progress-track">
        <div
          className="aw-agent-overlay__progress-fill"
          style={{ width: `${isFinished ? 100 : Math.max(progress, 3)}%` }}
        />
      </div>

      {/* Main row */}
      <div className="aw-agent-overlay__body">
        <div className={`aw-agent-overlay__icon${state.active && !isFinished ? ' aw-agent-overlay__icon--spin' : ''}`}>
          {isFinished ? '✓' : isAskUser ? '?' : icon}
        </div>

        <div className="aw-agent-overlay__text">
          <span className="aw-agent-overlay__step">{state.currentStep || 'Starting…'}</span>
          <div className="aw-agent-overlay__meta">
            {state.currentTabTitle && (
              <span className="aw-agent-overlay__tab-badge">
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <rect x="2" y="4" width="20" height="16" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/><path d="M8 4v6"/>
                </svg>
                {state.currentTabTitle.slice(0, 20)}{state.currentTabTitle.length > 20 ? '…' : ''}
              </span>
            )}
            {state.totalSteps > 0 && (
              <span className="aw-agent-overlay__count">
                {isFinished ? 'Done' : `${state.stepIndex + 1}/${state.totalSteps}`}
              </span>
            )}
          </div>
        </div>

        {state.history.length > 0 && (
          <button
            className="aw-agent-overlay__toggle"
            onClick={() => setState(p => ({ ...p, showLog: !p.showLog }))}
            aria-expanded={state.showLog}
            aria-label={state.showLog ? 'Hide steps' : 'Show steps'}
          >
            <svg
              width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
              style={{ transform: state.showLog ? 'rotate(180deg)' : 'none', transition: 'transform 200ms' }}
              aria-hidden="true"
            >
              <polyline points="6 9 12 15 18 9"/>
            </svg>
          </button>
        )}
      </div>

      {/* Step log */}
      {state.showLog && state.history.length > 0 && (
        <div className="aw-agent-overlay__log" role="list">
          {state.history.map((s, i) => (
            <div key={i} className={`aw-agent-overlay__log-item aw-agent-overlay__log-item--${s.status}`} role="listitem">
              <span className="aw-agent-overlay__log-icon" aria-hidden="true">
                {s.status === 'done' ? '✓' : s.status === 'error' ? '✗' : TOOL_ICONS[s.tool] ?? '•'}
              </span>
              <span className="aw-agent-overlay__log-desc">{s.description}</span>
            </div>
          ))}
          <div ref={logEndRef} />
        </div>
      )}
    </div>
  );
}
