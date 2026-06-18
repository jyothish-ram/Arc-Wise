import { useState, useCallback, useRef, useEffect } from 'react';
import type { ConversationMessage } from '../hooks/useStreaming.js';

interface MessageBubbleProps {
  message:   ConversationMessage;
  onAnswer?: (answer: string) => void;
}

// ── Avatars ───────────────────────────────────────────────────────────────────

function UserAvatar() {
  return (
    <div className="aw-av aw-av--user" aria-hidden="true">
      {/* Minimal: just an outline circle — represents the user dot */}
      <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
        <circle cx="5" cy="5" r="4" stroke="currentColor" strokeWidth="1.5"/>
        <circle cx="5" cy="5" r="1.8" fill="currentColor"/>
      </svg>
    </div>
  );
}

function AIAvatar({ error }: { error?: boolean }) {
  return (
    <div className={`aw-av aw-av--ai${error ? ' aw-av--err' : ''}`} aria-hidden="true">
      {error ? (
        /* Exclamation — minimal */
        <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor">
          <rect x="4.1" y="1.5" width="1.8" height="4.5" rx="0.9"/>
          <rect x="4.1" y="7.5" width="1.8" height="1.8" rx="0.9"/>
        </svg>
      ) : (
        /* New Arc-Wise Rounded Logo */
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M 2 10 C 2 20 12 20 12 10 C 12 20 22 20 22 10" opacity="0.6"/>
          <path d="M 7 18 C 7 4 17 4 17 18"/>
        </svg>
      )}
    </div>
  );
}

// ── Copy button ───────────────────────────────────────────────────────────────

