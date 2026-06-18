/**
 * Arc-Wise DOM Agent — Content Script
 *
 * Strategy: viewport-first, no arbitrary caps.
 *
 * observe()      — returns ONLY elements currently visible in the viewport.
 *                  Typical count: 10–50. The AI works entirely within this window.
 *                  Scroll to move the viewport, then observe() again.
 *
 * observe_all()  — returns a compact section-grouped map of the entire page.
 *                  Use this when the target might be anywhere on the page and
 *                  you don't know which section to scroll to first.
 *
 * This eliminates the cap problem entirely: the AI always sees every element
 * that is currently reachable without scrolling, and uses observe_all() to
 * plan which direction to scroll when the target is not yet visible.
 */

import { actionOverlay } from './action-overlay';

interface DOMActionResult { success: boolean; data?: unknown; error?: string }

interface IndexedElement {
  index: number;
  el: HTMLElement;
  tag: string;
  label: string;
  fp: string;  // stable fingerprint for re-finding after DOM mutations
}

// ── Stable fingerprint ────────────────────────────────────────────────────────
// Survives React/Vue re-renders — uses semantic attributes, not DOM position.

function makeFingerprint(el: HTMLElement): string {
  const tag  = el.tagName.toLowerCase();
  const id   = el.id;
  const aria = el.getAttribute('aria-label') ?? '';
  const ph   = (el as HTMLInputElement).placeholder ?? '';
  const name = el.getAttribute('name') ?? '';
  const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 50);
  const type = (el as HTMLInputElement).type ?? '';
  return `${tag}|${id}|${aria}|${ph}|${name}|${type}|${text}`;
}

// ── Visibility ────────────────────────────────────────────────────────────────

function isRendered(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;
  const s = window.getComputedStyle(el);
  return s.display !== 'none' && s.visibility !== 'hidden' && s.opacity !== '0';
}

function isInViewport(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect();
  // Element must have meaningful overlap with the visible area
  return (
    rect.bottom > 10 &&
    rect.right  > 10 &&
    rect.top    < window.innerHeight - 10 &&
    rect.left   < window.innerWidth  - 10
  );
}

// ── Best label ────────────────────────────────────────────────────────────────

function bestLabel(el: HTMLElement): string {
  const aria = el.getAttribute('aria-label')?.trim();
  if (aria) return aria;

  const title = el.getAttribute('title')?.trim();
  if (title) return title;

  const ph = (el as HTMLInputElement).placeholder?.trim();
  if (ph) return ph;

  // aria-labelledby → resolve referenced element's text
  const lby = el.getAttribute('aria-labelledby');
  if (lby) {
    const text = lby.split(' ')
      .map(id => document.getElementById(id)?.textContent?.trim() ?? '')
      .filter(Boolean).join(' ');
    if (text) return text;
  }

  // <label for="id">
  if (el.id) {
    const lbl = document.querySelector<HTMLElement>(`label[for="${CSS.escape(el.id)}"]`);
    if (lbl) {
      const t = lbl.textContent?.trim();
      if (t) return t;
    }
  }

  // Visible text — prefer direct text nodes over full textContent to avoid
  // returning concatenated text of all child elements
  const directText = Array.from(el.childNodes)
    .filter(n => n.nodeType === Node.TEXT_NODE)
    .map(n => n.textContent?.trim() ?? '')
    .filter(Boolean)
    .join(' ')
    .trim();
  if (directText) return directText.slice(0, 80);

  const fullText = (el.textContent ?? '').trim().replace(/\s+/g, ' ');
  return fullText.slice(0, 80);
}

// ── Deduplication ─────────────────────────────────────────────────────────────
// If a <div role="button"> wraps a <button>, keep only the innermost element.

function deduplicateAncestors(els: HTMLElement[]): HTMLElement[] {
  const set = new Set(els);
  return els.filter(el => {
    for (const other of set) {
      if (other !== el && el.contains(other)) return false;
    }
    return true;
  });
}

