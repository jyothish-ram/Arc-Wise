/**
 * Arc-Wise Agent Orchestrator
 *
 * Multi-tab capable agent with shared state across all tabs.
 * Architecture: Planner → Navigator loop with full tool suite.
 *
 * Shared state model:
 *   - All tabs share one AgentState stored in chrome.storage.session
 *   - targetTabId switches dynamically via switch_tab / open_tab tools
 *   - Content scripts on every injected tab receive AGENT_START/STOP
 *   - Side panel always reflects the current active task regardless of tab
 */

import type { ProviderConfig, ProviderId } from '../types';
import type { AIOrchestrator } from './ai-orchestrator';
import type { TabManager } from './tab-manager';

// ── Types ──────────────────────────────────────────────────────────────────────

type MsgRole = 'system' | 'user' | 'assistant';

interface AgentMsg {
  role: MsgRole;
  content: string;
}

interface ToolCallResult {
  name: string;
  args: Record<string, unknown>;
}

interface ActiveTask {
  abort: boolean;
  guidance: string[];
  answerResolve: ((answer: string) => void) | null;
}

// ── Shared agent state (persisted to session storage for SW restart resilience) ──

interface AgentState {
  conversationId: string;
  taskPrompt: string;
  targetTabId: number | null;
  openedTabIds: number[];   // tabs opened by agent during this task
  navStep: number;
}

const SESSION_KEY = 'aw_agent_state';

async function saveState(state: AgentState): Promise<void> {
  try {
    await chrome.storage.session.set({ [SESSION_KEY]: state });
  } catch { /* session storage may not be available in all contexts */ }
}

async function clearState(): Promise<void> {
  try { await chrome.storage.session.remove(SESSION_KEY); } catch { /* ignore */ }
}

// ── Tool definitions ───────────────────────────────────────────────────────────

const NAVIGATOR_TOOLS = [
  // ── Clarification ──────────────────────────────────────────────────────────
  { type: 'function', function: { name: 'ask_user',
    description: `REQUIRED when any of these are true:
1. The task is ambiguous — multiple valid interpretations (e.g. "send an email" → to whom?)
2. You need a value not on the page (email address, password, search query, amount, preference)
3. The action is irreversible (delete, purchase, submit a form, send a message)
4. You cannot find the target element after observe_all() + scrolling

Always provide options[] when there are 2–5 natural choices. The user will see buttons for each option plus a free-text input.

EXAMPLES that require ask_user:
- "compose an email" → ask: "Who should I send it to? What's the subject?"
- "search for something" → ask: "What should I search for?"
- "fill in the form" → ask: "What details should I fill in?"
- "delete this item" → ask: "Are you sure you want to delete this?" with options: ["Yes, delete it", "Cancel"]
- Task is vague → ask for clarification before starting`,
    parameters: { type: 'object', properties: {
      question: { type: 'string', description: 'A clear, specific question for the user. One question at a time.' },
      options:  { type: 'array', items: { type: 'string' }, description: 'Quick-reply buttons (2–5 options). Always include if there are natural choices. Example: ["Yes", "No"] or ["Gmail", "Outlook", "Other"]' },
    }, required: ['question'] } } },

  // ── Observation ────────────────────────────────────────────────────────────
  { type: 'function', function: { name: 'observe',
    description: 'Snapshot all interactive elements CURRENTLY VISIBLE in the viewport. Call before every click/type/hover. Indices are only valid until the next observe().',
    parameters: { type: 'object', properties: {}, required: [] } } },

  { type: 'function', function: { name: 'observe_all',
    description: 'Full page map grouped by landmark section. Elements marked ~ are off-screen. Use when you need to locate something not visible in the current viewport.',
    parameters: { type: 'object', properties: {}, required: [] } } },

  // ── Click / Type / Form ────────────────────────────────────────────────────
  { type: 'function', function: { name: 'click',
    description: 'Click an element by its numeric index from the most recent observe(). Never guess indices.',
    parameters: { type: 'object', properties: {
      index:  { type: 'integer', description: 'Index from the most recent observe()' },
      intent: { type: 'string',  description: 'Why you are clicking this element' },
    }, required: ['index', 'intent'] } } },

  { type: 'function', function: { name: 'type',
    description: 'Type text into an input field by its observe() index. Use pressEnter:true to submit.',
    parameters: { type: 'object', properties: {
      index:      { type: 'integer' },
      text:       { type: 'string' },
      pressEnter: { type: 'boolean', description: 'Press Enter after typing' },
      intent:     { type: 'string' },
    }, required: ['index', 'text', 'intent'] } } },

  { type: 'function', function: { name: 'select',
    description: 'Choose an option from a <select> dropdown by its observe() index.',
    parameters: { type: 'object', properties: {
      index:  { type: 'integer' },
      value:  { type: 'string', description: 'Option text or value' },
      intent: { type: 'string' },
    }, required: ['index', 'value', 'intent'] } } },

  { type: 'function', function: { name: 'hover',
    description: 'Hover to reveal dropdown menus or tooltips. Always call observe() after to see newly revealed elements.',
    parameters: { type: 'object', properties: {
      index:  { type: 'integer' },
      intent: { type: 'string' },
    }, required: ['index', 'intent'] } } },

  { type: 'function', function: { name: 'clear_and_type',
    description: 'Clear an input field completely and type new text. Useful for replacing existing values.',
    parameters: { type: 'object', properties: {
      index:      { type: 'integer' },
      text:       { type: 'string' },
      pressEnter: { type: 'boolean' },
      intent:     { type: 'string' },
    }, required: ['index', 'text', 'intent'] } } },

  { type: 'function', function: { name: 'key_press',
    description: 'Press a keyboard shortcut or special key (e.g. Escape, Tab, Enter, ArrowDown, Ctrl+A, Ctrl+C).',
    parameters: { type: 'object', properties: {
      key:     { type: 'string', description: 'Key name: "Escape", "Tab", "Enter", "ArrowDown", "Ctrl+A", "Ctrl+C", etc.' },
      index:   { type: 'integer', description: 'Element index to focus before pressing. Omit to press on the focused element.' },
      intent:  { type: 'string' },
    }, required: ['key', 'intent'] } } },

  { type: 'function', function: { name: 'drag_drop',
    description: 'Drag from one element to another (for sortable lists, file drops, kanban boards).',
    parameters: { type: 'object', properties: {
      sourceIndex: { type: 'integer', description: 'Index of element to drag' },
      targetIndex: { type: 'integer', description: 'Index of element to drop onto' },
      intent:      { type: 'string' },
    }, required: ['sourceIndex', 'targetIndex', 'intent'] } } },

  // ── Scroll ─────────────────────────────────────────────────────────────────
  { type: 'function', function: { name: 'scroll',
    description: 'Scroll the viewport. After scrolling call observe() to get updated visible elements.',
    parameters: { type: 'object', properties: {
      direction: { type: 'string', enum: ['down', 'up', 'top', 'bottom'] },
      amount:    { type: 'integer', description: 'Pixels to scroll (default 600)' },
    }, required: ['direction'] } } },

  // ── Navigation / Tabs ──────────────────────────────────────────────────────
  { type: 'function', function: { name: 'navigate',
    description: 'Navigate the current tab to a URL. Call observe() after.',
    parameters: { type: 'object', properties: {
      url: { type: 'string' },
    }, required: ['url'] } } },

  { type: 'function', function: { name: 'open_tab',
    description: 'Open a URL in a NEW tab and switch focus to it. Use when you need to open something without losing the current page.',
    parameters: { type: 'object', properties: {
      url: { type: 'string' },
    }, required: ['url'] } } },

  { type: 'function', function: { name: 'switch_tab',
    description: 'Switch the agent focus to a different open tab by its tab ID. Use list_tabs first to discover available tabs.',
    parameters: { type: 'object', properties: {
      tabId:  { type: 'integer', description: 'Tab ID from list_tabs' },
      intent: { type: 'string' },
    }, required: ['tabId', 'intent'] } } },

  { type: 'function', function: { name: 'close_tab',
    description: 'Close a specific tab by its ID. Only close tabs that the agent itself opened.',
    parameters: { type: 'object', properties: {
      tabId: { type: 'integer' },
    }, required: ['tabId'] } } },

  { type: 'function', function: { name: 'list_tabs',
    description: 'List all currently open tabs with their IDs, titles, and URLs. Use to plan multi-tab workflows.',
    parameters: { type: 'object', properties: {}, required: [] } } },

  { type: 'function', function: { name: 'go_back',    description: 'Navigate back in history.',    parameters: { type: 'object', properties: {}, required: [] } } },
  { type: 'function', function: { name: 'go_forward', description: 'Navigate forward in history.', parameters: { type: 'object', properties: {}, required: [] } } },
  { type: 'function', function: { name: 'reload',     description: 'Reload the current page.',     parameters: { type: 'object', properties: {}, required: [] } } },

  // ── Reading / Extraction ───────────────────────────────────────────────────
  { type: 'function', function: { name: 'extract',
    description: 'Read text or an attribute from a specific element (by index) or extract the entire readable page text.',
    parameters: { type: 'object', properties: {
      index:     { type: 'integer', description: 'Element index. Omit to extract full page.' },
      attribute: { type: 'string',  description: 'HTML attribute to read (e.g. "href", "src", "value"). Omit for text content.' },
    }, required: [] } } },

  { type: 'function', function: { name: 'get_page_text',
    description: 'Get the full readable text content of the current page (strips nav/scripts). Best for reading articles, search results, or data.',
    parameters: { type: 'object', properties: {}, required: [] } } },

  { type: 'function', function: { name: 'screenshot',
    description: 'Capture a screenshot of the current tab. Returns a description of what is visible. Use to verify visual state or understand layout.',
    parameters: { type: 'object', properties: {}, required: [] } } },

  { type: 'function', function: { name: 'find_text',
    description: 'Search the current page for specific text and return its context. Useful for finding data without having to scroll the whole page.',
    parameters: { type: 'object', properties: {
      query: { type: 'string', description: 'Text to search for on the page' },
    }, required: ['query'] } } },

  // ── Wait ───────────────────────────────────────────────────────────────────
  { type: 'function', function: { name: 'wait',
    description: 'Wait for a page load, animation, or element to appear.',
    parameters: { type: 'object', properties: {
      timeout: { type: 'integer', description: 'Milliseconds to wait (max 8000)' },
      index:   { type: 'integer', description: 'Wait for this element to appear (by index from last observe).' },
    }, required: [] } } },

  // ── Memory / Notes ─────────────────────────────────────────────────────────
  { type: 'function', function: { name: 'remember',
    description: 'Store a key piece of information to use later in this task (e.g. an extracted value, a URL, an ID). Persists across tab switches.',
    parameters: { type: 'object', properties: {
      key:   { type: 'string', description: 'Short label for this memory (e.g. "order_id", "email")' },
      value: { type: 'string', description: 'The value to remember' },
    }, required: ['key', 'value'] } } },

  { type: 'function', function: { name: 'recall',
    description: 'Retrieve a value previously stored with remember().',
    parameters: { type: 'object', properties: {
      key: { type: 'string', description: 'The key used in remember()' },
    }, required: ['key'] } } },

  // ── Completion ─────────────────────────────────────────────────────────────
  { type: 'function', function: { name: 'done',
    description: 'Signal that the current sub-task step is complete. The Planner will decide if the overall task is finished.',
    parameters: { type: 'object', properties: {
      summary: { type: 'string', description: 'What was accomplished' },
    }, required: ['summary'] } } },
];

