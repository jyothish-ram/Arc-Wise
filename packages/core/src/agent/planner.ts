/**
 * @arc-wise/core — Agent planner
 *
 * Decomposes a user's natural-language intent into a structured
 * execution plan using an LLM with tool definitions.
 *
 * @module agent/planner
 */

import type {
  AgentAction,
  AgentPlan,
  AgentStep,
  AIProvider,
  ChatRequest,
  Message,
  PageContext,
} from '../types.js';
import { MAX_AGENT_STEPS } from '../constants.js';
import { AgentError } from '../utils/errors.js';
import { DOM_TOOLS, requiresConfirmation } from './tools.js';

/** Structured plan response from the LLM. */
interface LLMPlanResponse {
  steps: Array<{
    description: string;
    action: {
      type: string;
      selector?: string;
      value?: string;
      params?: Record<string, unknown>;
    };
  }>;
}

/** System prompt instructing the LLM to produce structured plans. */
const PLANNER_SYSTEM_PROMPT = `You are an AI browser automation planner. Given a user's intent and the current page context, decompose the task into a sequence of concrete DOM actions.

Available actions:
- click: Click on an element (requires: selector)
- type: Type text into an input (requires: selector, value)
- scroll: Scroll the page (requires: direction, optional: amount, selector)
- extract: Extract text/attributes from elements (requires: selector, optional: attribute, all)
- navigate: Navigate to a URL (requires: value = url)
- screenshot: Capture a screenshot (optional: selector)
- wait: Wait for an element or timeout (optional: selector, timeout)
- select: Select a dropdown option (requires: selector, value)
- hover: Hover over an element (requires: selector)
- ask_user: Ask the user a question (requires: value = question)

Respond with ONLY a valid JSON object in this exact format:
{
  "steps": [
    {
      "description": "Human-readable description of what this step does",
      "action": {
        "type": "action_type",
        "selector": "CSS selector (if applicable)",
        "value": "value (if applicable)",
        "params": { "key": "value" }
      }
    }
  ]
}

Rules:
1. Use specific, robust CSS selectors (prefer IDs, data attributes, aria labels).
2. Keep the plan minimal — only the steps needed to accomplish the intent.
3. Include wait steps when a previous action might trigger loading.
4. Never include more than ${MAX_AGENT_STEPS} steps.
5. If the task seems dangerous or ambiguous, include an ask_user step first.`;

/**
 * Plans a sequence of agent actions from natural-language intent.
 *
 * Uses an LLM to decompose the user's intent into structured steps,
 * including safety checks and re-planning on failure.
 */
export class AgentPlanner {
  private readonly maxRetries: number;

  /**
   * @param maxRetries - How many times to retry planning on parse failure.
   */
  constructor(maxRetries: number = 2) {
    this.maxRetries = maxRetries;
  }

