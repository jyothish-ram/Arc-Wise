/* ──────────────────────────────────────────────────────────────────────────────
 * Accessibility Tree Parser — DOM → simplified accessibility tree
 *
 * Walks the DOM and builds a simplified accessibility tree of interactive
 * elements. Generates stable CSS selectors for each element. Used by the
 * agent system for DOM automation tasks.
 * ────────────────────────────────────────────────────────────────────────── */

import type { AccessibilityNode } from '../types';

// ── Interactive roles / elements ──────────────────────────────────────────

const INTERACTIVE_TAGS = new Set([
  'A',
  'BUTTON',
  'INPUT',
  'TEXTAREA',
  'SELECT',
  'OPTION',
  'DETAILS',
  'SUMMARY',
  'DIALOG',
  'MENU',
  'MENUITEM',
]);

const INTERACTIVE_ROLES = new Set([
  'button',
  'link',
  'textbox',
  'checkbox',
  'radio',
  'combobox',
  'listbox',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'option',
  'searchbox',
  'slider',
  'spinbutton',
  'switch',
  'tab',
  'treeitem',
]);

const LANDMARK_ROLES = new Set([
  'banner',
  'complementary',
  'contentinfo',
  'form',
  'main',
  'navigation',
  'region',
  'search',
]);

/**
 * Determine the accessible role of an element.
 */
function getRole(el: HTMLElement): string {
  // Explicit ARIA role
  const ariaRole = el.getAttribute('role');
  if (ariaRole) return ariaRole;

  // Implicit role from tag name
  const tag = el.tagName;
  switch (tag) {
    case 'A':
      return el.hasAttribute('href') ? 'link' : 'generic';
    case 'BUTTON':
      return 'button';
    case 'INPUT': {
      const type = (el as HTMLInputElement).type?.toLowerCase();
      const inputRoles: Record<string, string> = {
        button: 'button',
        checkbox: 'checkbox',
        radio: 'radio',
        range: 'slider',
        search: 'searchbox',
        email: 'textbox',
        tel: 'textbox',
        text: 'textbox',
        url: 'textbox',
        password: 'textbox',
        number: 'spinbutton',
        submit: 'button',
        reset: 'button',
        image: 'button',
      };
      return inputRoles[type] ?? 'textbox';
    }
    case 'TEXTAREA':
      return 'textbox';
    case 'SELECT':
      return 'combobox';
    case 'OPTION':
      return 'option';
    case 'IMG':
      return 'img';
    case 'NAV':
      return 'navigation';
    case 'MAIN':
      return 'main';
    case 'HEADER':
      return 'banner';
    case 'FOOTER':
      return 'contentinfo';
    case 'ASIDE':
      return 'complementary';
    case 'FORM':
      return 'form';
    case 'TABLE':
      return 'table';
    case 'H1':
    case 'H2':
    case 'H3':
    case 'H4':
    case 'H5':
    case 'H6':
      return 'heading';
    default:
      return 'generic';
  }
}

/**
 * Get the accessible name of an element.
 */
function getAccessibleName(el: HTMLElement): string {
  // aria-label
  const ariaLabel = el.getAttribute('aria-label');
  if (ariaLabel?.trim()) return ariaLabel.trim();

  // aria-labelledby
  const labelledBy = el.getAttribute('aria-labelledby');
  if (labelledBy) {
    const labels = labelledBy
      .split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent?.trim())
      .filter(Boolean);
    if (labels.length) return labels.join(' ');
  }

  // Input: associated label
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
    const id = el.id;
    if (id) {
      const label = document.querySelector(`label[for="${id}"]`);
      if (label?.textContent?.trim()) return label.textContent.trim();
    }
    // Placeholder fallback
    if ('placeholder' in el && (el as HTMLInputElement).placeholder) {
      return (el as HTMLInputElement).placeholder;
    }
  }

  // Image: alt text
  if (el instanceof HTMLImageElement) {
    return el.alt || '';
  }

  // Button / link: text content
  const text = el.textContent?.trim() ?? '';
  if (text.length <= 100) return text;
  return text.substring(0, 100) + '…';
}

/**
 * Get accessible description.
 */
function getDescription(el: HTMLElement): string | undefined {
  const desc = el.getAttribute('aria-description');
  if (desc?.trim()) return desc.trim();

  const describedBy = el.getAttribute('aria-describedby');
  if (describedBy) {
    const descs = describedBy
      .split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent?.trim())
      .filter(Boolean);
    if (descs.length) return descs.join(' ');
  }

  const title = el.getAttribute('title');
  if (title?.trim()) return title.trim();

  return undefined;
}

/**
 * Get the value of an element.
 */
function getValue(el: HTMLElement): string | undefined {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    return el.value || undefined;
  }
  if (el instanceof HTMLSelectElement) {
    return el.options[el.selectedIndex]?.text || undefined;
  }
  if (el.getAttribute('aria-valuenow')) {
    return el.getAttribute('aria-valuenow') ?? undefined;
  }
  return undefined;
}

/**
 * Get the state of an element.
 */
