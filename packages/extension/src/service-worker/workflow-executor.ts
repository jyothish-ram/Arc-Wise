import type {
  WorkflowStep,
  WorkflowContext,
  ExecuteWorkflowMessage,
} from '../types';
import { AgentOrchestrator } from './agent-orchestrator';

export class WorkflowExecutor {
  constructor(private agentOrchestrator: AgentOrchestrator) {}

  /**
   * Executes a workflow step by step, maintaining context and variable state.
   */
  async execute(
    message: ExecuteWorkflowMessage,
    port: chrome.runtime.Port
  ): Promise<void> {
    const { workflow } = message;
    
    this.sendUpdate(port, 'running', `Starting workflow: ${workflow.name}`);
    
    const context: WorkflowContext = {
      variables: {},
      currentStepId: workflow.startingStepId,
    };

    try {
      let stepsExecuted = 0;
      const MAX_STEPS = 50; // Safeguard against infinite loops

      while (context.currentStepId && stepsExecuted < MAX_STEPS) {
        const step = workflow.steps.find((s) => s.id === context.currentStepId);
        
        if (!step) {
          throw new Error(`Step not found: ${context.currentStepId}`);
        }

        this.sendUpdate(port, 'running', `Executing step: ${step.description}`);
        
        await this.executeStep(step, context, port);
        
        context.currentStepId = step.nextStepId || '';
        stepsExecuted++;
      }

      this.sendUpdate(port, 'completed', `Workflow ${workflow.name} completed successfully.`);
      this.sendDone(port, `Workflow execution finished.`);
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      this.sendUpdate(port, 'failed', `Workflow failed: ${errorMsg}`);
    }
  }

  /**
   * Routes the step to the appropriate handler based on its type.
   */
  private async executeStep(
    step: WorkflowStep,
    context: WorkflowContext,
    port: chrome.runtime.Port
  ): Promise<void> {
    // Replace variable placeholders in params (e.g. {{myVar}})
    const resolvedParams = this.resolveParams(step.params, context.variables);

    switch (step.type) {
      case 'navigate':
        await this.handleNavigate(resolvedParams);
        break;
      case 'click':
        await this.handleDOMAction('click', resolvedParams);
        break;
      case 'type':
        await this.handleDOMAction('type', resolvedParams);
        break;
      case 'extract':
        const extracted = await this.handleDOMAction('extract', resolvedParams);
        if (resolvedParams.variableName) {
          context.variables[resolvedParams.variableName] = extracted.data;
        }
        break;
      case 'ai_prompt':
        const response = await this.handleAIPrompt(resolvedParams.prompt, port);
        if (resolvedParams.variableName) {
          context.variables[resolvedParams.variableName] = response;
        }
        break;
      case 'condition':
        // A simple condition evaluator that can alter the nextStepId
        const result = this.evaluateCondition(resolvedParams.condition, context.variables);
        if (result && resolvedParams.trueStepId) {
          step.nextStepId = resolvedParams.trueStepId;
        } else if (!result && resolvedParams.falseStepId) {
          step.nextStepId = resolvedParams.falseStepId;
        }
        break;
      default:
        throw new Error(`Unknown workflow step type: ${step.type}`);
    }

    // Small delay to ensure DOM settles between steps
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  // ── Step Handlers ──────────────────────────────────────────────────────────

  private async handleNavigate(params: Record<string, any>): Promise<void> {
    const { url } = params;
    if (!url) throw new Error('Navigate step requires a url parameter.');
    
    return new Promise((resolve, reject) => {
      chrome.tabs.create({ url }, (tab) => {
        if (!tab) return reject(new Error('Failed to create tab.'));
        
        // Wait for tab to load
        const listener = (tabId: number, info: chrome.tabs.TabChangeInfo) => {
          if (tabId === tab.id && info.status === 'complete') {
            chrome.tabs.onUpdated.removeListener(listener);
            resolve();
          }
        };
        chrome.tabs.onUpdated.addListener(listener);
      });
    });
  }

  private async handleDOMAction(action: string, params: Record<string, any>): Promise<any> {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const activeTab = tabs[0];
    if (!activeTab?.id) throw new Error('No active tab found for DOM action.');

    const result = await chrome.tabs.sendMessage(activeTab.id, {
      type: 'EXECUTE_DOM_ACTION',
      action: {
        name: action,
        params,
      },
    });

    if (!result || !result.success) {
      throw new Error(`DOM action ${action} failed: ${result?.error}`);
    }

    return result;
  }

  private async handleAIPrompt(prompt: string, _port: chrome.runtime.Port): Promise<string> {
    // In a real scenario, this would invoke the AIOrchestrator natively.
    // For now, we defer to the AgentOrchestrator to run a single step.
    return new Promise((resolve) => {
      // Create a temporary port wrapper to capture the final response
      const mockPort: any = {
        postMessage: (msg: any) => {
          if (msg.type === 'AI_RESPONSE_DONE') {
            resolve(msg.fullResponse);
          }
        }
      };
      
      this.agentOrchestrator.executeTask(prompt, mockPort);
    });
  }

  private evaluateCondition(condition: string, variables: Record<string, string | undefined>): boolean {
    try {
      const resolved = condition.replace(/\{\{([^}]+)\}\}/g, (_, varName) => {
        const val = variables[varName.trim()];
        return val !== undefined ? JSON.stringify(val) : 'undefined';
      });

      if (/^"[^"]*"\s*===?\s*"[^"]*"$/.test(resolved)) {
        const [left, right] = resolved.split(/===?/).map(s => s.trim().slice(1, -1));
        return left === right;
      }
      if (/^"[^"]*"\s*!==?\s*"[^"]*"$/.test(resolved)) {
        const [left, right] = resolved.split(/!==?/).map(s => s.trim().slice(1, -1));
        return left !== right;
      }
      if (resolved === 'true') return true;
      if (resolved === 'false') return false;

      return false;
    } catch {
      return false;
    }
  }

  // ── Utilities ──────────────────────────────────────────────────────────────

  /**
   * Recursively replace {{variable}} templates in params.
   */
  private resolveParams(params: Record<string, any>, variables: Record<string, any>): Record<string, any> {
    const resolved: Record<string, any> = {};
    
    for (const [key, value] of Object.entries(params)) {
      if (typeof value === 'string') {
        resolved[key] = value.replace(/{{([^}]+)}}/g, (_, varName) => {
          return variables[varName.trim()] !== undefined 
            ? String(variables[varName.trim()]) 
            : '';
        });
      } else if (typeof value === 'object' && value !== null) {
        resolved[key] = this.resolveParams(value, variables);
      } else {
        resolved[key] = value;
      }
    }
    
    return resolved;
  }

  private sendUpdate(port: chrome.runtime.Port, status: string, message: string): void {
    try {
      port.postMessage({
        type: 'AGENT_UPDATE',
        status,
        message,
        timestamp: Date.now(),
      });
    } catch {}
  }

  private sendDone(port: chrome.runtime.Port, text: string): void {
    try {
      port.postMessage({
        type: 'AI_RESPONSE_DONE',
        fullResponse: text,
        id: `workflow-done-${Date.now()}`,
        timestamp: Date.now(),
      });
    } catch {}
  }
}
