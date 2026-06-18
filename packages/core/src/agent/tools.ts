/**
 * @arc-wise/core — DOM tool definitions
 *
 * Defines the tools available to the agentic system in JSON Schema
 * format, suitable for LLM function/tool calling.
 *
 * These definitions are sent to the LLM so it can decide which DOM
 * actions to perform.
 *
 * @module agent/tools
 */

import type { ToolDefinition } from '../types.js';

/**
 * All DOM tools available to the agent.
 *
 * Each tool describes a single DOM action the agent can invoke.
 * The JSON Schema `parameters` block tells the LLM what arguments
 * each tool accepts.
 */
export const DOM_TOOLS: ReadonlyArray<ToolDefinition> = [
  {
    name: 'click',
    description:
      'Click on a DOM element identified by a CSS selector. Use for buttons, links, checkboxes, and other interactive elements.',
    parameters: {
      type: 'object',
      properties: {
        selector: {
          type: 'string',
          description: 'CSS selector for the element to click (e.g. "button.submit", "#login-btn").',
        },
        button: {
          type: 'string',
          description: 'Mouse button to use.',
          enum: ['left', 'right', 'middle'],
          default: 'left',
        },
      },
      required: ['selector'],
    },
  },
  {
    name: 'type',
    description:
      'Type text into an input field, textarea, or contenteditable element. Clears existing content first unless append is true.',
    parameters: {
      type: 'object',
      properties: {
        selector: {
          type: 'string',
          description: 'CSS selector for the input element.',
        },
        text: {
          type: 'string',
          description: 'The text to type into the element.',
        },
        append: {
          type: 'string',
          description: 'If "true", append to existing content instead of replacing it.',
          enum: ['true', 'false'],
          default: 'false',
        },
        pressEnter: {
          type: 'string',
          description: 'If "true", press Enter after typing.',
          enum: ['true', 'false'],
          default: 'false',
        },
      },
      required: ['selector', 'text'],
    },
  },
  {
    name: 'scroll',
    description:
      'Scroll the page or a specific element. Use to bring content into view or navigate long pages.',
    parameters: {
      type: 'object',
      properties: {
        direction: {
          type: 'string',
          description: 'Direction to scroll.',
          enum: ['up', 'down', 'left', 'right'],
        },
        amount: {
          type: 'string',
          description: 'Number of pixels to scroll (default: 500).',
          default: '500',
        },
        selector: {
          type: 'string',
          description: 'Optional CSS selector for a scrollable container. Omit to scroll the page.',
        },
      },
      required: ['direction'],
    },
  },
  {
    name: 'extract',
    description:
      'Extract text content, HTML, or attribute values from one or more DOM elements matching a selector.',
    parameters: {
      type: 'object',
      properties: {
        selector: {
          type: 'string',
          description: 'CSS selector for the element(s) to extract from.',
        },
        attribute: {
          type: 'string',
          description:
            'Specific attribute to extract (e.g. "href", "src", "value"). Omit to extract textContent.',
        },
        all: {
          type: 'string',
          description: 'If "true", extract from all matching elements. Otherwise, only the first.',
          enum: ['true', 'false'],
          default: 'false',
        },
      },
      required: ['selector'],
    },
  },
  {
    name: 'navigate',
    description: 'Navigate the browser to a specific URL.',
    parameters: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: 'The URL to navigate to.',
        },
      },
      required: ['url'],
    },
  },
  {
    name: 'screenshot',
    description:
      'Capture a screenshot of the visible viewport or a specific element. Returns a base64-encoded image.',
    parameters: {
      type: 'object',
      properties: {
        selector: {
          type: 'string',
          description: 'Optional CSS selector to screenshot a specific element. Omit for full viewport.',
        },
      },
      required: [],
    },
  },
  {
    name: 'wait',
    description:
      'Wait for a condition to be met: a specific element to appear, a timeout, or navigation to complete.',
    parameters: {
      type: 'object',
      properties: {
        selector: {
          type: 'string',
          description: 'CSS selector to wait for. The tool resolves when this element exists in the DOM.',
        },
        timeout: {
          type: 'string',
          description: 'Maximum time to wait in milliseconds (default: 5000).',
          default: '5000',
        },
      },
      required: [],
    },
  },
  {
    name: 'select',
    description: 'Select an option from a <select> dropdown element.',
    parameters: {
      type: 'object',
      properties: {
        selector: {
          type: 'string',
          description: 'CSS selector for the <select> element.',
        },
        value: {
          type: 'string',
          description: 'The value attribute of the option to select.',
        },
      },
      required: ['selector', 'value'],
    },
  },
  {
    name: 'hover',
    description:
      'Hover over (move the mouse to) a DOM element. Useful for triggering tooltips, dropdowns, or CSS :hover states.',
    parameters: {
      type: 'object',
      properties: {
        selector: {
          type: 'string',
          description: 'CSS selector for the element to hover over.',
        },
      },
      required: ['selector'],
    },
  },
  {
    name: 'ask_user',
    description:
      'Ask the user a question and wait for their response. Use when you need clarification, confirmation, or additional information to proceed.',
    parameters: {
      type: 'object',
      properties: {
        question: {
          type: 'string',
          description: 'The question to ask the user.',
        },
        options: {
          type: 'string',
          description:
            'Optional comma-separated list of suggested answers (e.g. "Yes,No,Skip").',
        },
      },
      required: ['question'],
    },
  },
  {
    name: 'open_tab',
    description:
      'Open a new browser tab with the specified URL. Use to navigate to a new page without leaving the current one.',
    parameters: {
      type: 'object',
      properties: {
        url: {
          type: 'string',
          description: 'The URL to open in the new tab.',
        },
      },
      required: ['url'],
    },
  },
  {
    name: 'close_tab',
    description:
      'Close the current tab or a specific tab by its ID. If no tabId is provided, closes the currently active tab.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'Optional numeric tab ID to close. Omit to close the active tab.',
        },
      },
      required: [],
    },
  },
  {
    name: 'switch_tab',
    description:
      'Switch to a specific browser tab by its ID. Makes the target tab active.',
    parameters: {
      type: 'object',
      properties: {
        tabId: {
          type: 'string',
          description: 'The numeric tab ID to switch to.',
        },
      },
      required: ['tabId'],
    },
  },
  {
    name: 'list_tabs',
    description:
      'List all currently open browser tabs with their IDs, titles, and URLs. Use to discover available tabs before switching.',
    parameters: {
      type: 'object',
      properties: {},
      required: [],
    },
  },
  {
    name: 'go_back',
    description:
      'Navigate back in the browser history for the current tab.',
    parameters: {
      type: 'object',
      properties: {},
      required: [],
    },
  },
  {
    name: 'go_forward',
    description:
      'Navigate forward in the browser history for the current tab.',
    parameters: {
      type: 'object',
      properties: {},
      required: [],
    },
  },
  {
    name: 'reload',
    description:
      'Reload the current page in the active tab.',
    parameters: {
      type: 'object',
      properties: {},
      required: [],
    },
  },
] as const;