// ── Text-mode prompt factory (for models without native tool calling) ─────────

function buildTextModePrompt(multiTab: boolean): string {
  const tabTools = multiTab ? `
open_tab(url)
switch_tab(tabId, intent)           — use list_tabs first
close_tab(tabId)
list_tabs()` : '';

  return `You are the Navigator agent. Execute ONE browser action per step.

observe() returns only VISIBLE viewport elements. Indices reset after every page change or scroll.
Elements with ~ prefix are off-screen — scroll toward them then observe() again.

Output: brief reasoning, then ONE JSON line:
{"tool": "name", "args": {"index": 3, "intent": "why"}}

TOOLS:
ask_user(question, options?)        — REQUIRED when task needs missing info or confirmation
observe()                           — viewport elements; call before EVERY action
observe_all()                       — full page map by section
click(index, intent)
type(index, text, intent, pressEnter?)
select(index, value, intent)
hover(index, intent)                — call observe() after
clear_and_type(index, text, intent, pressEnter?)
key_press(key, intent, index?)      — Escape / Tab / Enter / ArrowDown / Ctrl+A etc.
drag_drop(sourceIndex, targetIndex, intent)
scroll(direction, amount?)
navigate(url)${tabTools}
go_back() | go_forward() | reload()
extract(index?, attribute?)
get_page_text()
screenshot()
find_text(query)
wait(timeout?, index?)
remember(key, value)
recall(key)
done(summary)

RULES:
1. FIRST: if the task is ambiguous OR needs info you don't have, call ask_user() BEFORE observe()
2. observe() before EVERY click/type/hover/select — indices reset on any DOM change
3. If target not visible: observe_all() → scroll → observe()
4. ONE tool per response
5. ask_user() for: missing values, destructive actions, ambiguous tasks, multiple valid paths
6. Always include options[] in ask_user when there are 2–5 natural choices`;
}

// buildTextModePrompt is used inline in executeTask — no module-level const needed

// ── Planner prompt ────────────────────────────────────────────────────────────

const PLANNER_PROMPT = `You are the Planner agent. Evaluate if the overall multi-tab task is complete.

Respond ONLY with this exact JSON:
{
  "evaluation": "What happened in the last step? Did it succeed?",
  "memory": "Key facts: what has been done, what was found, which tabs are open",
  "next_steps": "What remains (empty string if done)",
  "done": true or false,
  "done_reason": "Why done=true (success or impossible reason)"
}

Consider: tabs may have been opened, switched, or closed. Task may span multiple tabs.
Set done=true ONLY when the original task is fully accomplished or provably impossible.`;

// ── Message normalisation ─────────────────────────────────────────────────────

function normalise(msgs: AgentMsg[]): AgentMsg[] {
  const out: AgentMsg[] = [];
  for (const m of msgs) {
    if (m.role === 'system') { out.push(m); continue; }
    const prev = out[out.length - 1];
    if (prev && prev.role !== 'system' && prev.role === m.role) {
      prev.content += '\n\n' + m.content;
    } else {
      out.push({ ...m });
    }
  }
  return out;
}

// ── Orchestrator ──────────────────────────────────────────────────────────────