  /**
   * Generate an execution plan from a user's intent.
   *
   * @param intent - The user's natural-language description of what they want.
   * @param context - Current page context (URL, DOM summary, etc.).
   * @param provider - The AI provider to use for planning.
   * @param model - The model ID to use.
   * @returns A structured {@link AgentPlan}.
   * @throws {AgentError} If planning fails after retries.
   */
  async plan(
    intent: string,
    context: PageContext,
    provider: AIProvider,
    model: string,
  ): Promise<AgentPlan> {
    const messages: Message[] = [
      { role: 'system', content: PLANNER_SYSTEM_PROMPT },
      {
        role: 'user',
        content: this.buildUserPrompt(intent, context),
      },
    ];

    let lastError: Error | null = null;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        const request: ChatRequest = {
          model,
          messages,
          temperature: 0.2, // Low temperature for deterministic plans
          maxTokens: 4096,
        };

        const response = await provider.complete(request);
        const plan = this.parsePlanResponse(response.content, intent);
        return plan;
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));

        // On parse failure, add a correction message and retry
        if (attempt < this.maxRetries) {
          messages.push({
            role: 'assistant',
            content: '(invalid response)',
          });
          messages.push({
            role: 'user',
            content: `Your previous response was not valid JSON. Please respond with ONLY a JSON object matching the required format. Error: ${lastError.message}`,
          });
        }
      }
    }

    throw new AgentError(
      'PLANNING_FAILED',
      `Failed to generate a plan after ${this.maxRetries + 1} attempts: ${lastError?.message ?? 'Unknown error'}`,
    );
  }

  /**
   * Re-plan after a step failure.
   *
   * Takes the original intent, what has been accomplished so far,
   * and the error, and produces a recovery plan.
   *
   * @param intent - Original user intent.
   * @param completedSteps - Steps that completed successfully.
   * @param failedStep - The step that failed.
   * @param error - The error message.
   * @param context - Current page context.
   * @param provider - AI provider.
   * @param model - Model ID.
   * @returns A new plan covering the remaining work.
   */
  async replan(
    intent: string,
    completedSteps: ReadonlyArray<AgentStep>,
    failedStep: AgentStep,
    error: string,
    context: PageContext,
    provider: AIProvider,
    model: string,
  ): Promise<AgentPlan> {
    const completedSummary = completedSteps
      .map((s, i) => `${i + 1}. ✅ ${s.description}`)
      .join('\n');

    const replanPrompt = `The original task was: "${intent}"

The following steps have been completed:
${completedSummary || '(none)'}

Step "${failedStep.description}" FAILED with error: ${error}

Current page state:
- URL: ${context.url}
- Title: ${context.title}

Please create a NEW plan to complete the remaining task, accounting for the failure. Consider alternative approaches.`;

    const messages: Message[] = [
      { role: 'system', content: PLANNER_SYSTEM_PROMPT },
      { role: 'user', content: replanPrompt },
    ];

    const request: ChatRequest = {
      model,
      messages,
      temperature: 0.3,
      maxTokens: 4096,
    };

    const response = await provider.complete(request);
    return this.parsePlanResponse(response.content, intent);
  }

  // ── Private helpers ────────────────────────────────────────────────────

  private buildUserPrompt(intent: string, context: PageContext): string {
    let prompt = `Task: ${intent}\n\nCurrent page:\n- URL: ${context.url}\n- Title: ${context.title}`;

    if (context.selection) {
      prompt += `\n- Selected text: "${context.selection}"`;
    }

    if (context.content) {
      // Truncate page content to avoid exceeding context window
      const maxContentLength = 8000;
      const truncated =
        context.content.length > maxContentLength
          ? context.content.slice(0, maxContentLength) + '\n... (truncated)'
          : context.content;
      prompt += `\n\nPage content (simplified DOM):\n${truncated}`;
    }

    return prompt;
  }

  /**
   * Parse the LLM's JSON response into an AgentPlan.
   */
  private parsePlanResponse(content: string, intent: string): AgentPlan {
    // Try to extract JSON from the response (LLMs sometimes wrap it in markdown)
    const jsonStr = this.extractJSON(content);

    let parsed: LLMPlanResponse;
    try {
      parsed = JSON.parse(jsonStr) as LLMPlanResponse;
    } catch {
      throw new AgentError(
        'INVALID_PLAN',
        `Failed to parse plan JSON: ${content.slice(0, 200)}`,
      );
    }

    if (!Array.isArray(parsed.steps) || parsed.steps.length === 0) {
      throw new AgentError('INVALID_PLAN', 'Plan contains no steps.');
    }

    if (parsed.steps.length > MAX_AGENT_STEPS) {
      throw new AgentError(
        'PLAN_TOO_LARGE',
        `Plan has ${parsed.steps.length} steps, exceeding the maximum of ${MAX_AGENT_STEPS}.`,
      );
    }

    const steps: AgentStep[] = parsed.steps.map((step, index) => {
      const action: AgentAction = {
        type: step.action.type as AgentAction['type'],
        selector: step.action.selector,
        value: step.action.value,
        params: step.action.params,
      };

      return {
        index,
        description: step.description,
        action,
        requiresConfirmation: requiresConfirmation(action.type, action.selector),
        status: 'pending',
      };
    });

    return {
      id: crypto.randomUUID(),
      intent,
      steps,
      createdAt: new Date().toISOString(),
      status: 'pending',
    };
  }

  /**
   * Extract JSON from a string that may contain markdown code fences.
   */
  private extractJSON(text: string): string {
    // Try to find JSON in a code fence
    const fenceMatch = text.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/);
    if (fenceMatch?.[1]) {
      return fenceMatch[1].trim();
    }

    // Try to find a JSON object directly
    const braceStart = text.indexOf('{');
    const braceEnd = text.lastIndexOf('}');
    if (braceStart !== -1 && braceEnd > braceStart) {
      return text.slice(braceStart, braceEnd + 1);
    }

    return text.trim();
  }
}

/**
 * Pre-configured tools array ready to be passed in a ChatRequest.
 * Use this when you want the LLM to call tools directly (as opposed
 * to the planner approach).
 */
export const AGENT_TOOLS = DOM_TOOLS;
