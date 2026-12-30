# PostmortemAI

A responsive static landing page for an AI-assisted incident postmortem service.

## Current status

**Concept preview only.** The incident report demo uses local deterministic formatting; AI generation, authentication, payments, and waitlist registration are not connected. Prices are hypothetical.

## Run locally

Open `index.html`, or run `python3 -m http.server 8080` and visit http://localhost:8080.

## Azure Static Web Apps

See [DEPLOY-AZURE.md](DEPLOY-AZURE.md) for setup. The starter GitHub Actions workflow is deliberately gated until Azure credentials exist: set the repository secret `AZURE_STATIC_WEB_APPS_API_TOKEN` and repository variable `AZURE_STATIC_WEB_APP_READY=true` when ready.

If Azure generates its own workflow, retain one deployment workflow and disable the other.

## Security

The demo processes notes entirely within the browser, but never paste secrets or sensitive incident data into untrusted tools. The production application needs authentication, validated AI outputs, and secure data handling.