export class AgentOrchestrator {
  private activeTasks = new Map<string, ActiveTask>();
  // memory is now per-task (moved inside executeTask) — no class-level shared state

  constructor(_aiOrch: AIOrchestrator, _tabManager: TabManager) {}

  public abortTask(conversationId: string) {
    const task = this.activeTasks.get(conversationId);
    if (!task) return;
    task.abort = true;
    // Resolve any pending ask_user promise so the loop can exit cleanly
    task.answerResolve?.('[interrupted]');
    task.answerResolve = null;
  }

  public addGuidance(conversationId: string, guidance: string) {
    const task = this.activeTasks.get(conversationId);
    if (!task) return;
    if (task.answerResolve) {
      task.answerResolve(guidance);
      task.answerResolve = null;
    } else {
      task.guidance.push(guidance);
    }
  }

  async executeTask(prompt: string, port: chrome.runtime.Port, multiTab = false): Promise<void> {
    const MAX_NAV_STEPS   = 30;
    const MAX_PLANNER_RUNS = 8;
    const PLAN_EVERY      = 5;
    const MAX_HISTORY     = 20;

    const conversationId = port.name;
    this.activeTasks.set(conversationId, { abort: false, guidance: [], answerResolve: null });

    // Per-task memory — isolated from concurrent tasks (fixes shared-state bug)
    const taskMemory = new Map<string, string>();

    // Resolve any pending answerResolve when the port disconnects (side panel closed)
    port.onDisconnect.addListener(() => {
      const t = this.activeTasks.get(conversationId);
      if (t) {
        t.abort = true;
        t.answerResolve?.('[interrupted]');
        t.answerResolve = null;
      }
    });

    // Tracks every tab the agent is operating on (for AGENT_START/STOP)
    const managedTabs = new Set<number>();
    let targetTabId: number | null = null;

    const startAgentOnTab = async (tabId: number) => {
      if (managedTabs.has(tabId)) return;
      managedTabs.add(tabId);
      try { await chrome.tabs.sendMessage(tabId, { type: 'AGENT_START' }); } catch { /* ignore */ }
    };

    const stopAllTabs = async () => {
      for (const tabId of managedTabs) {
        try { await chrome.tabs.sendMessage(tabId, { type: 'AGENT_STOP' }); } catch { /* ignore */ }
      }
      managedTabs.clear();
    };

    try {
      const config = await this.loadProvider();
      if (!config) { this.sendError(port, 'No AI provider configured. Add an API key in Settings.'); return; }

      const { settings = {} } = await chrome.storage.local.get('settings');
      const modelRouting = (settings as Record<string, unknown>).modelRouting as Record<string, { providerId?: string; modelId?: string }> | undefined;
      const agentRoute   = modelRouting?.['agent'];
      const defaultRoute = modelRouting?.['default'];
      if (agentRoute?.providerId === config.id && agentRoute?.modelId) this.resolvedModel = agentRoute.modelId;
      else if (defaultRoute?.providerId === config.id && defaultRoute?.modelId) this.resolvedModel = defaultRoute.modelId;
      else this.resolvedModel = null;

      const endpoint = this.getEndpoint(config);
      if (!endpoint) { this.sendError(port, `Provider "${config.id}" not supported.`); return; }

      // ── Initial setup ──────────────────────────────────────────────────────
      this.broadcastUpdate('observe', 'Reading page…', 'running', 0, MAX_NAV_STEPS);

      const [tabId] = await this.getActiveTabId();
      targetTabId = tabId ?? null;
      if (targetTabId) await startAgentOnTab(targetTabId);

      const initialSnap = await this.observeTab(targetTabId);
      const initialCtx  = await this.getPageContext(targetTabId);
      const pageHeader  = this.buildPageHeader(initialCtx);

      await saveState({ conversationId, taskPrompt: prompt, targetTabId, openedTabIds: [], navStep: 0 });

      this.broadcastUpdate('observe', 'Starting', 'done', 0, MAX_NAV_STEPS);
      safePost(port, { type: 'AI_RESPONSE_CHUNK', chunk: '' });

      // Use dynamic text prompt that respects multiTab flag (fixes tool/prompt mismatch)
      const sysPrompt = endpoint.supportsTools ? this.nativeToolsSys(multiTab) : buildTextModePrompt(multiTab);
      // Filter tool list based on whether multi-tab mode is enabled
      const activeTools = multiTab
        ? NAVIGATOR_TOOLS
        : NAVIGATOR_TOOLS.filter(t => !['switch_tab','close_tab','list_tabs','open_tab'].includes(t.function.name));

      // Check if task is likely ambiguous — needs info the page can't provide
      const ambiguousHint = isAmbiguousTask(prompt)
        ? '\n\n⚠️ This task appears to need specific information from the user. Call ask_user() BEFORE observe() to collect what you need.'
        : '';

      const navMsgs: AgentMsg[] = normalise([
        { role: 'system', content: sysPrompt },
        { role: 'user', content: `Task: ${prompt}\n\n${pageHeader}${ambiguousHint}\n\nInitial viewport elements:\n${initialSnap}` },
      ]);

      let navStep           = 0;
      let plannerRuns       = 0;
      let consecutiveFails  = 0;
      let lastFailTool      = '';       // tracks the failing tool for self-correction
      let fullResponse      = '';

      // ── Main loop ──────────────────────────────────────────────────────────
      while (navStep < MAX_NAV_STEPS && plannerRuns < MAX_PLANNER_RUNS) {
        const taskState = this.activeTasks.get(conversationId);
        if (taskState?.abort) {
          safePost(port, { type: 'AI_RESPONSE_CHUNK', chunk: `\n\n🛑 **Agent Interrupted**` });
          this.broadcastUpdate('error', 'Interrupted', 'error', navStep, MAX_NAV_STEPS);
          break;
        }

        if (taskState?.guidance?.length) {
          const msgs = taskState.guidance.splice(0, taskState.guidance.length);
          for (const msg of msgs) navMsgs.push({ role: 'user', content: `[User Guidance]: ${msg}` });
        }

        // Message windowing — keep system + first user + last N turns
        if (navMsgs.length > MAX_HISTORY) {
          const sys   = navMsgs.filter(m => m.role === 'system');
          const first = navMsgs.find(m => m.role === 'user');
          const tail  = navMsgs.filter(m => m.role !== 'system').slice(-(MAX_HISTORY - 2));
          navMsgs.length = 0;
          navMsgs.push(...sys, ...(first && !tail.includes(first) ? [first] : []), ...tail);
        }

        chrome.runtime.getPlatformInfo().catch(() => {});
        // Resolve current tab title for the overlay
        const currentTabInfo = targetTabId ? await chrome.tabs.get(targetTabId).catch(() => null) : null;
        const currentTabTitle = currentTabInfo?.title ?? undefined;
        this.broadcastUpdate('thinking', `Step ${navStep + 1}`, 'running', navStep, MAX_NAV_STEPS, targetTabId, currentTabTitle);
        await saveState({ conversationId, taskPrompt: prompt, targetTabId, openedTabIds: [...managedTabs], navStep });

        // ── AI call ────────────────────────────────────────────────────────
        let toolCall: ToolCallResult | null = null;
        let aiText = '';

        try {
          const msgs = normalise(navMsgs);
          if (endpoint.supportsTools) {
            const r = await this.callWithTools(endpoint, config, msgs, activeTools);
            aiText   = r.text;
            toolCall = r.toolCall;
          } else {
            aiText   = await this.callSilent(endpoint, config, msgs);
            toolCall = parseTextToolCall(aiText);
          }
        } catch (err) {
          const raw     = err instanceof Error ? err.message : String(err);
          const friendly = humanizeAPIError(raw);
          this.broadcastUpdate('error', friendly.slice(0, 80), 'error', navStep, MAX_NAV_STEPS);
          safePost(port, { type: 'AI_RESPONSE_CHUNK', chunk: `\n\n❌ ${friendly}` });
          fullResponse += `\n\n❌ ${friendly}`;
          break;
        }

        // Stream reasoning text to user
        const reasoning = extractReasoning(aiText);
        if (reasoning) {
          safePost(port, { type: 'AI_RESPONSE_CHUNK', chunk: (navStep === 0 ? '' : '\n\n') + reasoning });
          fullResponse += (navStep === 0 ? '' : '\n\n') + reasoning;
        }

        if (toolCall) {
          const actionLabel = describeCall(toolCall.name, toolCall.args);
          const actionStr   = `\n\n:::action\n${actionLabel}\n:::`;
          safePost(port, { type: 'AI_RESPONSE_CHUNK', chunk: actionStr });
          fullResponse += actionStr;
        }

        navMsgs.push({ role: 'assistant', content: aiText || '…' });
        if (!toolCall) break;

        // ── Planner trigger ────────────────────────────────────────────────
        const navDone = toolCall.name === 'done';
        if (navDone || (navStep + 1) % PLAN_EVERY === 0) {
          const stepSummary = navDone ? String(toolCall.args.summary ?? '') : `Completed ${navStep + 1} steps.`;
          this.broadcastUpdate('thinking', 'Planner evaluating…', 'running', navStep, MAX_NAV_STEPS);

          const planResult = await this.runPlanner(endpoint, config, prompt, stepSummary, fullResponse);
          plannerRuns++;

          if (planResult.done) {
            const doneText = `\n\n✅ **Done:** ${planResult.done_reason || stepSummary}`;
            safePost(port, { type: 'AI_RESPONSE_CHUNK', chunk: doneText });
            fullResponse += doneText;
            this.broadcastUpdate('done', planResult.done_reason?.slice(0, 80) || 'Complete', 'done', navStep, MAX_NAV_STEPS);
            break;
          }

          if (planResult.next_steps) {
            const planStr = `\n\n:::plan\n**Evaluation:** ${planResult.evaluation}\n**Memory:** ${planResult.memory}\n**Next:** ${planResult.next_steps}\n:::`;
            safePost(port, { type: 'AI_RESPONSE_CHUNK', chunk: planStr });
            fullResponse += planStr;
            navMsgs.push({ role: 'user', content: `Planner: ${planResult.evaluation}\nMemory: ${planResult.memory}\nContinue: ${planResult.next_steps}` });
          }

          // Always exit the planner block when navigator called done()
          // regardless of whether planner agrees — prevents falling through
          // into tool execution with a stale 'done' toolCall.
          if (navDone) { navStep++; continue; }
        }

        // ── ask_user ───────────────────────────────────────────────────────
        if (toolCall.name === 'ask_user') {
          const question = String(toolCall.args.question ?? '');
          const options  = Array.isArray(toolCall.args.options) ? toolCall.args.options as string[] : [];
          this.broadcastUpdate('ask_user', 'Waiting for answer…', 'running', navStep, MAX_NAV_STEPS);
          safePost(port, { type: 'AGENT_QUESTION', question, options });

          const answer = await new Promise<string>(resolve => {
            const task = this.activeTasks.get(conversationId);
            if (!task) { resolve('[no task]'); return; }
            // Fix: check abort flag before setting resolver to avoid race condition
            if (task.abort) { resolve('[interrupted]'); return; }
            task.answerResolve = resolve;
          });

          if (answer === '[interrupted]') break;
          this.broadcastUpdate('ask_user', 'Got answer', 'done', navStep, MAX_NAV_STEPS);
          navMsgs.push({ role: 'user', content: `Q: "${question}"\nA: ${answer}` });
          navStep++;
          continue;
        }

        // ── remember / recall — use per-task memory (not shared class state) ──
        if (toolCall.name === 'remember') {
          const k = String(toolCall.args.key ?? '');
          const v = String(toolCall.args.value ?? '');
          if (!k) {
            navMsgs.push({ role: 'user', content: `remember ✗: key cannot be empty` });
            navStep++; continue;
          }
          taskMemory.set(k, v);
          navMsgs.push({ role: 'user', content: `remember ✓: stored "${k}" = "${v}"` });
          navStep++;
          continue;
        }

        if (toolCall.name === 'recall') {
          const k   = String(toolCall.args.key ?? '');
          const val = taskMemory.get(k);
          navMsgs.push({ role: 'user', content: val !== undefined ? `recall ✓: "${k}" = "${val}"` : `recall: key "${k}" not found. Available: ${[...taskMemory.keys()].join(', ') || 'none'}` });
          navStep++;
          continue;
        }

        // ── Execute tool ───────────────────────────────────────────────────
        const label = describeCall(toolCall.name, toolCall.args);
        this.broadcastUpdate(toolCall.name, label, 'running', navStep, MAX_NAV_STEPS);

        // Handle tab-switching tools that change targetTabId
        if (toolCall.name === 'switch_tab') {
          const newTabId = Number(toolCall.args.tabId);
          if (!isNaN(newTabId)) {
            await startAgentOnTab(newTabId);
            targetTabId = newTabId;
            try { await chrome.tabs.update(newTabId, { active: true }); } catch { /* ignore */ }
            await sleep(300);
            const ctx  = await this.getPageContext(targetTabId);
            const snap = await this.observeTab(targetTabId);
            const hdr  = this.buildPageHeader(ctx);
            this.broadcastUpdate('switch_tab', `Switched to tab ${newTabId}`, 'done', navStep, MAX_NAV_STEPS);
            navMsgs.push({ role: 'user', content: `switch_tab ✓ — now on tab ${newTabId}\n\n${hdr}\n\nViewport elements:\n${snap}` });
            navStep++;
            continue;
          }
          navMsgs.push({ role: 'user', content: `switch_tab ✗: invalid tabId` });
          navStep++;
          continue;
        }

        let result: unknown;
        let success = true;

        result  = await this.executeTool(toolCall, targetTabId, managedTabs, startAgentOnTab);
        success = (result as { success?: boolean })?.success !== false;

        // If open_tab succeeded, track the new tab as targetTabId
        if (toolCall.name === 'open_tab' && success) {
          const newId = (result as { newTabId?: number }).newTabId;
          if (newId) {
            targetTabId = newId;
            await startAgentOnTab(newId);
          }
        }

        this.broadcastUpdate(toolCall.name, label, success ? 'done' : 'error', navStep, MAX_NAV_STEPS);

        if (!success) {
          consecutiveFails++;
          lastFailTool = toolCall.name;  // track which tool is failing
          const errMsg       = (result as { error?: string }).error ?? 'Unknown error';
          const recoveryData = (result as { data?: string }).data;
          const shortErr     = errMsg.split('\n')[0].slice(0, 100);

          safePost(port, { type: 'AI_RESPONSE_CHUNK', chunk: `\n:::action\n⚠️ ${label} — ${shortErr}\n:::` });
          fullResponse += `\n⚠️ ${label}: ${shortErr}`;

          // Self-correct after 2 consecutive failures of the SAME tool
          if (consecutiveFails >= 2 && lastFailTool === toolCall.name) {
            this.broadcastUpdate('observe', 'Self-correcting…', 'running', navStep, MAX_NAV_STEPS);
            const freshSnap = await this.observeTab(targetTabId);
            const freshCtx  = await this.getPageContext(targetTabId);
            const freshHdr  = this.buildPageHeader(freshCtx);
            navMsgs.push({ role: 'user', content:
              `"${toolCall.name}" failed ${consecutiveFails}× in a row: ${errMsg}\n\n${freshHdr}\n\nCurrent viewport:\n${freshSnap}\n\nTry a different approach, or call done() if impossible.`
            });
            consecutiveFails = 0;
            lastFailTool = '';
            navStep++;
            continue;
          }

          navMsgs.push({ role: 'user', content: recoveryData
            ? `${toolCall.name} ✗: ${errMsg}\n\nCurrent viewport:\n${recoveryData}`
            : `${toolCall.name} ✗: ${errMsg}` });
          navStep++;
          continue;
        }

        consecutiveFails = 0;
        lastFailTool = '';

        // ── Post-action auto-observe ───────────────────────────────────────
        const needsPageObs = ['click','navigate','open_tab','go_back','go_forward','reload','type','select','hover','clear_and_type','key_press','drag_drop'].includes(toolCall.name);
        const needsScrollObs = toolCall.name === 'scroll';

        if (needsPageObs) {
          const delay = ['navigate','reload','open_tab','go_back','go_forward'].includes(toolCall.name) ? 2500 : 700;
          this.broadcastUpdate('observe', 'Reading updated page…', 'running', navStep, MAX_NAV_STEPS);
          await sleep(delay);
          const newCtx  = await this.getPageContext(targetTabId);
          const newSnap = await this.observeTab(targetTabId);
          const newHdr  = this.buildPageHeader(newCtx);
          this.broadcastUpdate('observe', 'Done', 'done', navStep, MAX_NAV_STEPS);
          const data = (result as { data?: unknown })?.data;
          navMsgs.push({ role: 'user', content:
            `${toolCall.name} ✓${data ? `: ${String(data).slice(0, 100)}` : ''}\n\n${newHdr}\n\nFresh viewport (indices reset):\n${newSnap}`
          });
        } else if (needsScrollObs) {
          await sleep(400);
          const snap = await this.observeTab(targetTabId);
          navMsgs.push({ role: 'user', content: `scroll ✓\n\nFresh viewport after scroll:\n${snap}` });
        } else if (toolCall.name === 'observe' || toolCall.name === 'observe_all') {
          navMsgs.push({ role: 'user', content: (result as { data?: string }).data ?? 'No elements found.' });
        } else {
          const data = (result as { data?: unknown })?.data;
          navMsgs.push({ role: 'user', content:
            `${toolCall.name} ✓${data ? `: ${String(data).slice(0, 400)}` : ''}`
          });
        }

        navStep++;
      }

      this.broadcastUpdate('done', 'Finished', 'done', navStep, MAX_NAV_STEPS);
      safePost(port, { type: 'AI_RESPONSE_DONE', conversationId, fullResponse });

    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.sendError(port, msg);
    } finally {
      this.activeTasks.delete(conversationId);
      await stopAllTabs();
      await clearState();
    }
  }