// ── Selector ──────────────────────────────────────────────────────────────────

const INTERACTIVE_SELECTOR = [
  'a[href]:not([href=""])',
  'button:not([disabled])',
  'input:not([type="hidden"]):not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[role="button"]:not([aria-disabled="true"])',
  '[role="link"]',
  '[role="textbox"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="combobox"]',
  '[role="menuitem"]',
  '[role="menuitemcheckbox"]',
  '[role="menuitemradio"]',
  '[role="tab"]',
  '[role="option"]',
  '[role="switch"]',
  '[role="treeitem"]',
  '[role="gridcell"][aria-selected]',
  '[tabindex="0"]:not(body)',
].join(',');

// ── Global map (rebuilt on every observe) ────────────────────────────────────

let currentMap: IndexedElement[] = [];

// ── observe() — viewport only ─────────────────────────────────────────────────

function buildViewportSnapshot(): { text: string; map: IndexedElement[] } {
  const raw = Array.from(document.querySelectorAll<HTMLElement>(INTERACTIVE_SELECTOR));

  // Keep only rendered elements that are in the viewport
  const visible = raw.filter(el => isRendered(el) && isInViewport(el));

  // Drop wrappers that contain another element in this set
  const deduped = deduplicateAncestors(visible);

  // Sort top → bottom, then left → right
  deduped.sort((a, b) => {
    const ra = a.getBoundingClientRect();
    const rb = b.getBoundingClientRect();
    return ra.top !== rb.top ? ra.top - rb.top : ra.left - rb.left;
  });

  const map: IndexedElement[] = [];
  const lines: string[] = [];

  for (let idx = 0; idx < deduped.length; idx++) {
    const el = deduped[idx];
    const tag   = el.tagName.toLowerCase();
    const label = bestLabel(el);
    if (!label) continue; // skip truly unlabelled elements

    const fp = makeFingerprint(el);
    map.push({ index: idx, el, tag, label, fp });

    const type  = (el as HTMLInputElement).type;
    const id    = el.id;
    const href  = (el as HTMLAnchorElement).getAttribute('href') ?? '';
    const value = (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)
      ? el.value?.slice(0, 30) : '';

    let attrs = '';
    const ariaLabel = el.getAttribute('aria-label');
    if (ariaLabel)  attrs += ` aria-label='${ariaLabel}'`;
    const ph = (el as HTMLInputElement).placeholder;
    if (ph)         attrs += ` placeholder='${ph}'`;
    if (type && !['submit','button','text',''].includes(type)) attrs += ` type='${type}'`;
    if (id)         attrs += ` id='${id}'`;
    if (href && !href.startsWith('javascript:')) attrs += ` href='${href.slice(0, 50)}'`;
    if (value)      attrs += ` value='${value}'`;

    let line = `[${idx}]<${tag}${attrs}>`;
    // Show inner text only if not already conveyed by aria-label
    const innerText = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 60);
    if (innerText && !ariaLabel && innerText.length <= 60) line += innerText;
    line += `</${tag}>`;

    lines.push(line);
  }

  // Re-index map to match lines (some elements may have been skipped for no label)
  // Rebuild map from what was actually pushed to lines
  const finalMap: IndexedElement[] = [];
  for (let i = 0; i < map.length; i++) {
    // map[i].index === i always since we push sequentially
    finalMap.push(map[i]);
  }

  const vpW = window.innerWidth;
  const vpH = window.innerHeight;
  const scrollY = Math.round(window.scrollY);
  const totalH  = Math.round(document.body.scrollHeight);

  const header = `Viewport: ${vpW}×${vpH}px | Scroll: ${scrollY}/${totalH}px | ${finalMap.length} elements visible`;
  const text = finalMap.length > 0
    ? `${header}\n${lines.join('\n')}`
    : `${header}\nNo interactive elements visible. Try scroll(down) to reveal more.`;

  return { text, map: finalMap };
}

