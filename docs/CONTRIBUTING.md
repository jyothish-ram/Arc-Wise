# Contributing to Arc-Wise

Thank you for your interest in contributing to Arc-Wise! This document provides guidelines and information to help you get started.

## 📋 Code of Conduct

Be respectful, inclusive, and constructive. We're building something together.

## 🏗️ Development Setup

### Prerequisites

- **Node.js** ≥ 20.0.0
- **pnpm** ≥ 9.0.0
- **Chrome** or **Arc** browser for testing

### Getting Started

```bash
# Fork and clone
git clone https://github.com/YOUR_USERNAME/arc-wise.git
cd arc-wise

# Install dependencies
pnpm install

# Start dev build
pnpm dev
```

### Loading the Extension

1. Navigate to `chrome://extensions` (or `arc://extensions`)
2. Enable **Developer mode** (top right toggle)
3. Click **Load unpacked**
4. Select `packages/extension/dist`

## 📁 Project Structure

```
packages/
├── core/          # Shared business logic (providers, crypto, agent)
└── extension/     # Chrome extension (Manifest V3)
```

### Package Responsibilities

- **`@arc-wise/core`** — AI provider adapters, encrypted vault, agent system, shared types. No browser extension APIs here (for testability).
- **`@arc-wise/extension`** — Everything Chrome-specific: manifest, service worker, content scripts, React UI.

## 🎨 Design Guidelines

### CSS Rules

- **Vanilla CSS only** — no Tailwind, no CSS-in-JS
- **CSS Custom Properties** for all colors, spacing, and sizes
- **Arc integration** — use `var(--arc-palette-*, fallback)` pattern
- **CSS Modules** for content script styles (prevent host page conflicts)
- **Shadow DOM** for all UI injected into host pages

### Component Patterns

- React functional components with hooks
- Props interfaces defined and exported
- JSDoc comments on all public components
- Accessibility: proper ARIA attributes, keyboard navigation

### Styling Checklist

- [ ] Uses CSS custom properties (no hardcoded colors)
- [ ] Supports dark and light modes
- [ ] Respects `prefers-reduced-motion`
- [ ] Works at narrow widths (280px minimum for side panel)

## 🧪 Testing

```bash
# Run all tests
pnpm test

# Run tests for a specific package
pnpm --filter @arc-wise/core test

# Type check everything
pnpm typecheck
```

### What to Test

- **Core package**: Unit tests for providers, vault, agent logic
- **Extension**: Integration tests for message routing, content script behavior
- **E2E**: Playwright tests for critical user flows

## 📝 Commit Guidelines

We follow [Conventional Commits](https://www.conventionalcommits.org/):

```
feat: add Anthropic provider adapter
fix: vault auto-lock not triggering after timeout
docs: update BYOK guide with Ollama instructions
style: adjust glass panel border opacity
refactor: extract streaming parser to shared util
test: add unit tests for provider registry
chore: update TypeScript to 5.7
```

### Scopes

Use package names as scopes when relevant:

```
feat(core): add provider health monitoring
fix(extension): side panel not opening in Chrome
style(extension): glassmorphism hover states
```

## 🔀 Pull Request Process

1. **Branch from `main`** — use descriptive branch names (`feature/`, `fix/`, `docs/`)
2. **Keep PRs focused** — one feature or fix per PR
3. **Update tests** — add or update tests for your changes
4. **Update docs** — if your change affects user-facing behavior
5. **Pass CI** — all checks must be green before merge

### PR Template

```markdown
## What

Brief description of what this PR does.

## Why

Why is this change needed?

## How

Technical approach and key decisions.

## Testing

How was this tested?

## Screenshots

If UI changes, include before/after screenshots.
```

## 🏷️ Issue Labels

| Label | Description |
|:------|:------------|
| `good first issue` | Great for newcomers |
| `help wanted` | Community help appreciated |
| `bug` | Something isn't working |
| `feature` | New feature request |
| `provider` | AI provider related |
| `ui` | User interface related |
| `agent` | Agentic system related |
| `security` | Security related |

## 💡 Feature Requests

Open an issue with the `feature` label. Include:
- **Use case** — what problem does this solve?
- **Proposed solution** — how should it work?
- **Alternatives** — what else did you consider?

## 🔐 Security

If you discover a security vulnerability, please do NOT open a public issue. Instead, email security@arc-wise.dev with details.

## 📄 License

By contributing, you agree that your contributions will be licensed under the MIT License.
