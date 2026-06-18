# BYOK Guide — Bring Your Own API Key

Arc-Wise uses a **zero-knowledge BYOK architecture**. Your API keys are encrypted locally in your browser and never transmitted to any server. You are in full control.

## How It Works

```
┌─────────────────────────────────────────────────┐
│                Your Browser                      │
│                                                  │
│  ┌──────────────┐    ┌───────────────────────┐  │
│  │ Master       │───▸│ PBKDF2 Key Derivation │  │
│  │ Password     │    │ (100,000 iterations)  │  │
│  └──────────────┘    └───────────┬───────────┘  │
│                                  │              │
│                                  ▼              │
│  ┌──────────────┐    ┌───────────────────────┐  │
│  │ Your API Key │───▸│ AES-256-GCM Encrypt   │  │
│  │ (plaintext)  │    │ (Web Crypto API)      │  │
│  └──────────────┘    └───────────┬───────────┘  │
│                                  │              │
│                                  ▼              │
│                      ┌───────────────────────┐  │
│                      │ chrome.storage.local  │  │
│                      │ (encrypted blob)      │  │
│                      └───────────────────────┘  │
│                                                  │
│  When making API calls:                          │
│  1. Decrypt key in memory                        │
│  2. Inject into Authorization header             │
│  3. Send directly to provider API                │
│  4. Key is never persisted in plaintext          │
└─────────────────────────────────────────────────┘
```

## Supported Providers

### OpenAI

1. Go to [platform.openai.com/api-keys](https://platform.openai.com/api-keys)
2. Click **Create new secret key**
3. Give it a name (e.g., "Arc-Wise")
4. Copy the key (starts with `sk-`)
5. Paste in Arc-Wise → Options → API Keys → OpenAI

**Recommended models**: `gpt-4o` (best balance), `gpt-4o-mini` (fast + cheap)

### Anthropic

1. Go to [console.anthropic.com/settings/keys](https://console.anthropic.com/settings/keys)
2. Click **Create Key**
3. Copy the key (starts with `sk-ant-`)
4. Paste in Arc-Wise → Options → API Keys → Anthropic

**Recommended models**: `claude-sonnet-4-20250514` (best balance), `claude-haiku` (fast)

### Google Gemini

1. Go to [aistudio.google.com/apikey](https://aistudio.google.com/apikey)
2. Click **Create API Key**
3. Copy the key
4. Paste in Arc-Wise → Options → API Keys → Gemini

**Recommended models**: `gemini-2.5-flash` (fast + multimodal), `gemini-2.5-pro` (powerful)

### Ollama (Local)

1. Install [Ollama](https://ollama.com)
2. Pull a model: `ollama pull llama3.2`
3. Ollama runs on `http://localhost:11434` by default
4. In Arc-Wise → Options → API Keys → Ollama, set the endpoint URL
5. No API key needed for local Ollama

**Recommended models**: `llama3.2` (general), `qwen2.5-coder` (code)

### Chrome Gemini Nano (On-Device)

1. Chrome's built-in AI requires no API key
2. Go to `chrome://flags/#optimization-guide-on-device-model`
3. Enable the flag and restart Chrome
4. Arc-Wise will auto-detect Gemini Nano availability

**Note**: Gemini Nano runs entirely on your device — zero network calls, maximum privacy.

### OpenRouter

1. Go to [openrouter.ai/keys](https://openrouter.ai/keys)
2. Create a key
3. Paste in Arc-Wise → Options → API Keys → OpenRouter

**Benefit**: Access 100+ models from a single API key with pay-per-use pricing.

### Custom / Self-Hosted

For any OpenAI-compatible endpoint (vLLM, LM Studio, text-generation-webui):

1. In Arc-Wise → Options → API Keys → Custom
2. Set the **Base URL** (e.g., `http://localhost:1234/v1`)
3. Set the API key (if required)
4. Set the model name

## Model Routing

You can assign different models to different tasks for optimal cost/quality balance:

| Task | Suggested Model | Why |
|:-----|:----------------|:----|
| Quick summaries | Gemini Nano / GPT-4o-mini | Fast, cheap |
| Deep Q&A | Claude Sonnet / GPT-4o | Best reasoning |
| Translation | Gemini Nano | On-device, private |
| Code | Claude Sonnet / Qwen Coder | Code-specialized |
| Creative writing | Claude Opus / GPT-4o | Best creativity |
| Agent actions | GPT-4o / Claude Sonnet | Best tool use |

Configure routing in **Options → Model Routing**.

## Security Best Practices

1. **Set a master password** — encrypts your vault. Without it, keys are still isolated in extension storage but not encrypted at rest.
2. **Use scoped API keys** — create keys specifically for Arc-Wise with minimal permissions.
3. **Review permissions** — only grant Arc-Wise access to the sites you need.
4. **Update regularly** — keep Arc-Wise updated for security patches.

## FAQ

**Q: Can Arc-Wise see my API key?**
No. Keys are encrypted with your master password. Even the extension code only decrypts keys temporarily in memory when making API calls.

**Q: What happens if I forget my master password?**
You'll need to re-enter your API keys. We cannot recover encrypted keys — that's the point of zero-knowledge architecture.

**Q: Is my data sent to Arc-Wise servers?**
No. Arc-Wise has no backend. All API calls go directly from your browser to the AI provider.

**Q: Can I use multiple providers simultaneously?**
Yes! Configure model routing to use different providers for different tasks.