function getState(el: HTMLElement): Record<string, boolean> {
  const state: Record<string, boolean> = {};

  if (el instanceof HTMLInputElement) {
    if (el.type === 'checkbox' || el.type === 'radio') {
      state.checked = el.checked;
    }
    state.disabled = el.disabled;
    state.required = el.required;
  }

  if (el instanceof HTMLButtonElement) {
    state.disabled = el.disabled;
  }

  if (el instanceof HTMLSelectElement) {
    state.disabled = el.disabled;
  }

  const ariaExpanded = el.getAttribute('aria-expanded');
  if (ariaExpanded) state.expanded = ariaExpanded === 'true';

  const ariaSelected = el.getAttribute('aria-selected');
  if (ariaSelected) state.selected = ariaSelected === 'true';

  const ariaPressed = el.getAttribute('aria-pressed');
  if (ariaPressed) state.pressed = ariaPressed === 'true';

  const ariaHidden = el.getAttribute('aria-hidden');
  if (ariaHidden) state.hidden = ariaHidden === 'true';

  const ariaDisabled = el.getAttribute('aria-disabled');
  if (ariaDisabled) state.disabled = ariaDisabled === 'true';

  return state;
}

/**
 * Generate a stable CSS selector for an element.
 */
function generateSelector(el: HTMLElement): string {
  // Try ID first
  if (el.id) {
    return `#${CSS.escape(el.id)}`;
  }

  // Try unique data attributes
  for (const attr of ['data-testid', 'data-id', 'data-name']) {
    const val = el.getAttribute(attr);
    if (val) {
      return `[${attr}="${CSS.escape(val)}"]`;
    }
  }

  // Build a path selector
  const parts: string[] = [];
  let current: HTMLElement | null = el;

  while (current && current !== document.body) {
    let selector = current.tagName.toLowerCase();

    if (current.id) {
      selector = `#${CSS.escape(current.id)}`;
      parts.unshift(selector);
      break;
    }

    // Add distinguishing class
    const classes = Array.from(current.classList)
      .filter((c) => !c.match(/^(js-|is-|has-)/))
      .slice(0, 2);
    if (classes.length > 0) {
      selector += '.' + classes.map(CSS.escape).join('.');
    }

    // Add nth-child if needed for uniqueness
    const parent = current.parentElement;
    if (parent) {
      const siblings = Array.from(parent.children).filter(
        (s) => s.tagName === current!.tagName
      );
      if (siblings.length > 1) {
        const index = siblings.indexOf(current) + 1;
        selector += `:nth-of-type(${index})`;
      }
    }

    parts.unshift(selector);
    current = current.parentElement;
  }

  return parts.join(' > ');
}

/**
 * Check if an element is visible.
 */
function isVisible(el: HTMLElement): boolean {
  if (el.offsetWidth === 0 && el.offsetHeight === 0) return false;

  const style = getComputedStyle(el);
  if (style.display === 'none') return false;
  if (style.visibility === 'hidden') return false;
  if (parseFloat(style.opacity) === 0) return false;

  return true;
}

/**
 * Check if this element is interactive.
 */
function isInteractive(el: HTMLElement, role: string): boolean {
  if (INTERACTIVE_TAGS.has(el.tagName)) return true;
  if (INTERACTIVE_ROLES.has(role)) return true;
  if (el.hasAttribute('onclick')) return true;
  if (el.hasAttribute('tabindex') && el.getAttribute('tabindex') !== '-1')
    return true;
  if (el.getAttribute('contenteditable') === 'true') return true;
  return false;
}

/**
 * Build the accessibility tree from a root element.
 */
function buildTree(root: HTMLElement, maxDepth = 8): AccessibilityNode[] {
  const nodes: AccessibilityNode[] = [];

  function walk(el: HTMLElement, depth: number): AccessibilityNode | null {
    if (depth > maxDepth) return null;
    if (!isVisible(el)) return null;
    if (el.getAttribute('aria-hidden') === 'true') return null;

    const role = getRole(el);
    const interactive = isInteractive(el, role);
    const isLandmark = LANDMARK_ROLES.has(role);

    // Only include interactive elements, landmarks, and headings
    const shouldInclude =
      interactive || isLandmark || role === 'heading' || role === 'img';

    const children: AccessibilityNode[] = [];
    for (const child of Array.from(el.children)) {
      if (child instanceof HTMLElement) {
        const childNode = walk(child, depth + 1);
        if (childNode) children.push(childNode);
      }
    }

    if (!shouldInclude && children.length === 0) return null;

    // If not interesting but has children, flatten
    if (!shouldInclude && children.length > 0) {
      nodes.push(...children);
      return null;
    }

    const node: AccessibilityNode = {
      role,
      name: getAccessibleName(el),
      description: getDescription(el),
      value: getValue(el),
      state: getState(el),
      selector: generateSelector(el),
      tagName: el.tagName.toLowerCase(),
      isInteractive: interactive,
      children: children.length > 0 ? children : undefined,
    };

    return node;
  }

  for (const child of Array.from(root.children)) {
    if (child instanceof HTMLElement) {
      const node = walk(child, 0);
      if (node) nodes.push(node);
    }
  }

  return nodes;
}

// ── Message Listener ──────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === 'GET_ACCESSIBILITY_TREE') {
    requestAnimationFrame(() => {
      const tree = buildTree(document.body);
      sendResponse(tree);
    });
    return true;
  }
  return false;
});