  // ── Planner ───────────────────────────────────────────────────────────────

  private async runPlanner(
    endpoint: ReturnType<typeof this.getEndpoint>,
    _config: ProviderConfig,
    originalTask: string,
    lastStepSummary: string,
    agentLog: string,
  ): Promise<{ done: boolean; done_reason: string; next_steps: string; evaluation: string; memory: string }> {
    const defaultResult = { done: false, done_reason: '', next_steps: '', evaluation: '', memory: '' };
    if (!endpoint) return defaultResult;

    const plannerMsgs: AgentMsg[] = [
      { role: 'system', content: PLANNER_PROMPT },
      { role: 'user', content:
        `Original task: ${originalTask}\n\nAgent log:\n${agentLog.slice(-3000)}\n\nLast step: ${lastStepSummary}\n\nIs the overall task complete?`
      },
    ];

    try {
      const text = await this.callSilent(endpoint, _config, plannerMsgs);
      const json = extractJSON(text);
      if (json) {
        return {
          done:       json.done === true,
          done_reason: String(json.done_reason ?? ''),
          next_steps:  String(json.next_steps  ?? ''),
          evaluation:  String(json.evaluation  ?? ''),
          memory:      String(json.memory      ?? ''),
        };
      }
    } catch { /* fall through */ }
    return defaultResult;
  }