// ── observe_all() — full page, grouped by landmark ───────────────────────────

function buildFullPageSnapshot(): string {
  const raw = Array.from(document.querySelectorAll<HTMLElement>(INTERACTIVE_SELECTOR));
  const visible = raw.filter(el => isRendered(el));
  const deduped = deduplicateAncestors(visible);

  // Group by nearest landmark ancestor
  const groups = new Map<string, HTMLElement[]>();

  for (const el of deduped) {
    const label = bestLabel(el);
    if (!label) continue;

    // Find the nearest named section ancestor
    let sectionName = 'Page';
    let cursor: HTMLElement | null = el.parentElement;
    while (cursor && cursor !== document.body) {
      const role = cursor.getAttribute('role') ?? cursor.tagName.toLowerCase();
      const sectionRoles = ['main','nav','header','footer','aside','dialog','banner',
                            'navigation','complementary','contentinfo','form','search',
                            'region','article','section'];
      if (sectionRoles.includes(role)) {
        const sLabel = cursor.getAttribute('aria-label')
          ?? (cursor.getAttribute('aria-labelledby')
            ? document.getElementById(cursor.getAttribute('aria-labelledby')!)?.textContent?.trim()
            : null);
        sectionName = sLabel || role.charAt(0).toUpperCase() + role.slice(1);
        break;
      }
      cursor = cursor.parentElement;
    }

    if (!groups.has(sectionName)) groups.set(sectionName, []);
    groups.get(sectionName)!.push(el);
  }

  const lines: string[] = [];
  let globalIdx = 0;

  // Reset currentMap for this full-page observe
  const newMap: IndexedElement[] = [];

  for (const [section, els] of groups) {
    if (els.length === 0) continue;

    // Sort within section by DOM position
    els.sort((a, b) => {
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      // Use offsetTop for off-screen elements (getBoundingClientRect returns 0 for hidden)
      const aTop = ra.top + window.scrollY;
      const bTop = rb.top + window.scrollY;
      return aTop !== bTop ? aTop - bTop : ra.left - rb.left;
    });

    lines.push(`\n── ${section} ──`);

    for (const el of els) {
      const label = bestLabel(el);
      if (!label) continue;
      const tag = el.tagName.toLowerCase();
      const fp  = makeFingerprint(el);
      const inVp = isInViewport(el);
      const vpMark = inVp ? '' : '~'; // ~ = not currently visible, need to scroll

      newMap.push({ index: globalIdx, el, tag, label, fp });

      const type = (el as HTMLInputElement).type;
      let attrs = '';
      const ariaLabel = el.getAttribute('aria-label');
      if (ariaLabel) attrs += ` aria-label='${ariaLabel}'`;
      if (type && !['submit','button','text',''].includes(type)) attrs += ` type='${type}'`;

      let line = `  ${vpMark}[${globalIdx}]<${tag}${attrs}>`;
      const innerText = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 60);
      if (innerText && !ariaLabel && innerText.length <= 60) line += innerText;
      line += `</${tag}>`;

      lines.push(line);
      globalIdx++;
    }
  }

  currentMap = newMap;

  const totalH  = Math.round(document.body.scrollHeight);
  const scrollY = Math.round(window.scrollY);
  const header  = `Full page map | ${globalIdx} elements | Scroll: ${scrollY}/${totalH}px\n(~ = below fold, scroll to reach it)\n`;
  return globalIdx > 0
    ? header + lines.join('\n')
    : 'No interactive elements found on this page.';
}

// ── Precise click helper ──────────────────────────────────────────────────────
// scrollIntoView is async with no promise — we must poll until the element is
// actually in the viewport before reading its coordinates.

