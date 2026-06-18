/**
 * @arc-wise/extension - Action Overlay
 * Renders a visual "glassmorphic" box, simulated cursor, and global takeover blur.
 */

export class ActionOverlay {
  private highlightOverlay: HTMLDivElement | null = null;
  private cursorOverlay: HTMLDivElement | null = null;
  private takeoverOverlay: HTMLDivElement | null = null;
  private currentTimeout: ReturnType<typeof setTimeout> | null = null;
  private cursorVisible = false;

  constructor() {
    // Only create overlays in a browser environment
    if (typeof document !== 'undefined') {
      this.createOverlays();
    }
  }

  private createOverlays() {
    // Inject animation styles
    const style = document.createElement('style');
    style.textContent = `
      @keyframes aw-takeover-pulse {
        0% { box-shadow: inset 0 0 60px rgba(124, 58, 237, 0.1); }
        50% { box-shadow: inset 0 0 120px rgba(124, 58, 237, 0.35); }
        100% { box-shadow: inset 0 0 60px rgba(124, 58, 237, 0.1); }
      }
      .aw-takeover-active {
        animation: aw-takeover-pulse 4s infinite ease-in-out;
      }
      @keyframes aw-cursor-click {
        0% { transform: scale(1); }
        50% { transform: scale(0.85); }
        100% { transform: scale(1); }
      }
      .aw-cursor-clicking svg {
        animation: aw-cursor-click 0.3s ease-in-out;
      }
    `;
    document.head.appendChild(style);

    // 1. Takeover Global Blur Overlay
    this.takeoverOverlay = document.createElement('div');
    this.takeoverOverlay.className = 'aw-takeover-active';
    Object.assign(this.takeoverOverlay.style, {
      position: 'fixed',
      top: '0',
      left: '0',
      width: '100vw',
      height: '100vh',
      pointerEvents: 'auto',
      zIndex: '2147483645',
      display: 'none',
      opacity: '0',
      background: 'rgba(10, 10, 14, 0.15)',
      backdropFilter: 'blur(4px)',
      WebkitBackdropFilter: 'blur(4px)',
      transition: 'opacity 0.5s cubic-bezier(0.4, 0, 0.2, 1)',
      border: 'none',
      boxSizing: 'border-box'
    });

    // 2. Highlight Overlay
    this.highlightOverlay = document.createElement('div');
    Object.assign(this.highlightOverlay.style, {
      position: 'absolute',
      pointerEvents: 'none',
      zIndex: '2147483646',
      display: 'none',
      border: '2px solid rgba(124, 58, 237, 0.9)',
      backgroundColor: 'rgba(124, 58, 237, 0.15)',
      backdropFilter: 'blur(1px)',
      borderRadius: '6px',
      boxShadow: '0 0 25px rgba(124, 58, 237, 0.6), inset 0 0 12px rgba(124, 58, 237, 0.3)',
      transition: 'all 0.4s cubic-bezier(0.34, 1.56, 0.64, 1)',
    });

    // Label for highlight
    const label = document.createElement('div');
    Object.assign(label.style, {
      position: 'absolute',
      top: '-26px',
      left: '-2px',
      backgroundColor: 'rgba(124, 58, 237, 0.95)',
      color: '#fff',
      padding: '4px 8px',
      fontSize: '12px',
      fontFamily: 'system-ui, -apple-system, sans-serif',
      borderRadius: '6px',
      whiteSpace: 'nowrap',
      fontWeight: '600',
      boxShadow: '0 2px 8px rgba(0,0,0,0.2)',
    });
    label.className = 'aw-action-label';
    this.highlightOverlay.appendChild(label);

    // 3. Cursor Overlay
    this.cursorOverlay = document.createElement('div');
    this.cursorOverlay.innerHTML = `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M5 3L19 12L12 14L9 21L5 3Z" fill="rgba(124, 58, 237, 0.95)" stroke="white" stroke-width="2" stroke-linejoin="round"/>
    </svg>`;
    Object.assign(this.cursorOverlay.style, {
      position: 'absolute',
      pointerEvents: 'none',
      zIndex: '2147483647',
      display: 'none',
      transition: 'top 0.4s cubic-bezier(0.25, 1, 0.5, 1), left 0.4s cubic-bezier(0.25, 1, 0.5, 1), opacity 0.2s ease',
      opacity: '0',
      filter: 'drop-shadow(0 4px 8px rgba(0,0,0,0.4))',
      transformOrigin: 'top left'
    });

    document.body.appendChild(this.takeoverOverlay);
    document.body.appendChild(this.highlightOverlay);
    document.body.appendChild(this.cursorOverlay);
  }

