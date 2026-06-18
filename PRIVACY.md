**Arc-Wise Privacy Policy**

**Last Updated:** June 19, 2026

## 1. Data Collection and Storage
Arc-Wise is designed as a local-first, Bring-Your-Own-Key (BYOK) extension. We do not operate any backend servers, and we do not collect, store, or sell any of your personal data. 

- **API Keys:** Your third-party API keys (OpenAI, Anthropic, Google, etc.) are encrypted and stored locally on your device using Chrome's local storage API. They are never transmitted anywhere except directly to the respective AI provider when you make a request.
- **Chat History:** Your conversation history, settings, and preferences are stored entirely locally on your device.

## 2. Data Transmission
When you use Arc-Wise to analyze a webpage or send a message, the extension transmits the relevant website content (text extracts) and your prompts directly to the AI provider you have explicitly configured. This data transmission is governed entirely by the privacy policies of your chosen provider (e.g., OpenAI, Anthropic, Google). 

If you use the built-in local AI (Gemini Nano via the Prompt API), your data never leaves your device and is processed entirely offline.

## 3. Permissions
- **Host Permissions (`<all_urls>`):** Arc-Wise requires this permission to extract the readable text of the active tab you are viewing, so the AI can answer questions about the page. This data is only extracted when you explicitly invoke the extension.
- **Other Permissions:** We use local permissions (`storage`, `scripting`, `sidePanel`, `activeTab`, etc.) solely to provide the core functionality of the AI assistant on your device.

## 4. Contact
Because Arc-Wise is open-source software, you can review the entire source code to verify our data practices at any time in this repository. If you have questions or concerns, please open an issue on GitHub.