async function scrollIntoViewAndWait(el: HTMLElement, maxWaitMs = 600): Promise<void> {
  // Don't scroll if already fully visible
  const rectBefore = el.getBoundingClientRect();
  const alreadyVisible =
    rectBefore.top    >= 0 &&
    rectBefore.left   >= 0 &&
    rectBefore.bottom <= window.innerHeight &&
    rectBefore.right  <= window.innerWidth;

  if (!alreadyVisible) {
    el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    // Poll until element is in viewport or timeout
    const deadline = Date.now() + maxWaitMs;
    while (Date.now() < deadline) {
      await sleep(40);
      const rect = el.getBoundingClientRect();
      if (
        rect.top    >= 0 &&
        rect.bottom <= window.innerHeight + 5 // small tolerance
      ) break;
    }
    // Extra settle time for smooth scroll animation
    await sleep(80);
  }
}

function clickAtCenter(el: HTMLElement): void {
  // Re-read rect AFTER scroll has settled — this is the accurate position
  const rect = el.getBoundingClientRect();
  const cx = rect.left + rect.width  / 2;
  const cy = rect.top  + rect.height / 2;

  const opts: MouseEventInit = {
    bubbles: true,
    cancelable: true,
    view: window,
    clientX: cx,
    clientY: cy,
    screenX: cx + window.screenX,
    screenY: cy + window.screenY,
  };

  el.focus?.();
  el.dispatchEvent(new MouseEvent('pointerover',  opts));
  el.dispatchEvent(new MouseEvent('mouseover',    opts));
  el.dispatchEvent(new MouseEvent('pointermove',  opts));
  el.dispatchEvent(new MouseEvent('mousemove',    opts));
  el.dispatchEvent(new MouseEvent('pointerdown',  opts));
  el.dispatchEvent(new MouseEvent('mousedown',    opts));
  el.dispatchEvent(new MouseEvent('pointerup',    opts));
  el.dispatchEvent(new MouseEvent('mouseup',      opts));
  el.dispatchEvent(new MouseEvent('click',        opts));
  // Also call native .click() for elements that need it (file inputs, some SPAs)
  el.click();
}

// ── Stable resolution ─────────────────────────────────────────────────────────

async function resolveByIndex(index: number): Promise<{ el: HTMLElement | null; freshSnapshot?: string }> {
  const entry = currentMap[index];

  // Fast path: reference still live
  if (entry && document.contains(entry.el)) return { el: entry.el };

  // DOM mutated — rebuild viewport snapshot and find by fingerprint
  const { map, text } = buildViewportSnapshot();
  currentMap = map;

  if (entry) {
    const byFp    = map.find(e => e.fp === entry.fp);
    if (byFp) return { el: byFp.el };

    const byLabel = map.find(e =>
      e.label && entry.label &&
      e.label.toLowerCase() === entry.label.toLowerCase()
    );
    if (byLabel) return { el: byLabel.el };
  }

  return { el: null, freshSnapshot: text };
}

async function waitForElement(index: number, timeoutMs: number): Promise<{ el: HTMLElement | null; freshSnapshot?: string }> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const result = await resolveByIndex(index);
    if (result.el) return result;
    await sleep(250);
  }
  const { text } = buildViewportSnapshot();
  return { el: null, freshSnapshot: text };
}

// ── Actions ───────────────────────────────────────────────────────────────────

