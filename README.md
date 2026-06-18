<div align="center">

# Arc-Wise

### AI-Native Browser Companion — Open Source

**Analyze pages · Automate tasks · Bring your own API keys**

[![License: MIT](https://img.shields.io/badge/License-MIT-violet.svg)](https://opensource.org/licenses/MIT)
[![Chrome Web Store](https://img.shields.io/badge/Chrome-Extension-4285F4?logo=googlechrome&logoColor=white)](https://chrome.google.com/webstore)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

</div>

---

Arc-Wise is an open-source AI browser extension built for Chrome (Manifest V3), visually optimized for **Arc browser**. It brings Comet-style agentic browsing — page analysis, intelligent automation, and natural language actions — as an extension anyone can install, extend, and self-host.

> **Zero-knowledge BYOK architecture** — your API keys are encrypted locally and never leave your browser. No accounts, no backend, no telemetry.

## ✨ Features

### 🧠 Page Intelligence
- **One-click summaries** — TL;DR, key points, ELI5, bullet summary
- **Page Q&A** — ask natural language questions about any webpage
- **Smart selection** — select text → floating toolbar with AI actions (explain, translate, simplify, expand)
- **Content extraction** — extract structured data (tables, prices, contacts) as JSON/CSV
- **Screenshot analysis** — capture and analyze page visuals with multimodal models

### 🤖 Agentic Automation
- **Natural language actions** — "Click Sign In", "Fill the email field", "Scroll to pricing"
- **Multi-step workflows** — chain actions with automatic execution and safety guardrails
- **Action recording** — watch your actions and convert them to replayable automations
- **Self-healing selectors** — multiple selector strategies with intelligent fallbacks

### 🔐 BYOK (Bring Your Own Key)
- **Multi-provider** — OpenAI, Anthropic, Gemini, Ollama, Chrome Gemini Nano, OpenRouter, custom endpoints
- **Encrypted vault** — AES-256-GCM encryption via Web Crypto API
- **Per-task routing** — assign different models to different tasks
- **Usage tracking** — token consumption and cost estimates per provider

### 🎨 Arc-Native Design
- **Glassmorphic UI** — frosted glass panels that match Arc's visual DNA
- **Theme detection** — automatically reads Arc's `--arc-palette-*` CSS variables
- **Dark/light mode** — system preference detection with manual toggle
- **Fluid animations** — spring-based micro-animations throughout

## 🚀 Quick Start

### Prerequisites
- [Node.js](https://nodejs.org/) ≥ 20.0.0
- [pnpm](https://pnpm.io/) ≥ 9.0.0

### Installation

```bash
# Clone the repository
git clone https://github.com/arc-wise/arc-wise.git
cd arc-wise

# Install dependencies
pnpm install

# Start development build (with hot reload)
pnpm dev
```

### Load in Browser

1. Open `chrome://extensions` (or `arc://extensions` in Arc)
2. Enable **Developer mode**
3. Click **Load unpacked**
4. Select the `packages/extension/dist` directory
5. Click the Arc-Wise icon or press `Cmd+Shift+E` to open the side panel

### Configure API Keys

1. Right-click the Arc-Wise icon → **Options**
2. Add your API key for any supported provider
3. (Optional) Set a master password to encrypt your vault
4. Start chatting!

## 🏗️ Architecture

```
arc-wise/
├── packages/
│   ├── core/              # Shared business logic
│   │   ├── providers/     # AI provider adapters (OpenAI, Anthropic, etc.)
│   │   ├── crypto/        # AES-256-GCM encrypted vault
│   │   ├── agent/         # ReAct-based agentic system
│   │   └── utils/         # Streaming, tokenizer, errors
│   └── extension/         # Chrome extension (Manifest V3)
│       ├── service-worker/ # Background orchestrator
│       ├── side-panel/     # React chat UI (glassmorphic)
│       ├── content-scripts/ # Page analysis, DOM agent, floating UI
│       ├── options/        # Settings & BYOK management
│       └── styles/         # Arc-native design system
├── docs/                  # Architecture & guides
└── scripts/               # Build & release tools
```

### Tech Stack

| Layer | Technology |
|:------|:-----------|
| Language | TypeScript (strict mode) |
| Build | Vite |
| UI | React 19 |
| Styling | Vanilla CSS + CSS Custom Properties |
| State | chrome.storage + React Context |
| Crypto | Web Crypto API (AES-256-GCM) |
| Testing | Vitest + Playwright |
| Monorepo | pnpm workspaces |

### Security Model

- **API keys** — encrypted with AES-256-GCM, derived via PBKDF2 (100k rounds), stored in `chrome.storage.local` only
- **Content scripts** — Shadow DOM isolation, CSS Modules (no style leakage)
- **Agent actions** — confirmation required for destructive actions, domain allowlist/blocklist
- **Data privacy** — all data stays in browser, no telemetry without explicit opt-in

## 🔌 Supported AI Providers

| Provider | Models | Notes |
|:---------|:-------|:------|
| **OpenAI** | GPT-4o, o3, o4-mini | Streaming, function calling |
| **Anthropic** | Claude 4, Opus, Sonnet | Extended thinking, tool use |
| **Google Gemini** | Gemini 2.5 Pro/Flash | Multimodal, grounding |
| **Ollama** | Llama, Mistral, Qwen | Local, custom endpoint |
| **Gemini Nano** | On-device | Chrome built-in, zero network |
| **OpenRouter** | 100+ models | Unified API, pay-per-use |
| **Custom** | Any OpenAI-compatible | Self-hosted (vLLM, LM Studio) |

## 🛠️ Development

```bash
# Run dev build with hot reload
pnpm dev

# Build for production
pnpm build

# Run tests
pnpm test

# Type check
pnpm typecheck

# Lint
pnpm lint
```

## 🗺️ Roadmap

- [x] **Phase 1** — Core intelligence (page analysis, BYOK, chat UI)
- [ ] **Phase 2** — Agentic capabilities (DOM automation, workflow engine)
- [ ] **Phase 3** — Ecosystem (plugin API, marketplace, developer tools)

See [ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full technical roadmap.

## 🤝 Contributing

We welcome contributions! Please see [CONTRIBUTING.md](docs/CONTRIBUTING.md) for guidelines.

1. Fork the repo
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## 📄 License

MIT — see [LICENSE](LICENSE) for details.

---

<div align="center">
  <sub>Built with ❤️ by the Arc-Wise community</sub>
</div>
