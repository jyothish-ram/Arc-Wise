/**
 * @arc-wise/core — Agent executor
 *
 * Runs an {@link AgentPlan} step-by-step, emitting progress events
 * and handling confirmations, failures, and re-planning.
 *
 * The executor does NOT perform DOM actions directly — it delegates
 * to an {@link ActionHandler} callback provided by the extension's
 * content script layer.
 *
 * @module agent/executor
 */

import type {
  AgentAction,
  AgentPlan,
  AgentStep,
  AgentUpdate,
  ToolResult,
} from '../types.js';
import { MAX_AGENT_STEPS } from '../constants.js';
import { AgentError } from '../utils/errors.js';

/**
 * Callback that performs a DOM action and returns the result.
 * Implemented by the extension's content script.
 */
export type ActionHandler = (action: AgentAction) => Promise<ToolResult>;

/**
 * Callback invoked to request user confirmation for destructive actions.
 * Should resolve to `true` if the user approves, `false` to skip.
 */
export type ConfirmationHandler = (
  step: AgentStep,
  plan: AgentPlan,
) => Promise<boolean>;

/**
 * Callback invoked on every progress update.
 */
export type UpdateHandler = (update: AgentUpdate) => void;

/** Options for the executor. */
export interface ExecutorOptions {
  /** Handler that performs DOM actions. */
  readonly actionHandler: ActionHandler;
  /** Handler for user confirmation on destructive actions. */
  readonly confirmationHandler?: ConfirmationHandler;
  /** Handler for progress updates. */
  readonly onUpdate?: UpdateHandler;
  /** Abort signal for cancellation. */
  readonly signal?: AbortSignal;
  /** Delay between steps in ms (for safety / visibility). */
  readonly stepDelayMs?: number;
}

/**
 * Executes an agent plan step by step.
 *
 * @example
 * ```ts
 * const executor = new AgentExecutor({
 *   actionHandler: async (action) => {
 *     // Perform DOM action in content script
 *     return { success: true, data: 'clicked' };
 *   },
 *   onUpdate: (update) => console.log(update.message),
 * });
 *
 * const result = await executor.execute(plan);
 * ```
 */
export class AgentExecutor {
  private readonly options: ExecutorOptions;

  constructor(options: ExecutorOptions) {
    this.options = options;
  }

  /**
   * Execute a plan sequentially.
   *
   * Runs each step in order, emitting updates, handling confirmations,
   * and recording results. Stops on the first failure.
   *
   * @param plan - The plan to execute (mutated in place with status updates).
   * @returns The plan with all statuses updated.
   * @throws {AgentError} If the plan exceeds the safety step limit.
   */
  async execute(plan: AgentPlan): Promise<AgentPlan> {
    if (plan.steps.length > MAX_AGENT_STEPS) {
      throw new AgentError(
        'PLAN_TOO_LARGE',
        `Plan has ${plan.steps.length} steps, exceeding safety limit of ${MAX_AGENT_STEPS}.`,
        plan.id,
      );
    }

    plan.status = 'running';
    this.emitUpdate(plan.id, -1, 'running', `Starting plan: ${plan.intent}`);

    let stepsCompleted = 0;

    for (const step of plan.steps) {
      // Check for cancellation
      if (this.options.signal?.aborted) {
        plan.status = 'cancelled';
        step.status = 'skipped';
        this.emitUpdate(plan.id, step.index, 'skipped', 'Plan cancelled by user.');
        // Mark remaining steps as skipped
        this.skipRemainingSteps(plan, step.index);
        return plan;
      }

      // Add a delay between steps for safety
      if (stepsCompleted > 0 && this.options.stepDelayMs) {
        await this.delay(this.options.stepDelayMs);
      }

      // Handle confirmation for destructive actions
      if (step.requiresConfirmation && this.options.confirmationHandler) {
        this.emitUpdate(
          plan.id,
          step.index,
          'pending',
          `Awaiting confirmation: ${step.description}`,
        );

        const approved = await this.options.confirmationHandler(step, plan);
        if (!approved) {
          step.status = 'skipped';
          this.emitUpdate(plan.id, step.index, 'skipped', `Skipped: ${step.description}`);
          continue;
        }
      }

      // Execute the step
      step.status = 'running';
      this.emitUpdate(plan.id, step.index, 'running', `Executing: ${step.description}`);

      try {
        const result = await this.options.actionHandler(step.action);
        step.result = result;

        if (result.success) {
          step.status = 'completed';
          stepsCompleted++;
          this.emitUpdate(
            plan.id,
            step.index,
            'completed',
            `Completed: ${step.description}`,
          );
        } else {
          step.status = 'failed';
          step.error = result.error ?? 'Action returned success=false';
          this.emitUpdate(
            plan.id,
            step.index,
            'failed',
            `Failed: ${step.description} — ${step.error}`,
          );

          // Stop execution on failure
          plan.status = 'failed';
          this.skipRemainingSteps(plan, step.index);
          return plan;
        }
      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : String(error);
        step.status = 'failed';
        step.error = errorMsg;
        this.emitUpdate(plan.id, step.index, 'failed', `Error: ${errorMsg}`);

        plan.status = 'failed';
        this.skipRemainingSteps(plan, step.index);
        return plan;
      }
    }

    plan.status = 'completed';
    this.emitUpdate(
      plan.id,
      plan.steps.length - 1,
      'completed',
      `Plan completed: ${stepsCompleted}/${plan.steps.length} steps succeeded.`,
    );

    return plan;
  }

  /**
   * Execute a single action outside of a plan context.
   *
   * Useful for one-off tool calls from the LLM.
   *
   * @param action - The action to execute.
   * @returns The tool result.
   */
  async executeAction(action: AgentAction): Promise<ToolResult> {
    return this.options.actionHandler(action);
  }

  // ── Private helpers ────────────────────────────────────────────────────

  private emitUpdate(
    planId: string,
    stepIndex: number,
    status: AgentUpdate['status'],
    message: string,
    thought?: string,
  ): void {
    if (this.options.onUpdate) {
      this.options.onUpdate({
        planId,
        stepIndex,
        status,
        message,
        thought,
      });
    }
  }

  private skipRemainingSteps(plan: AgentPlan, afterIndex: number): void {
    for (const step of plan.steps) {
      if (step.index > afterIndex && step.status === 'pending') {
        step.status = 'skipped';
      }
    }
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