function CopyBtn({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  const copy = useCallback(async () => {
    await navigator.clipboard.writeText(text);
    setDone(true);
    setTimeout(() => setDone(false), 1800);
  }, [text]);
  return (
    <button className="aw-copy" onClick={copy} title={done ? 'Copied' : 'Copy'} aria-label={done ? 'Copied' : 'Copy'}>
      {done
        ? <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
        : <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
      }
    </button>
  );
}

// ── Main ──────────────────────────────────────────────────────────────────────

export function MessageBubble({ message, onAnswer }: MessageBubbleProps) {
  const [answered, setAnswered] = useState(false);
  const handleAnswer = useCallback((a: string) => {
    if (answered) return; setAnswered(true); onAnswer?.(a);
  }, [answered, onAnswer]);

  const isUser  = message.role === 'user';
  const isError = message.role === 'error';

  // ── User ──────────────────────────────────────────────────────────────────
  // Single row: [copy] [bubble] [avatar]
  // All flex-end aligned so they sit at the same bottom baseline.
  // Whole row pushed right with margin-left:auto.
  if (isUser) {
    return (
      <article className="aw-msg aw-msg--user aw-animate-slide-up" aria-label="Your message">
        {!message.isStreaming && <CopyBtn text={message.content} />}
        <div className="aw-bubble aw-bubble--user">
          <div dangerouslySetInnerHTML={{ __html: fm(message.content) }} />
        </div>
        <UserAvatar />
      </article>
    );
  }

  // ── Error ──────────────────────────────────────────────────────────────────
  if (isError) {
    return (
      <article className="aw-msg aw-msg--ai aw-animate-slide-up" aria-label="Error">
        <AIAvatar error />
        <div className="aw-bubble aw-bubble--err">{message.content}</div>
      </article>
    );
  }

  // ── AI thinking ─────────────────────────────────────────────────────────────
  if (message.isStreaming && !message.content) {
    return (
      <article className="aw-msg aw-msg--ai aw-animate-slide-up" aria-label="AI is thinking">
        <AIAvatar />
        <div className="aw-thinking"><span className="aw-dot"/><span className="aw-dot"/><span className="aw-dot"/></div>
      </article>
    );
  }

  // ── AI response ─────────────────────────────────────────────────────────────
  // Single row: [avatar] [content] [copy]
  // All flex-end aligned.
  const blocks = parseBlocks(message.content);
  if (blocks.length === 0) blocks.push({ type: 'text', content: '' });
  if (message.isStreaming && blocks[blocks.length - 1].type !== 'text') {
    blocks.push({ type: 'text', content: '' });
  }

  return (
    <article className="aw-msg aw-msg--ai aw-animate-slide-up" aria-label="AI response">
      <AIAvatar />
      <div className="aw-ai-body">
        {blocks.map((block, i) => {

          // ── Action group: compact pill with step log ─────────────────────
          if (block.type === 'action_group') {
            const count   = block.actions!.length;
            const lastRaw = block.actions![count - 1];
            const running = message.isStreaming && i === blocks.length - 1;
            let lbl = lastRaw.replace(/\*\*/g, '').trim();
            if      (lbl.startsWith('⚠️'))        lbl = 'Recovering…';
            else if (lbl.startsWith('observe'))    lbl = 'Observing page…';
            else if (lbl.includes('✓'))             lbl = lbl.split('✓')[0].trim();
            else if (lbl.includes('✗'))             lbl = lbl.split('✗')[0].trim();
            else                                    lbl = lbl.split('\n')[0];
            const label = running ? lbl : `${count} action${count > 1 ? 's' : ''} completed`;
            return (
              <details key={i} className="aw-block aw-block--actions" open={running}>
                <summary className="aw-block__pill">
                  <span className="aw-block__pill-icon">
                    {running
                      ? <span className="aw-spinner aw-spinner--xs" />
                      : <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                    }
                  </span>
                  <span className={`aw-block__pill-label${running ? ' aw-text-pulse' : ''}`}>{label}</span>
                  <svg className="aw-block__pill-chevron" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
                </summary>
                <div className="aw-block__steps">
                  {block.actions!.map((a, j) => {
                    const isDone = a.includes('✓');
                    const isErr  = a.includes('✗') || a.startsWith('⚠️');
                    const clean  = a.replace(/\*\*/g, '').replace(/[✓✗]/g, '').trim();
                    return (
                      <div key={j} className={`aw-step${isDone ? ' aw-step--done' : isErr ? ' aw-step--err' : ''}`}>
                        <span className="aw-step__dot" />
                        <span className="aw-step__text">{clean}</span>
                      </div>
                    );
                  })}
                </div>
              </details>
            );
          }

          // ── Plan / reasoning: left-border block ──────────────────────────
          if (block.type === 'plan') {
            return (
              <details key={i} className="aw-block aw-block--plan" open>
                <summary className="aw-block__pill">
                  <span className="aw-block__pill-icon">
                    <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/>
                    </svg>
                  </span>
                  <span className="aw-block__pill-label">Reasoning</span>
                  <svg className="aw-block__pill-chevron" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
                </summary>
                <div className="aw-block__plan-body" dangerouslySetInnerHTML={{ __html: fm(block.content) }}/>
              </details>
            );
          }

          // ── Text: plain prose ─────────────────────────────────────────────
          const isLast = i === blocks.length - 1;
          const cursor = message.isStreaming && isLast && !!block.content;
          if (!block.content && !cursor) return null;
          return (
            <div key={i} className="aw-block aw-block--text">
              <div dangerouslySetInnerHTML={{ __html: fm(block.content) }}/>
              {cursor && <span className="aw-cursor" aria-hidden="true"/>}
            </div>
          );
        })}
        {message.agentQuestion && !answered && (
          <AgentQuestion q={message.agentQuestion.question} opts={message.agentQuestion.options} onAnswer={handleAnswer}/>
        )}
        {message.agentQuestion && answered && <p className="aw-answered">✓ Sent — continuing…</p>}
      </div>
      {!message.isStreaming && message.content && <CopyBtn text={message.content} />}
    </article>
  );
}

// ── Agent question ────────────────────────────────────────────────────────────

function AgentQuestion({ q, opts, onAnswer }: { q: string; opts: string[]; onAnswer: (a: string) => void }) {
  const [text, setText] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, []);
  const go = (v: string) => { if (v.trim()) onAnswer(v.trim()); };
  return (
    <div ref={ref} className="aw-agent-question aw-animate-slide-up" role="group">
      <div className="aw-agent-question__header">
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="aw-agent-question__icon"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
        <span className="aw-agent-question__label">Needs input</span>
      </div>
      <p className="aw-agent-question__text">{q}</p>
      {opts.length > 0 && (
        <div className="aw-agent-question__options">{opts.map(o => <button key={o} type="button" className="aw-agent-question__option" onClick={() => go(o)}>{o}</button>)}</div>
      )}
      <div className="aw-agent-question__input-row">
        <input type="text" className="aw-agent-question__input" placeholder={opts.length > 0 ? 'Or type…' : 'Type your answer…'} value={text} onChange={e => setText(e.target.value)} onKeyDown={e => e.key === 'Enter' && go(text)} autoFocus aria-label="Answer"/>
        <button type="button" className="aw-agent-question__send" onClick={() => go(text)} disabled={!text.trim()} aria-label="Send">
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
        </button>
      </div>
    </div>
  );
}