/**
 * Get a specific tool definition by name.
 *
 * @param name - The tool name to look up.
 * @returns The tool definition, or `undefined` if not found.
 */
export function getToolByName(name: string): ToolDefinition | undefined {
  return DOM_TOOLS.find((t) => t.name === name);
}

/**
 * Names of actions considered "destructive" that require user
 * confirmation before execution.
 */
export const DESTRUCTIVE_ACTIONS = new Set<string>([
  'navigate',
  'click', // clicks can submit forms, delete items, etc.
  'close_tab',
  'open_tab',
]);

/**
 * Known safe domains that do not require confirmation for open_tab.
 */
const KNOWN_SAFE_DOMAINS = new Set<string>([
  'google.com',
  'www.google.com',
  'github.com',
  'stackoverflow.com',
  'wikipedia.org',
  'en.wikipedia.org',
  'developer.mozilla.org',
]);

/**
 * Determine whether an action should require user confirmation.
 *
 * @param actionType - The action type to check.
 * @param selector - Optional selector (some click targets are safe).
 * @param params - Optional action parameters (used for URL checks).
 * @returns `true` if confirmation should be requested.
 */
export function requiresConfirmation(
  actionType: string,
  selector?: string,
  params?: Record<string, unknown>,
): boolean {
  // Navigation always requires confirmation
  if (actionType === 'navigate') return true;

  // Closing a tab always requires confirmation
  if (actionType === 'close_tab') return true;

  // Opening a tab requires confirmation if the URL is to an unknown/external domain
  if (actionType === 'open_tab') {
    const url = params?.url as string | undefined;
    if (!url) return true;
    try {
      const hostname = new URL(url).hostname;
      return !KNOWN_SAFE_DOMAINS.has(hostname);
    } catch {
      // Invalid URL — require confirmation
      return true;
    }
  }

  // Clicks on dangerous-looking selectors require confirmation
  if (actionType === 'click' && selector) {
    const dangerPatterns = [
      /delete/i,
      /remove/i,
      /submit/i,
      /confirm/i,
      /checkout/i,
      /purchase/i,
      /buy/i,
      /pay/i,
      /send/i,
    ];
    return dangerPatterns.some((pattern) => pattern.test(selector));
  }

  return false;
}
