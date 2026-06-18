/**
 * Arc-Wise Page Analyzer — Content Script
 *
 * Extracts page context using a Readability-inspired scoring algorithm
 * (research finding: Readability scores paragraphs by text density,
 * favoring <article>/<main> over nav/footer/aside).
 *
 * Also provides a structured interactive-elements snapshot so the AI
 * can locate elements without needing a screenshot.
 */

import type { PageContext } from '../types';

// ── Readability-inspired content extraction ────────────────────────────────
// Score candidate blocks by text length & density, like Mozilla Readability

const BLOCK_TAGS = new Set(['article', 'main', 'section', 'div', 'p', 'pre', 'blockquote']);
const NOISE_SELECTORS = 'script,style,noscript,nav,footer,header,[role="banner"],[role="navigation"],[role="complementary"],aside,[aria-hidden="true"],.ad,.ads,.advertisement,.cookie-banner,iframe,svg';

function scoreElement(el: Element): number {
  let score = 0;
  const tag = el.tagName.toLowerCase();
  if (tag === 'article') score += 25;
  else if (tag === 'main') score += 20;
  else if (tag === 'section') score += 8;
  else if (tag === 'div') score += 5;

  // ARIA role bonuses
  const role = el.getAttribute('role');
  if (role === 'main') score += 25;
  if (role === 'article') score += 20;

  const text = el.textContent ?? '';
  const words = text.split(/\s+/).filter(w => w.length > 2).length;
  score += Math.min(words / 10, 30); // word density, capped

  // Penalise short text
  if (words < 10) score -= 20;

  // Penalise by class/id hints for noise
  const hint = ((el.className ?? '') + ' ' + (el.id ?? '')).toLowerCase();
  if (/sidebar|comment|widget|promo|banner|footer|nav|menu|ad[s-]|share/i.test(hint)) score -= 20;
  if (/content|article|post|entry|body|text|story/i.test(hint)) score += 10;

  return score;
}

function extractMainContent(): string {
  // Clone body and strip noise
  const clone = document.body.cloneNode(true) as HTMLElement;
  clone.querySelectorAll(NOISE_SELECTORS).forEach(n => n.remove());

  // Try priority selectors first
  for (const sel of ['article', '[role="main"]', 'main', '.post-content', '.article-content', '.entry-content', '.content', '#content', '.post']) {
    const el = clone.querySelector(sel);
    if (el) {
      const text = el.textContent?.replace(/\s+/g, ' ').trim() ?? '';
      if (text.length > 200) return text;
    }
  }

  // Readability scoring: find the highest-scoring block
  let best: Element | null = null;
  let bestScore = 0;
  clone.querySelectorAll<HTMLElement>([...BLOCK_TAGS].join(',')).forEach(el => {
    const s = scoreElement(el);
    if (s > bestScore) { bestScore = s; best = el; }
  });

  const bestText = best ? (best as HTMLElement).textContent?.trim() ?? '' : '';
  if (bestText.length > 100) {
    return bestText.replace(/\s+/g, ' ').trim();
  }

  // Fallback: entire cleaned body
  return clone.textContent?.replace(/\s+/g, ' ').trim() ?? '';
}

// ── Structured page context ────────────────────────────────────────────────

function getPageContext(): PageContext {
  const selectedText = window.getSelection()?.toString().trim() ?? '';
  const rawContent = extractMainContent();
  const mainContent = rawContent.length > 15000
    ? rawContent.slice(0, 15000) + '\n[...content truncated]'
    : rawContent;

  // Extract headings for structure
  const headings = Array.from(document.querySelectorAll('h1,h2,h3'))
    .slice(0, 20)
    .map(h => ({ level: parseInt(h.tagName[1]), text: h.textContent?.trim() ?? '' }))
    .filter(h => h.text.length > 0);

  // Extract links
  const links = Array.from(document.querySelectorAll('a[href]'))
    .slice(0, 30)
    .map(a => ({ text: a.textContent?.trim() ?? '', href: (a as HTMLAnchorElement).href }))
    .filter(l => l.text && l.href && !l.href.startsWith('javascript:'));

  // Tables
  const tables = Array.from(document.querySelectorAll('table')).slice(0, 3).map(table => {
    const headers = Array.from(table.querySelectorAll('th')).map(th => th.textContent?.trim() ?? '');
    const rows = Array.from(table.querySelectorAll('tr')).slice(0, 5).map(
      tr => Array.from(tr.querySelectorAll('td')).map(td => td.textContent?.trim() ?? '')
    ).filter(r => r.length > 0);
    return { headers, rows };
  });

  const images = Array.from(document.querySelectorAll('img[alt]'))
    .slice(0, 10)
    .map(img => ({ alt: (img as HTMLImageElement).alt, src: (img as HTMLImageElement).src }))
    .filter(i => i.alt.length > 0);

  return {
    url: window.location.href,
    title: document.title,
    description: document.querySelector('meta[name="description"]')?.getAttribute('content')?.trim() ?? '',
    mainContent,
    headings,
    links,
    images,
    tables,
    selectedText: selectedText || undefined,
  };
}

// ── Message listener ───────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === 'GET_PAGE_CONTEXT') {
    sendResponse(getPageContext());
    return false; // synchronous response
  }
  return false;
});

// Re-send context after BFCache restore
window.addEventListener('pageshow', (e) => {
  if (e.persisted) {
    chrome.runtime.sendMessage({ type: 'PAGE_BFC_RESTORED', url: window.location.href }).catch(() => {});
  }
});