// ── Helpers ───────────────────────────────────────────────────────────────────

type Block = { type: 'text' | 'plan' | 'action_group'; content: string; actions?: string[] };

function parseBlocks(raw: string): Block[] {
  if (!raw) return [];
  const out: Block[] = [];
  const re = /:::(action|plan)\n([\s\S]*?)(?:\n:::|$)/g;
  let last = 0, m;
  while ((m = re.exec(raw)) !== null) {
    if (m.index > last) { const t = raw.slice(last, m.index).trim(); if (t) out.push({ type: 'text', content: t }); }
    if (m[1] === 'action') {
      const prev = out[out.length - 1];
      if (prev?.type === 'action_group') prev.actions!.push(m[2].trim());
      else out.push({ type: 'action_group', content: '', actions: [m[2].trim()] });
    } else out.push({ type: 'plan', content: m[2].trim() });
    last = re.lastIndex;
  }
  if (last < raw.length) { const t = raw.slice(last).trim(); if (t) out.push({ type: 'text', content: t }); }
  return out;
}

function esc(s: string) {
  return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

function fm(raw: string): string {
  if (!raw) return '';
  let h = esc(raw);
  h = h.replace(/```(\w*)\n?([\s\S]*?)```/g, (_,l,c) => `<pre class="aw-code-block"><code class="aw-code${l?' language-'+l:''}">${c.trim()}</code></pre>`);
  h = h.replace(/`([^`]+)`/g, '<code class="aw-inline-code">$1</code>');
  h = h.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
  h = h.replace(/(?<!\w)\*(.*?)\*(?!\w)/g, '<em>$1</em>');
  h = h.replace(/^### (.+)$/gm, '<h3 class="aw-md-h3">$1</h3>');
  h = h.replace(/^## (.+)$/gm,  '<h2 class="aw-md-h2">$1</h2>');
  h = h.replace(/^# (.+)$/gm,   '<h1 class="aw-md-h1">$1</h1>');
  h = h.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '<a href="$2" class="aw-md-link" target="_blank" rel="noopener noreferrer">$1</a>');
  h = h.replace(/(^[*-] .+$(\n^[*-] .+$)*)/gm, b => `<ul class="aw-md-ul">${b.split('\n').map(l=>`<li class="aw-md-li">${l.replace(/^[*-] /, '')}</li>`).join('')}</ul>`);
  h = h.replace(/(^\d+\. .+$(\n^\d+\. .+$)*)/gm, b => `<ol class="aw-md-ol">${b.split('\n').map(l=>`<li class="aw-md-li">${l.replace(/^\d+\. /, '')}</li>`).join('')}</ol>`);
  h = h.replace(/\n\n+/g, '</p><p class="aw-md-p">');
  h = `<p class="aw-md-p">${h}</p>`;
  h = h.replace(/\n/g, '<br />');
  h = h.replace(/<p class="aw-md-p">(<(?:ul|ol|h[1-3]|pre)[^>]*>)/g, '$1');
  h = h.replace(/(<\/(?:ul|ol|h[1-3]|pre)>)<\/p>/g, '$1');
  h = h.replace(/<p class="aw-md-p"><\/p>/g, '').replace(/<p class="aw-md-p"><br \/><\/p>/g, '');
  return h;
}
