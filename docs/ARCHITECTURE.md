# Architecture

This document describes the technical architecture of Arc-Wise.

## System Overview

Arc-Wise is a Chrome extension (Manifest V3) organized as a TypeScript monorepo. It runs entirely in the browser with no backend dependencies.

```
┌─────────────────────────────────────────────────────────────┐
│                    Browser Process                           │
│                                                              │
│  ┌─────────────────────────────────────────────────────────┐│
│  │              Arc-Wise Extension                          ││
│  │                                                          ││
│  │  ┌──────────────┐  ┌───────────┐  ┌──────────────────┐ ││
│  │  │Service Worker │◄─┤ Messages  ├─►│  Side Panel (UI) │ ││
│  │  │(Orchestrator) │  └───────────┘  │  React 19 App    │ ││
│  │  └──────┬───────┘                  └──────────────────┘ ││
│  │         │                                                ││
│  │    ┌────┴────┐                                           ││
│  │    │         │                                           ││
│  │    ▼         ▼                                           ││
│  │  ┌─────┐  ┌──────────────┐  ┌──────────┐  ┌──────────┐││
│  │  │Vault│  │Content Script│  │ Options  │  │Offscreen │││
│  │  │Crypto│  │(DOM Agent)   │  │ Page     │  │Document  │││
│  │  └─────┘  └──────────────┘  └──────────┘  └──────────┘││
│  └─────────────────────────────────────────────────────────┘│
│                                                              │
│  ┌──────────────────┐                                        │
│  │   Active Tab      │ ◄── Content scripts inject here       │
│  │   (Web Page)      │                                        │
│  └──────────────────┘                                        │
└─────────────────────────────────────────────────────────────┘
         │
         │ HTTPS (direct, BYOK headers)
         ▼
  ┌──────────────┐
  │ AI Providers │
  │ (User's keys)│
  └──────────────┘
```

## Package Architecture

### `@arc-wise/core`

Pure TypeScript business logic with no browser extension dependencies. Designed for testability.

```
core/
├── providers/     # AI provider adapters
│   ├── base.ts    # Abstract AIProvider interface
│   ├── openai.ts  # OpenAI adapter
│   ├── ...        # Other providers
│   └── registry.ts # Provider routing & health
├── crypto/
│   ├── vault.ts   # AES-256-GCM encrypted storage
│   └── key-derivation.ts # PBKDF2
├── agent/
│   ├── planner.ts # ReAct task decomposition
│   ├── executor.ts # Tool execution loop
│   ├── tools.ts   # DOM tool definitions
│   └── memory.ts  # Conversation memory
├── utils/
│   ├── streaming.ts # SSE parser
│   ├── tokenizer.ts # Token estimation
│   └── errors.ts    # Custom error types
└── types.ts       # All shared type definitions
```

### `@arc-wise/extension`

The Chrome extension itself. Depends on `@arc-wise/core`.

```
extension/
├── service-worker/
│   ├── index.ts           # Event registration
│   ├── message-router.ts  # Type-safe message handling
│   └── ai-orchestrator.ts # Provider orchestration
├── side-panel/
│   ├── App.tsx            # Root React component
│   ├── components/        # Chat, command palette, etc.
│   └── hooks/             # useAI, useArcTheme, etc.
├── content-scripts/
│   ├── page-analyzer.ts   # Content extraction
│   ├── selection-toolbar.ts # Floating AI toolbar
│   ├── floating-bar.ts    # Bottom command bar
│   └── accessibility.ts   # A11y tree parser
├── options/
│   ├── App.tsx            # Settings root
│   └── pages/             # API keys, routing, etc.
└── styles/
    ├── design-tokens.css  # Arc-aware CSS variables
    ├── glassmorphism.css  # Glass effect system
    └── animations.css     # Micro-animations
```

## Message Flow

All communication between extension components uses `chrome.runtime.sendMessage` / `chrome.runtime.onMessage` with typed message objects (discriminated unions).

### Chat Flow
```
User types message → Side Panel → Service Worker → AI Provider
                                                      ↓
User sees response ← Side Panel ← Service Worker ← SSE Stream
```

### Agent Flow
```
User: "Click the Sign In button"
  → Side Panel → Service Worker (AgentPlanner.plan())
  → Service Worker → AI Provider (generate plan)
  → Service Worker → Content Script (execute DOM action)
  → Content Script → DOM (click element)
  → Content Script → Service Worker (action result)
  → Service Worker → Side Panel (update UI)
```

## Security Architecture

### Vault (Key Storage)

```
Master Password
    ↓
PBKDF2 (100k iterations, SHA-256, random salt)
    ↓
AES-256-GCM Key
    ↓
Encrypt/Decrypt API keys
    ↓
Store encrypted blob in chrome.storage.local
```

The vault auto-locks after a configurable timeout. When locked, API keys cannot be accessed without re-entering the master password.

### Content Script Isolation

- **Shadow DOM**: All injected UI (toolbar, floating bar) uses Shadow DOM to prevent style conflicts with host pages
- **CSS Modules**: Content script styles use CSS Modules for scoped class names
- **No eval()**: All dynamic code execution uses sandboxed iframes with postMessage

### Agent Safety

- **Confirmation dialogs** for destructive actions (delete, submit, payment)
- **Domain allowlist/blocklist** for automation
- **Rate limiting** on automated actions
- **Full audit log** of all agent actions

## Design System

### Arc Integration

Arc-Wise detects Arc browser by checking for `--arc-palette-*` CSS variables on `document.documentElement`. When detected, the extension adopts Arc's color palette.

```css
--aw-bg-primary: var(--arc-palette-background, #1a1a2e);
--aw-accent: var(--arc-palette-focus, #7c3aed);
```

### Glassmorphism

All panels use a consistent glass effect:
- Background: `rgba(255, 255, 255, 0.06)`
- Backdrop filter: `blur(20px)`
- Border: `1px solid rgba(255, 255, 255, 0.1)`
- Shadow: `0 8px 32px rgba(0, 0, 0, 0.2)`

### Responsive

The side panel adapts to widths as narrow as 280px (Arc's minimum sidebar width).