async function executeAction(name: string, params: Record<string, unknown>): Promise<DOMActionResult> {
  const idxRaw = params.index;
  const idx = typeof idxRaw === 'number'
    ? idxRaw
    : typeof idxRaw === 'string' ? parseInt(idxRaw, 10) : NaN;

  switch (name) {

    // ── observe: viewport only ────────────────────────────────────────────────
    case 'observe':
    case 'get_interactive_elements': {
      const { text, map } = buildViewportSnapshot();
      currentMap = map;
      return { success: true, data: text };
    }

    // ── observe_all: full page map ────────────────────────────────────────────
    case 'observe_all': {
      const text = buildFullPageSnapshot();
      return { success: true, data: text };
    }

    // ── click ─────────────────────────────────────────────────────────────────
    case 'click': {
      if (isNaN(idx)) {
        return { success: false, error: 'click(index) requires a numeric index. Call observe() first to get indices.' };
      }

      const { el, freshSnapshot } = await waitForElement(idx, 8000);
      if (!el) {
        const { text, map } = buildViewportSnapshot();
        currentMap = map;
        return {
          success: false,
          error: `Element [${idx}] not found in viewport. It may be off-screen — try scroll(down) then observe().`,
          data: freshSnapshot ?? text,
        };
      }

      // Scroll first, wait until settled, THEN read coordinates and click
      await scrollIntoViewAndWait(el);
      await actionOverlay.animateAction(el, 'Click');
      clickAtCenter(el);

      const label = bestLabel(el) || el.tagName.toLowerCase();
      return { success: true, data: `Clicked: ${label.slice(0, 80)}` };
    }

    // ── type ──────────────────────────────────────────────────────────────────
    case 'type':
    case 'input_text': {
      if (isNaN(idx)) {
        return { success: false, error: 'type(index, text) requires a numeric index from observe().' };
      }

      const text = String(params.text ?? '');
      const { el, freshSnapshot } = await waitForElement(idx, 8000);
      if (!el) {
        return { success: false, error: `Input element [${idx}] not found in viewport.`, data: freshSnapshot };
      }

      await scrollIntoViewAndWait(el);
      await actionOverlay.animateAction(el, 'Type');
      el.focus?.();

      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        const proto = el instanceof HTMLTextAreaElement
          ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(el, text);
        else el.value = text;
        el.dispatchEvent(new Event('input',  { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      } else if (el.isContentEditable) {
        el.focus();
        document.execCommand('selectAll', false);
        document.execCommand('insertText', false, text);
      } else {
        return { success: false, error: `Element [${idx}] is not an input field` };
      }

      if (params.pressEnter) {
        await sleep(80);
        const opts = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
        el.dispatchEvent(new KeyboardEvent('keydown',  opts));
        el.dispatchEvent(new KeyboardEvent('keypress', opts));
        el.dispatchEvent(new KeyboardEvent('keyup',    opts));
        el.closest('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      }

      return { success: true, data: `Typed "${text.slice(0, 40)}" into element [${idx}]` };
    }

    // ── select ────────────────────────────────────────────────────────────────
    case 'select': {
      if (isNaN(idx)) return { success: false, error: 'select(index, value) requires a numeric index.' };

      const val = String(params.value ?? '');
      const { el } = await waitForElement(idx, 5000);
      if (!(el instanceof HTMLSelectElement)) {
        return { success: false, error: `Element [${idx}] is not a <select> dropdown` };
      }

      await scrollIntoViewAndWait(el);
      await actionOverlay.animateAction(el, 'Select');

      const opt = Array.from(el.options).find(o =>
        o.value.toLowerCase() === val.toLowerCase() ||
        o.text.toLowerCase().includes(val.toLowerCase())
      );
      if (!opt) {
        const available = Array.from(el.options).map(o => `"${o.text}"`).join(', ');
        return { success: false, error: `Option "${val}" not found. Available: ${available}` };
      }
      el.value = opt.value;
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return { success: true, data: `Selected "${opt.text}"` };
    }

    // ── scroll ────────────────────────────────────────────────────────────────
    case 'scroll': {
      const dir = String(params.direction ?? 'down');
      const px  = Number(params.amount ?? 600);

      // If given an index, scroll that specific element into view
      if (!isNaN(idx)) {
        const entry = currentMap[idx];
        if (entry?.el && document.contains(entry.el)) {
          entry.el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          return { success: true, data: `Scrolled element [${idx}] into view` };
        }
      }

      if      (dir === 'down')   window.scrollBy({ top: px,  behavior: 'smooth' });
      else if (dir === 'up')     window.scrollBy({ top: -px, behavior: 'smooth' });
      else if (dir === 'top')    window.scrollTo({ top: 0,   behavior: 'smooth' });
      else if (dir === 'bottom') window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });

      return { success: true, data: `Scrolled ${dir} ${px}px. Scroll position: ${Math.round(window.scrollY)}/${Math.round(document.body.scrollHeight)}px` };
    }

    // ── hover ─────────────────────────────────────────────────────────────────
    case 'hover': {
      if (isNaN(idx)) return { success: false, error: 'hover(index) requires a numeric index.' };

      const { el } = await waitForElement(idx, 5000);
      if (!el) return { success: false, error: `Element [${idx}] not found for hover` };

      await scrollIntoViewAndWait(el);
      await actionOverlay.animateAction(el, 'Hover');
      const hRect = el.getBoundingClientRect();
      const hCx = hRect.left + hRect.width / 2;
      const hCy = hRect.top  + hRect.height / 2;
      const hOpts = { bubbles: true, cancelable: true, clientX: hCx, clientY: hCy };
      el.dispatchEvent(new MouseEvent('pointerover',  hOpts));
      el.dispatchEvent(new MouseEvent('mouseenter',   hOpts));
      el.dispatchEvent(new MouseEvent('mouseover',    hOpts));
      return { success: true, data: `Hovered over [${idx}]: ${bestLabel(el).slice(0, 60)}` };
    }

    // ── extract ───────────────────────────────────────────────────────────────
    case 'extract': {
      const attr = params.attribute as string | undefined;

      if (!isNaN(idx)) {
        const { el } = await waitForElement(idx, 3000);
        if (!el) return { success: false, error: `Element [${idx}] not found for extract` };
        await actionOverlay.animateAction(el, 'Extract');
        return { success: true, data: attr ? el.getAttribute(attr) : el.textContent?.trim() };
      }

      if (params.selector) {
        const sel = String(params.selector);
        if (params.all) {
          const els = Array.from(document.querySelectorAll(sel));
          return { success: true, data: els.map(e => attr ? e.getAttribute(attr) : e.textContent?.trim()).filter(Boolean) };
        }
        const el = document.querySelector<HTMLElement>(sel);
        if (!el) return { success: false, error: `Selector "${sel}" matched nothing` };
        return { success: true, data: attr ? el.getAttribute(attr) : el.textContent?.trim() };
      }

      // Full page text
      const clone = document.body.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('script,style,noscript,svg,nav,header,footer,[aria-hidden="true"]').forEach(n => n.remove());
      return { success: true, data: clone.textContent?.replace(/\s+/g, ' ').trim().slice(0, 8000) };
    }

    // ── wait ──────────────────────────────────────────────────────────────────
    case 'wait': {
      const ms = Math.min(Number(params.timeout ?? 2000), 8000);
      if (!isNaN(idx)) {
        const { el } = await waitForElement(idx, ms);
        if (!el) return { success: false, error: `Timeout: element [${idx}] did not appear after ${ms}ms` };
        return { success: true, data: `Element [${idx}] is now visible` };
      }
      await sleep(ms);
      return { success: true, data: `Waited ${ms}ms` };
    }

    // ── ask_user ──────────────────────────────────────────────────────────────
    case 'ask_user': {
      return { success: true, data: 'Question sent to user.' };
    }

    // ── clear_and_type ────────────────────────────────────────────────────────
    case 'clear_and_type': {
      if (isNaN(idx)) return { success: false, error: 'clear_and_type requires a numeric index.' };
      const text = String(params.text ?? '');
      const { el, freshSnapshot } = await waitForElement(idx, 8000);
      if (!el) return { success: false, error: `Element [${idx}] not found.`, data: freshSnapshot };

      await scrollIntoViewAndWait(el);
      await actionOverlay.animateAction(el, 'Clear & Type');
      el.focus?.();

      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        // Select all and replace
        const proto  = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        // Select all first
        el.select?.();
        if (setter) setter.call(el, '');
        else el.value = '';
        el.dispatchEvent(new Event('input',  { bubbles: true }));
        // Now set the new value
        if (setter) setter.call(el, text);
        else el.value = text;
        el.dispatchEvent(new Event('input',  { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      } else if (el.isContentEditable) {
        el.focus();
        document.execCommand('selectAll', false);
        document.execCommand('insertText', false, text);
      } else {
        return { success: false, error: `Element [${idx}] is not an input field` };
      }

      if (params.pressEnter) {
        await sleep(80);
        const opts = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
        el.dispatchEvent(new KeyboardEvent('keydown',  opts));
        el.dispatchEvent(new KeyboardEvent('keypress', opts));
        el.dispatchEvent(new KeyboardEvent('keyup',    opts));
        el.closest('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      }
      return { success: true, data: `Cleared and typed "${text.slice(0, 40)}"` };
    }

    // ── key_press ─────────────────────────────────────────────────────────────
    case 'key_press': {
      const keyStr = String(params.key ?? '');
      if (!keyStr) return { success: false, error: 'key_press requires a key parameter.' };

      // Optionally focus an element first
      if (!isNaN(idx)) {
        const { el } = await waitForElement(idx, 3000);
        if (el) { await scrollIntoViewAndWait(el); el.focus?.(); }
      }

      // Parse modifiers from strings like "Ctrl+A", "Shift+Tab", "Alt+Enter"
      const parts   = keyStr.split('+');
      const mainKey = parts[parts.length - 1];
      const ctrlKey  = parts.some(p => p.toLowerCase() === 'ctrl'  || p.toLowerCase() === 'control');
      const shiftKey = parts.some(p => p.toLowerCase() === 'shift');
      const altKey   = parts.some(p => p.toLowerCase() === 'alt');
      const metaKey  = parts.some(p => p.toLowerCase() === 'meta'  || p.toLowerCase() === 'cmd');

      const opts = {
        key: mainKey, code: `Key${mainKey.toUpperCase()}`,
        keyCode: mainKey.charCodeAt(0), which: mainKey.charCodeAt(0),
        bubbles: true, cancelable: true,
        ctrlKey, shiftKey, altKey, metaKey,
      };

      const target = document.activeElement ?? document.body;
      target.dispatchEvent(new KeyboardEvent('keydown',  opts));
      target.dispatchEvent(new KeyboardEvent('keypress', opts));
      target.dispatchEvent(new KeyboardEvent('keyup',    opts));

      // Handle clipboard shortcuts natively
      if (ctrlKey && mainKey.toLowerCase() === 'a') document.execCommand('selectAll', false);
      if (ctrlKey && mainKey.toLowerCase() === 'c') document.execCommand('copy', false);
      if (ctrlKey && mainKey.toLowerCase() === 'v') document.execCommand('paste', false);
      if (ctrlKey && mainKey.toLowerCase() === 'x') document.execCommand('cut', false);

      return { success: true, data: `Key pressed: ${keyStr}` };
    }

    // ── drag_drop ─────────────────────────────────────────────────────────────
    case 'drag_drop': {
      const srcIdx  = typeof params.sourceIndex === 'number' ? params.sourceIndex : parseInt(String(params.sourceIndex), 10);
      const tgtIdx  = typeof params.targetIndex === 'number' ? params.targetIndex : parseInt(String(params.targetIndex), 10);
      if (isNaN(srcIdx) || isNaN(tgtIdx)) return { success: false, error: 'drag_drop requires sourceIndex and targetIndex.' };

      const { el: srcEl } = await waitForElement(srcIdx, 5000);
      const { el: tgtEl } = await waitForElement(tgtIdx, 5000);
      if (!srcEl) return { success: false, error: `Source element [${srcIdx}] not found.` };
      if (!tgtEl) return { success: false, error: `Target element [${tgtIdx}] not found.` };

      await scrollIntoViewAndWait(srcEl);
      const srcRect = srcEl.getBoundingClientRect();
      const tgtRect = tgtEl.getBoundingClientRect();
      const srcCx   = srcRect.left + srcRect.width  / 2;
      const srcCy   = srcRect.top  + srcRect.height / 2;
      const tgtCx   = tgtRect.left + tgtRect.width  / 2;
      const tgtCy   = tgtRect.top  + tgtRect.height / 2;

      const makeEvt = (type: string, cx: number, cy: number): DragEvent =>
        new DragEvent(type, { bubbles: true, cancelable: true, clientX: cx, clientY: cy });

      srcEl.dispatchEvent(makeEvt('mousedown',  srcCx, srcCy));
      srcEl.dispatchEvent(makeEvt('dragstart',  srcCx, srcCy));
      srcEl.dispatchEvent(makeEvt('drag',       srcCx, srcCy));
      await sleep(100);
      await actionOverlay.animateAction(tgtEl, 'Drop');
      tgtEl.dispatchEvent(makeEvt('dragover',   tgtCx, tgtCy));
      tgtEl.dispatchEvent(makeEvt('dragenter',  tgtCx, tgtCy));
      tgtEl.dispatchEvent(makeEvt('drop',       tgtCx, tgtCy));
      srcEl.dispatchEvent(makeEvt('dragend',    tgtCx, tgtCy));
      srcEl.dispatchEvent(makeEvt('mouseup',    tgtCx, tgtCy));

      return { success: true, data: `Dragged [${srcIdx}] to [${tgtIdx}]` };
    }

    // ── get_page_text ─────────────────────────────────────────────────────────
    case 'get_page_text': {
      const clone = document.body.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('script,style,noscript,svg').forEach(n => n.remove());
      return { success: true, data: clone.textContent?.replace(/\s+/g, ' ').trim().slice(0, 10000) };
    }

    default:
      return { success: false, error: `Unknown action: "${name}". Available: observe, observe_all, click, type, clear_and_type, key_press, drag_drop, select, scroll, hover, extract, get_page_text, wait, ask_user` };
  }
}

function sleep(ms: number) { return new Promise<void>(r => setTimeout(r, ms)); }

// ── DOM lock (blocks user pointer events during agent run) ────────────────────

const blockUserEvent = (e: Event) => {
  if (!e.isTrusted) return; // allow agent's programmatic events
  const target = e.target as HTMLElement | null;
  if (target?.closest?.('[data-arcwise], arc-wise-ui')) return;
  e.preventDefault();
  e.stopImmediatePropagation();
};

let domLockActive = false;

function setDomLock(enabled: boolean) {
  if (enabled === domLockActive) return;
  domLockActive = enabled;

  const events = ['mousedown', 'mouseup', 'click', 'pointerdown', 'touchstart'];
  const method = enabled ? 'addEventListener' : 'removeEventListener';
  for (const ev of events) {
    (window[method] as typeof window.addEventListener)(ev, blockUserEvent, { capture: true, passive: false });
  }
}

// ── Message listener ──────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
  if (request.type === 'AGENT_START') {
    actionOverlay.startTakeover();
    setDomLock(true);
    sendResponse({ success: true });
    return true;
  }

  if (request.type === 'AGENT_STOP') {
    actionOverlay.endTakeover();
    setDomLock(false);
    currentMap = [];
    sendResponse({ success: true });
    return true;
  }



  if (request.type !== 'EXECUTE_DOM_ACTION') return false;
  executeAction(request.action.name, request.action.params ?? {})
    .then(sendResponse)
    .catch(err => sendResponse({ success: false, error: String(err) }));
  return true;
});

// BFCache: reset on back/forward navigation
window.addEventListener('pageshow', e => {
  if (e.persisted) currentMap = [];
});