  // ── Tool execution ────────────────────────────────────────────────────────

  private async executeTool(
    toolCall: ToolCallResult,
    tabId: number | null,
    managedTabs: Set<number>,
    _startAgentOnTab: (id: number) => Promise<void>,
  ): Promise<unknown> {
    const { name, args } = toolCall;

    switch (name) {
      // Navigation — all wrapped with try/catch so failures are recoverable tool errors
      case 'navigate': {
        if (!tabId) return { success: false, error: 'No active tab' };
        const url = String(args.url ?? '');
        if (!url || url === 'undefined') return { success: false, error: 'navigate requires a valid URL' };
        try {
          await chrome.tabs.update(tabId, { url });
          return { success: true };
        } catch (e) {
          return { success: false, error: `navigate failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case 'open_tab': {
        const url = String(args.url ?? '');
        if (!url || url === 'undefined') return { success: false, error: 'open_tab requires a valid URL' };
        try {
          const t = await chrome.tabs.create({ url, active: true });
          return { success: true, newTabId: t.id };
        } catch (e) {
          return { success: false, error: `open_tab failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case 'close_tab': {
        const closeId = Number(args.tabId);
        if (isNaN(closeId)) return { success: false, error: 'close_tab requires a numeric tabId' };
        try {
          await chrome.tabs.remove(closeId);
          managedTabs.delete(closeId);
          return { success: true };
        } catch (e) {
          return { success: false, error: `close_tab failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case 'list_tabs': {
        try {
          const tabs = await chrome.tabs.query({});
          const list = tabs
            .filter(t => t.id && !t.url?.startsWith('chrome://') && !t.url?.startsWith('chrome-extension://'))
            .map(t => `[Tab ${t.id}] ${t.title ?? 'Untitled'} — ${t.url ?? ''}${t.active ? ' (ACTIVE)' : ''}`)
            .join('\n');
          return { success: true, data: list || 'No tabs found.' };
        } catch (e) {
          return { success: false, error: `list_tabs failed: ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      case 'go_back': {
        if (!tabId) return { success: false, error: 'No active tab' };
        try { await chrome.tabs.goBack(tabId); return { success: true }; }
        catch (e) { return { success: false, error: `go_back failed: ${e instanceof Error ? e.message : String(e)}` }; }
      }
      case 'go_forward': {
        if (!tabId) return { success: false, error: 'No active tab' };
        try { await chrome.tabs.goForward(tabId); return { success: true }; }
        catch (e) { return { success: false, error: `go_forward failed: ${e instanceof Error ? e.message : String(e)}` }; }
      }
      case 'reload': {
        if (!tabId) return { success: false, error: 'No active tab' };
        try { await chrome.tabs.reload(tabId); return { success: true }; }
        catch (e) { return { success: false, error: `reload failed: ${e instanceof Error ? e.message : String(e)}` }; }
      }

      // Screenshot — capture and return base64 for AI to inspect
      case 'screenshot': {
        if (!tabId) return { success: false, error: 'No active tab' };
        try {
          const tab    = await chrome.tabs.get(tabId);
          const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'jpeg', quality: 55 });
          // Return a compact description + the image data so the AI can actually see it
          return {
            success: true,
            data: `Screenshot of "${tab.title?.slice(0, 60)}" (${tab.url?.slice(0, 80)})\nImage: ${dataUrl}`,
          };
        } catch {
          return { success: false, error: 'Screenshot failed — tab may be restricted or not fully loaded' };
        }
      }

      // find_text — search page text without full extraction
      case 'find_text': {
        if (!tabId) return { success: false, error: 'No active tab' };
        const query = String(args.query ?? '').toLowerCase();
        try {
          const result = await chrome.tabs.sendMessage(tabId, {
            type: 'EXECUTE_DOM_ACTION',
            action: { name: 'get_page_text', params: {} },
          }) as { success: boolean; data?: string };
          const text    = result.data ?? '';
          const lower   = text.toLowerCase();
          const idx     = lower.indexOf(query);
          if (idx === -1) return { success: true, data: `"${args.query}" not found on this page.` };
          const start   = Math.max(0, idx - 150);
          const end     = Math.min(text.length, idx + query.length + 150);
          return { success: true, data: `Found "${args.query}" at position ${idx}:\n…${text.slice(start, end)}…` };
        } catch {
          return { success: false, error: 'Could not search page text' };
        }
      }

      // drag_drop
      case 'drag_drop': {
        if (!tabId) return { success: false, error: 'No active tab' };
        try {
          return await chrome.tabs.sendMessage(tabId, {
            type: 'EXECUTE_DOM_ACTION',
            action: { name: 'drag_drop', params: args },
          }) ?? { success: true };
        } catch {
          return { success: false, error: 'Content script not available' };
        }
      }

      // key_press
      case 'key_press': {
        if (!tabId) return { success: false, error: 'No active tab' };
        try {
          return await chrome.tabs.sendMessage(tabId, {
            type: 'EXECUTE_DOM_ACTION',
            action: { name: 'key_press', params: args },
          }) ?? { success: true };
        } catch {
          return { success: false, error: 'Content script not available' };
        }
      }

      // clear_and_type
      case 'clear_and_type': {
        if (!tabId) return { success: false, error: 'No active tab' };
        try {
          return await chrome.tabs.sendMessage(tabId, {
            type: 'EXECUTE_DOM_ACTION',
            action: { name: 'clear_and_type', params: args },
          }) ?? { success: true };
        } catch {
          return { success: false, error: 'Content script not available' };
        }
      }

      // Default: delegate to content script
      default: {
        if (!tabId) return { success: false, error: 'No active tab' };
        try {
          return await chrome.tabs.sendMessage(tabId, {
            type: 'EXECUTE_DOM_ACTION',
            action: { name, params: args },
          }) ?? { success: true };
        } catch {
          return { success: false, error: 'Content script not available — refresh the page and try again' };
        }
      }
    }
  }

  // ── Page helpers ──────────────────────────────────────────────────────────

  private async observeTab(tabId: number | null): Promise<string> {
    if (!tabId) return 'No active tab.';
    try {
      const r = await chrome.tabs.sendMessage(tabId, {
        type: 'EXECUTE_DOM_ACTION',
        action: { name: 'observe', params: {} },
      }) as { success: boolean; data?: string };
      return r?.data ?? 'No elements found.';
    } catch {
      return 'Content script not available — page may still be loading.';
    }
  }

  private async getPageContext(tabId: number | null): Promise<{ url: string; title: string; mainContent?: string } | null> {
    if (!tabId) return null;
    try { return await chrome.tabs.sendMessage(tabId, { type: 'GET_PAGE_CONTEXT' }); }
    catch {
      try { const t = await chrome.tabs.get(tabId); return { url: t.url ?? '', title: t.title ?? '' }; }
      catch { return null; }
    }
  }

  private buildPageHeader(ctx: { url: string; title: string } | null): string {
    if (!ctx) return '';
    return `Page: ${ctx.title}\nURL: ${ctx.url}`;
  }

  private async getActiveTabId(): Promise<[number | null]> {
    try { const [t] = await chrome.tabs.query({ active: true, currentWindow: true }); return [t?.id ?? null]; }
    catch { return [null]; }
  }

  // ── AI calls ──────────────────────────────────────────────────────────────

  private async callWithTools(
    ep: ReturnType<typeof this.getEndpoint>,
    _config: ProviderConfig,
    msgs: AgentMsg[],
    tools: typeof NAVIGATOR_TOOLS = NAVIGATOR_TOOLS,
  ): Promise<{ text: string; toolCall: ToolCallResult | null }> {
    if (!ep) throw new Error('No endpoint');
    const body = ep.buildBody(msgs, tools);
    const res  = await fetch(ep.url, { method: 'POST', headers: ep.headers, body: JSON.stringify(body) });
    if (!res.ok) { const e = await res.text().catch(() => ''); throw new Error(`AI ${res.status}: ${e.slice(0, 200)}`); }
    const data = await res.json() as Record<string, unknown>;

    if (Array.isArray(data.choices)) {
      const msg  = (data.choices as Array<{ message?: Record<string, unknown> }>)[0]?.message;
      const text = (msg?.content as string) ?? '';
      const tcs  = msg?.tool_calls as Array<{ function: { name: string; arguments: string } }> | undefined;
      if (tcs?.length) {
        const fn = tcs[0].function;
        let args: Record<string, unknown> = {};
        try { args = JSON.parse(fn.arguments); } catch { /* malformed */ }
        return { text, toolCall: { name: fn.name, args } };
      }
      return { text, toolCall: null };
    }

    if (data.type === 'message') {
      let text = '';
      let toolCall: ToolCallResult | null = null;
      for (const block of (data.content as Array<Record<string, unknown>>) ?? []) {
        if (block.type === 'text')     text     += block.text as string;
        if (block.type === 'tool_use') toolCall  = { name: block.name as string, args: block.input as Record<string, unknown> };
      }
      return { text, toolCall };
    }
    return { text: '', toolCall: null };
  }

  private async callSilent(
    ep: ReturnType<typeof this.getEndpoint>,
    _config: ProviderConfig,
    msgs: AgentMsg[],
  ): Promise<string> {
    if (!ep) return '';
    const body = ep.buildBody(msgs, null);
    const res  = await fetch(ep.url, { method: 'POST', headers: ep.headers, body: JSON.stringify(body) });
    if (!res.ok) { const e = await res.text().catch(() => ''); throw new Error(`AI ${res.status}: ${e.slice(0, 200)}`); }
    const data = await res.json() as Record<string, unknown>;
    if (Array.isArray(data.choices)) return ((data.choices as Array<{ message?: { content?: string } }>)[0]?.message?.content) ?? '';
    if (data.message && typeof (data.message as Record<string, unknown>).content === 'string') return (data.message as Record<string, unknown>).content as string;
    if (typeof data.response === 'string') return data.response;
    if (Array.isArray(data.candidates)) return ((data.candidates as Array<{ content?: { parts?: Array<{ text?: string }> } }>)[0]?.content?.parts?.[0]?.text) ?? '';
    if (data.type === 'message') {
      return ((data.content as Array<{ type: string; text: string }> | undefined)
        ?.filter(b => b.type === 'text').map(b => b.text).join('')) ?? '';
    }
    return '';
  }

  // ── Provider ──────────────────────────────────────────────────────────────

  private async loadProvider(): Promise<ProviderConfig | null> {
    const { providers = [], settings = {} } = await chrome.storage.local.get(['providers', 'settings']);
    const cfgs = providers as ProviderConfig[];
    const LOCAL = new Set(['ollama', 'lmstudio', 'gemini-nano']);
    const ok = (p: ProviderConfig) => p.enabled && (!!p.apiKey || LOCAL.has(p.id));

    const modelRouting = (settings as Record<string, unknown>).modelRouting as Record<string, { providerId?: string; modelId?: string }> | undefined;
    const agentRoute   = modelRouting?.['agent'];
    const defaultRoute = modelRouting?.['default'];

    if (agentRoute?.providerId) { const p = cfgs.find(p => p.id === agentRoute.providerId && ok(p)); if (p) return p; }
    if (defaultRoute?.providerId) { const p = cfgs.find(p => p.id === defaultRoute.providerId && ok(p)); if (p) return p; }
    const defId = (settings as Record<string, unknown>).defaultProvider as string | null ?? null;
    if (defId) { const p = cfgs.find(p => p.id === defId && ok(p)); if (p) return p; }
    return cfgs.find(ok) ?? null;
  }

  private getEndpoint(config: ProviderConfig): {
    url: string;
    headers: Record<string, string>;
    supportsTools: boolean;
    buildBody: (msgs: AgentMsg[], tools: unknown[] | null) => Record<string, unknown>;
  } | null {
    const id = config.id as ProviderId;

    if (id === 'openai' || id === 'openrouter' || id === 'lmstudio') {
      const base = config.baseUrl?.replace(/\/+$/, '') ?? (id === 'openrouter' ? 'https://openrouter.ai/api/v1' : id === 'lmstudio' ? 'http://localhost:1234/v1' : 'https://api.openai.com/v1');
      const hdrs: Record<string, string> = { 'Content-Type': 'application/json' };
      if (config.apiKey) hdrs['Authorization'] = `Bearer ${config.apiKey}`;
      const model = this.defaultModel(id);
      return {
        url: `${base}/chat/completions`, headers: hdrs, supportsTools: id !== 'lmstudio',
        buildBody: (msgs, tools) => {
          const body: Record<string, unknown> = { model, messages: normalise(msgs), max_tokens: 4096, temperature: 0.7, stream: false };
          if (tools?.length) { body.tools = tools; body.tool_choice = 'auto'; }
          return body;
        },
      };
    }

    if (id === 'anthropic') {
      const model = this.defaultModel(id);
      return {
        url: config.baseUrl ?? 'https://api.anthropic.com/v1/messages',
        headers: { 'Content-Type': 'application/json', 'x-api-key': config.apiKey ?? '', 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
        supportsTools: true,
        buildBody: (msgs, tools) => {
          const normed = normalise(msgs);
          const sys    = normed.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
          const rest   = normed.filter(m => m.role !== 'system');
          const body: Record<string, unknown> = { model, max_tokens: 4096, temperature: 0.7, stream: false, system: sys, messages: rest };
          if (tools?.length) body.tools = (tools as Array<{ type: string; function: { name: string; description: string; parameters: unknown } }>)
            .map(t => ({ name: t.function.name, description: t.function.description, input_schema: t.function.parameters }));
          return body;
        },
      };
    }

    if (id === 'google' || id === 'gemini') {
      const model = this.defaultModel(id);
      return {
        url: `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${config.apiKey}`,
        headers: { 'Content-Type': 'application/json' }, supportsTools: false,
        buildBody: (msgs) => {
          const normed = normalise(msgs);
          const sys    = normed.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
          const rest   = normed.filter(m => m.role !== 'system');
          return {
            contents: rest.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
            systemInstruction: sys ? { parts: [{ text: sys }] } : undefined,
            generationConfig: { maxOutputTokens: 4096, temperature: 0.7 },
          };
        },
      };
    }

    if (id === 'ollama') {
      const base  = (config.baseUrl ?? 'http://localhost:11434').replace(/\/+$/, '');
      const model = this.defaultModel(id);
      return {
        url: `${base}/api/chat`, headers: { 'Content-Type': 'application/json' }, supportsTools: false,
        buildBody: (msgs) => ({ model, messages: normalise(msgs), stream: false, options: { temperature: 0.7 } }),
      };
    }

    return null;
  }

  private resolvedModel: string | null = null;
  private defaultModel(id: string): string {
    if (this.resolvedModel) return this.resolvedModel;
    return ({ openai: 'gpt-4o', anthropic: 'claude-sonnet-4-20250514', gemini: 'gemini-2.0-flash', google: 'gemini-2.0-flash', ollama: 'llama3.1', lmstudio: 'default', openrouter: 'openai/gpt-4o' })[id] ?? 'gpt-4o';
  }

  private nativeToolsSys(multiTab = false): string {
    const tabSection = multiTab
      ? `\nMULTI-TAB:\n- list_tabs() → discover open tabs\n- switch_tab(tabId) → move to another tab; state persists\n- open_tab(url) → open in new tab\n- remember(key,value) before switching; recall(key) after\n`
      : '';

    return `You are the Navigator agent. Control the browser to accomplish the given task.

FIRST STEP — before observe() or anything else:
If the task is ambiguous, needs specific values (email address, search query, account to use, amount), or involves a destructive action → call ask_user() first.
Examples that REQUIRE ask_user before starting:
  • "send an email" → ask "Who to? Subject? Message?"
  • "search for X" where X is vague → ask what to search for
  • "fill in the form" → ask what to fill in
  • "delete/purchase/submit" → confirm with user first
  • Multiple ways to do something → ask which one

observe() returns ONLY currently visible viewport elements.
Indices reset after every page change, scroll, or navigate. Never reuse old indices.
${tabSection}
EXECUTION RULES:
1. ask_user() first if task needs missing info or confirmation
2. observe() before EVERY click/type/hover/select
3. Target not visible? observe_all() → scroll → observe()
4. ONE tool call per turn
5. done(summary) when current step is complete

ask_user OPTIONS: Always set options[] when there are 2–5 natural choices (Yes/No, option A/B/C, etc.)`;
  }

  // ── UI messaging ──────────────────────────────────────────────────────────

  private broadcastUpdate(tool: string, label: string, status: 'running' | 'done' | 'error', step: number, total: number, tabId?: number | null, tabTitle?: string): void {
    chrome.runtime.sendMessage({
      type: 'AGENT_UPDATE',
      payload: { step: { tool, description: label, status }, stepIndex: step, totalSteps: total, tabId, tabTitle },
    }).catch(() => {});
  }

  private sendError(port: chrome.runtime.Port, msg: string): void {
    const friendly = humanizeAPIError(msg);
    const conversationId = port.name; // matches what consumers expect
    safePost(port, { type: 'AI_RESPONSE_ERROR', error: friendly });
    safePost(port, { type: 'AI_RESPONSE_DONE', conversationId, fullResponse: `❌ ${friendly}` });
  }
}

// ── Utilities ─────────────────────────────────────────────────────────────────

/**
 * Heuristic: does this task likely need information from the user before it can start?
 * Covers: email/messaging, form fill, search with no clear query, destructive actions.
 */
function isAmbiguousTask(prompt: string): boolean {
  const lower = prompt.toLowerCase();
  const words = lower.split(/\s+/).length;

  // Email/message without recipient — needs "to <recipient>"
  if (/\b(send|compose|write)\b/.test(lower)
      && /\b(email|message|dm|text)\b/.test(lower)
      && !/\bto\s+\S/.test(lower)) return true;

  // Very short search query — no subject specified (< 4 words total)
  if (/\b(search|google)\b/.test(lower) && words < 4) return true;

  // Form fill without any field values mentioned
  if (/\b(fill\s+in|fill\s+out)\b.*(form|fields?)\b/.test(lower)
      && !/\bwith\b|\busing\b|\bname\b|\bemail\b|\bpassword\b/.test(lower)) return true;

  // Login without credentials or "with Google/SSO" specified
  if (/\b(log\s*in|sign\s*in)\b/.test(lower)
      && !/\bwith\b|\busing\b|\bgoogle\b|\bgithub\b|\bapple\b|\bsso\b/.test(lower)
      && words < 5) return true;

  // Irreversible actions that should always confirm (keep these)
  if (/\b(purchase|buy|checkout|pay\s+for|place\s+order)\b/.test(lower)) return true;
  if (/\b(unsubscribe|close\s+account|delete\s+account)\b/.test(lower)) return true;

  return false;
}

function safePost(port: chrome.runtime.Port, msg: unknown): boolean {
  try { port.postMessage(msg); return true; } catch { return false; }
}

function humanizeAPIError(raw: string): string {
  if (raw.includes('503') || raw.includes('UNAVAILABLE'))       return 'The AI service is temporarily unavailable. Please try again in a moment.';
  if (raw.includes('429') || raw.includes('RATE_LIMIT'))        return 'Rate limit reached. Please wait a moment before trying again.';
  if (raw.includes('401') || raw.includes('UNAUTHENTICATED'))   return 'API key is invalid or expired. Please check your key in Settings.';
  if (raw.includes('403') || raw.includes('PERMISSION_DENIED')) return 'Access denied by the AI provider. Check your API key permissions.';
  if (raw.includes('400') && raw.includes('safety'))            return 'The AI declined to respond due to safety filters.';
  if (raw.includes('400'))                                      return 'The AI request was malformed. Try a simpler prompt or different model.';
  if (raw.includes('500') || raw.includes('INTERNAL'))          return 'The AI provider experienced an internal error. Please try again.';
  if (raw.includes('timeout') || raw.includes('DEADLINE'))      return 'The AI request timed out. Try a simpler task.';
  if (raw.includes('Failed to fetch') || raw.includes('NetworkError')) return 'Network error — check your internet connection.';
  const msgMatch = raw.match(/"message"\s*:\s*"([^"]+)"/);
  if (msgMatch) return msgMatch[1];
  return raw.length > 120 ? raw.slice(0, 117) + '...' : raw;
}

function sleep(ms: number) { return new Promise<void>(r => setTimeout(r, ms)); }

function extractReasoning(raw: string): string {
  const lines = raw.split('\n');
  const out: string[] = [];
  let inFence = false;
  for (const line of lines) {
    if (line.trim().startsWith('```')) { inFence = !inFence; continue; }
    if (inFence) continue;
    const t = line.trim();
    if (t.startsWith('{') && t.endsWith('}') && (t.includes('"tool"') || t.includes('"args"'))) continue;
    out.push(line);
  }
  return out.join('\n').trim();
}

function parseTextToolCall(text: string): ToolCallResult | null {
  const fence = text.match(/```(?:json)?\s*([\s\S]+?)```/);
  if (fence) {
    try {
      const p = JSON.parse(fence[1].trim()) as Record<string, unknown>;
      if (typeof p.tool === 'string') return { name: p.tool, args: (p.args ?? {}) as Record<string, unknown> };
    } catch { /* continue */ }
  }
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (t.startsWith('{') && t.endsWith('}') && t.includes('"tool"')) {
      try {
        const p = JSON.parse(t) as Record<string, unknown>;
        if (typeof p.tool === 'string') return { name: p.tool, args: (p.args ?? {}) as Record<string, unknown> };
      } catch { /* continue */ }
    }
  }
  return null;
}

function extractJSON(text: string): Record<string, unknown> | null {
  const fence = text.match(/```(?:json)?\s*([\s\S]+?)```/);
  const candidate = fence ? fence[1].trim() : text.trim();
  const start = candidate.indexOf('{');
  const end   = candidate.lastIndexOf('}');
  if (start === -1 || end === -1) return null;
  try { return JSON.parse(candidate.slice(start, end + 1)); } catch { return null; }
}

const TOOL_LABELS: Record<string, (a: Record<string, unknown>) => string> = {
  ask_user:     a => `Asking: ${String(a.question ?? '').slice(0, 70)}`,
  observe:      () => 'Reading visible elements',
  observe_all:  () => 'Mapping full page',
  click:        a => a.intent ? String(a.intent).slice(0, 70) : `Click [${a.index}]`,
  type:         a => a.intent ? String(a.intent).slice(0, 70) : `Type into [${a.index}]`,
  clear_and_type: a => a.intent ? String(a.intent).slice(0, 70) : `Clear and type into [${a.index}]`,
  key_press:    a => `Key: ${a.key}${a.intent ? ` — ${String(a.intent).slice(0, 50)}` : ''}`,
  drag_drop:    a => a.intent ? String(a.intent).slice(0, 70) : `Drag [${a.sourceIndex}] → [${a.targetIndex}]`,
  select:       a => a.intent ? String(a.intent).slice(0, 70) : `Select in [${a.index}]`,
  scroll:       a => `Scroll ${a.direction}`,
  hover:        a => a.intent ? String(a.intent).slice(0, 70) : `Hover [${a.index}]`,
  extract:      a => a.index !== undefined ? `Read element [${a.index}]` : 'Read page text',
  get_page_text: () => 'Reading page text',
  screenshot:   () => 'Taking screenshot',
  find_text:    a => `Find: "${String(a.query ?? '').slice(0, 50)}"`,
  navigate:     a => `Navigate to ${String(a.url).slice(0, 60)}`,
  open_tab:     a => `Open new tab: ${String(a.url).slice(0, 60)}`,
  switch_tab:   a => `Switch to tab ${a.tabId}${a.intent ? ` — ${String(a.intent).slice(0, 40)}` : ''}`,
  close_tab:    a => `Close tab ${a.tabId}`,
  list_tabs:    () => 'Listing open tabs',
  go_back:      () => 'Go back',
  go_forward:   () => 'Go forward',
  reload:       () => 'Reload page',
  wait:         () => 'Wait for page…',
  remember:     a => `Remember: ${a.key} = "${String(a.value ?? '').slice(0, 40)}"`,
  recall:       a => `Recall: ${a.key}`,
  done:         a => String(a.summary ?? 'Step complete').slice(0, 80),
};

function describeCall(name: string, args: Record<string, unknown>): string {
  return TOOL_LABELS[name]?.(args) ?? name;
}
