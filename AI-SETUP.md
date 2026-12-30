# Postmortem AI private beta

The local preview remains free, works in the browser, and never sends notes over the network. AI is off by default. The new POST /api/postmortem endpoint accepts only explicitly consented, sanitized text and requires a private beta access code.

## Before enabling

1. Confirm you have an approved Azure OpenAI resource, a compatible model deployment with structured outputs support, appropriate region/data handling, and an acceptable cost budget. Do not create paid resources or enable public traffic automatically.
2. In the Static Web App, set these **server-side application settings** (not GitHub files, browser code, or chat):

| Name | Value |
|---|---|
| POSTMORTEM_AI_ENABLED | true (only after the other settings and checks are ready) |
| AZURE_OPENAI_ENDPOINT | Your Azure resource URL, e.g. https://your-resource.openai.azure.com |
| AZURE_OPENAI_DEPLOYMENT | Your compatible model deployment name (not necessarily a model ID) |
| AZURE_OPENAI_API_KEY | Resource API key, stored as a secret |
| POSTMORTEM_BETA_CODE | Random private code, 16-256 characters; share securely only with invited testers |

Use an Azure deployment supporting strict Chat Completions structured outputs and max_completion_tokens (for example a compatible GPT-4.1 model deployment). See [Azure structured outputs](https://learn.microsoft.com/en-us/azure/ai-services/openai/how-to/structured-outputs) and [Azure v1 API](https://learn.microsoft.com/en-us/azure/ai-foundry/foundry-models/how-to/use-chat-completions).

Set a provider-side quota and cost alerts before enabling. The in-memory limit is 10 generation attempts per hour and one active generation per warm Functions instance. It resets when instances restart and is **not** a global quota, identity system, or hard spending cap. Enable private beta only; production access requires real authentication, centralized quotas, rate limiting and a privacy review.

Limits: 30-12,000 input characters, 100 non-empty lines, 50 KB JSON body, 1,600 maximum completion tokens, 25-second upstream timeout, no automatic retry. Obvious credential patterns are rejected, not guaranteed redacted. Never paste secrets, personal data, confidential incident logs, or other data without permission. The server does not write incident notes or reports to storage, and avoids logging their contents; Azure provider and platform retention policies still apply. Do not configure logging to capture the beta access-code header or request bodies.

## Test locally

From the project root, install API dependencies if needed:

    cd api
    npm install
    npm test

The tests use a mock provider, so no API key, live requests, or Azure spending is needed. Frontend interaction tests use a mocked DOM and fetch.

Open index.html to try the local workflow and edit/export Markdown. For the real API, use Azure Functions Core Tools plus the Static Web Apps CLI or an approved deployed environment. Keep api/local.settings.json out of Git. Configure the values locally only if testing with approved Azure credentials; never paste credentials into a chat. The private beta is disabled with missing or invalid configuration.

## Deployment smoke test

After PR review and merge, confirm the existing landing page and waitlist continue working. With AI disabled, POST requests return 503 and do not call the model. Once authorized and configured, test fictional sanitized notes: wrong code returns 403; no consent returns 400; valid input returns an editable draft with source line references, hypotheses, open questions and unassigned proposed actions. Confirm markdown export contains your edited text. Check the Azure metrics for one inference request and applicable usage; avoid testing with real incident logs. Turn off POSTMORTEM_AI_ENABLED if unexpected charges/errors occur.

Every report is an unverified draft. The model cannot verify root cause; an engineer checks sources, impact, timelines and action items before publishing.
