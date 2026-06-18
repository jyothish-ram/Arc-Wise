import { useState, useEffect } from 'react';

interface AgentStep {
  tool: string;
  description: string;
  status: 'pending' | 'running' | 'done' | 'error';
}

interface AgentUpdate {
  type: 'AGENT_UPDATE';
  payload: {
    step: AgentStep;
    stepIndex: number;
    totalSteps: number;
  };
}

/**
 * Displays the current agent tool execution status.
 * Only rendered when the agent is actively executing steps.
 */
export function ToolIndicator() {
  const [currentStep, setCurrentStep] = useState<AgentStep | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [totalSteps, setTotalSteps] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [history, setHistory] = useState<AgentStep[]>([]);

  useEffect(() => {
    const handler = (msg: AgentUpdate) => {
      if (msg.type !== 'AGENT_UPDATE') return;
      const { step, stepIndex: si, totalSteps: total } = msg.payload;
      setCurrentStep(step);
      setStepIndex(si);
      setTotalSteps(total);
      setHistory(prev => {
        const exists = prev.find(s => s.tool === step.tool && s.description === step.description);
        if (exists) {
          return prev.map(s =>
            s.tool === step.tool && s.description === step.description ? step : s
          );
        }
        return [...prev, step];
      });

      // Clear when all steps done
      if (step.status === 'done' && si + 1 >= total) {
        setTimeout(() => {
          setCurrentStep(null);
          setHistory([]);
        }, 2000);
      }
    };

    chrome.runtime.onMessage.addListener(handler);
    return () => chrome.runtime.onMessage.removeListener(handler);
  }, []);

  if (!currentStep) return null;

  const TOOL_ICONS: Record<string, string> = {
    click: '🖱️',
    type: '⌨️',
    scroll: '📜',
    extract: '📋',
    navigate: '🧭',
    screenshot: '📸',
    wait: '⏳',
    ask_user: '❓',
    select: '✅',
    hover: '👆',
  };

  return (
    <div className="aw-tool-indicator aw-glass aw-animate-slide-up" role="status" aria-live="polite">
      <button
        className="aw-tool-indicator__header"
        onClick={() => setExpanded(v => !v)}
        aria-expanded={expanded}
        aria-label="Agent execution progress"
      >
        <span className="aw-tool-indicator__spinner aw-spinner--sm" aria-hidden="true" />
        <span className="aw-tool-indicator__tool-icon" aria-hidden="true">
          {TOOL_ICONS[currentStep.tool] ?? '🔧'}
        </span>
        <span className="aw-tool-indicator__desc">{currentStep.description}</span>
        <span className="aw-tool-indicator__progress" aria-label={`Step ${stepIndex + 1} of ${totalSteps}`}>
          {stepIndex + 1}/{totalSteps}
        </span>
        <svg
          className={`aw-tool-indicator__chevron${expanded ? ' aw-tool-indicator__chevron--open' : ''}`}
          width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"
          aria-hidden="true"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {/* Execution log */}
      {expanded && history.length > 0 && (
        <ol className="aw-tool-indicator__log" aria-label="Agent execution log">
          {history.map((step, i) => (
            <li
              key={`${step.tool}-${i}`}
              className={`aw-tool-indicator__log-item aw-tool-indicator__log-item--${step.status}`}
            >
              <span className="aw-tool-indicator__log-icon" aria-hidden="true">
                {step.status === 'done' ? '✓' : step.status === 'error' ? '✗' : step.status === 'running' ? '▶' : '○'}
              </span>
              <span className="aw-tool-indicator__log-desc">{step.description}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
