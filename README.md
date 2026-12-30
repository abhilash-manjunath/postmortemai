# PostmortemAI

A responsive static landing page for an AI-assisted incident postmortem service.

## Current status

**Early MVP.** The incident report demo uses local deterministic formatting; AI generation, authentication, and payments are not connected. An Azure Functions-backed early-access waitlist is implemented on a feature branch; it requires Azure Table Storage configuration before signups can be persisted. Prices are hypothetical.

## Run locally

Open `index.html`, or run `python3 -m http.server 8080` and visit http://localhost:8080.

## Azure Static Web Apps

Production deployment uses `.github/workflows/ci.yml`, with PR validation and deployment from `main`.
See [WAITLIST-SETUP.md](WAITLIST-SETUP.md) for the API and storage provisioning required for waitlist registration.

## Security

The demo processes notes entirely within the browser, but never paste secrets or sensitive incident data into untrusted tools. The production application needs authentication, validated AI outputs, and secure data handling.