  public startTakeover() {
    if (!this.takeoverOverlay) return;
    this.takeoverOverlay.style.display = 'block';
    // Trigger reflow
    void this.takeoverOverlay.offsetWidth;
    this.takeoverOverlay.style.opacity = '1';
  }

  public endTakeover() {
    if (!this.takeoverOverlay) return;
    this.takeoverOverlay.style.opacity = '0';
    setTimeout(() => {
      if (this.takeoverOverlay) this.takeoverOverlay.style.display = 'none';
    }, 600);
  }

  /**
   * Visually highlights an element and animates a simulated cursor to it.
   */
  public async animateAction(element: Element, actionName: string = 'AI Action'): Promise<void> {
    if (!this.highlightOverlay || !this.cursorOverlay || !element) return;
    
    const rect = element.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const scrollTop = window.pageYOffset || document.documentElement.scrollTop;
    const scrollLeft = window.pageXOffset || document.documentElement.scrollLeft;
    
    const targetTop = rect.top + scrollTop;
    const targetLeft = rect.left + scrollLeft;

    // 1. Move cursor to target
    this.cursorOverlay.style.display = 'block';
    // If not visible yet, instantly place it somewhere nearby or center screen to fly from
    if (!this.cursorVisible) {
      this.cursorOverlay.style.transition = 'none';
      this.cursorOverlay.style.top = `${targetTop + window.innerHeight / 2}px`;
      this.cursorOverlay.style.left = `${targetLeft + window.innerWidth / 2}px`;
      void this.cursorOverlay.offsetWidth;
      this.cursorOverlay.style.transition = 'top 0.4s cubic-bezier(0.34, 1.56, 0.64, 1), left 0.4s cubic-bezier(0.34, 1.56, 0.64, 1), opacity 0.3s ease';
      this.cursorOverlay.style.opacity = '1';
      this.cursorVisible = true;
    }

    // Animate to center of element
    this.cursorOverlay.style.top = `${targetTop + rect.height / 2}px`;
    this.cursorOverlay.style.left = `${targetLeft + rect.width / 2}px`;

    // Wait for cursor to fly there
    await new Promise(r => setTimeout(r, 400));

    // 2. Add click animation to cursor
    this.cursorOverlay.classList.add('aw-cursor-clicking');
    setTimeout(() => this.cursorOverlay?.classList.remove('aw-cursor-clicking'), 300);

    // 3. Highlight the element
    Object.assign(this.highlightOverlay.style, {
      top: `${targetTop - 4}px`,
      left: `${targetLeft - 4}px`,
      width: `${rect.width + 8}px`,
      height: `${rect.height + 8}px`,
      display: 'block',
      opacity: '1',
    });

    const label = this.highlightOverlay.querySelector('.aw-action-label') as HTMLDivElement;
    if (label) {
      label.textContent = `✦ ${actionName}`;
    }

    if (this.currentTimeout !== null) {
      window.clearTimeout(this.currentTimeout);
    }

    this.currentTimeout = window.setTimeout(() => {
      if (this.highlightOverlay) {
        this.highlightOverlay.style.opacity = '0';
        setTimeout(() => {
          if (this.highlightOverlay) this.highlightOverlay.style.display = 'none';
        }, 300);
      }
      if (this.cursorOverlay) {
        this.cursorOverlay.style.opacity = '0';
        setTimeout(() => {
          if (this.cursorOverlay) {
            this.cursorOverlay.style.display = 'none';
            this.cursorVisible = false;
          }
        }, 300);
      }
    }, 1500);
  }

  // Backwards compatibility for the old highlight method
  public highlight(element: Element, actionName: string = 'AI Action', _durationMs: number = 1500) {
    void this.animateAction(element, actionName);
  }

  public draw(element: Element, actionName: string = 'AI Action') {
    void this.animateAction(element, actionName);
  }
}

// Export a singleton instance
export const actionOverlay = new ActionOverlay();
