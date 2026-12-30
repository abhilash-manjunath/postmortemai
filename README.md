# PostmortemAI

A responsive static landing page for an AI-assisted incident postmortem service.

## Current status

**Early MVP.** The early-access waitlist is backed by Azure Functions and Azure Table Storage. A stateless AI-assisted report generator is implemented as a private beta, disabled until configured. A local deterministic preview remains available. Authentication, persistent report history and payments are future milestones. Prices are hypothetical.

## Run locally

Open `index.html`, or run `python3 -m http.server 8080` and visit http://localhost:8080.

## Azure Static Web Apps

Production deployment uses `.github/workflows/ci.yml`, with PR validation and deployment from `main`.
See [WAITLIST-SETUP.md](WAITLIST-SETUP.md) for the API and storage provisioning required for waitlist registration.

## Security

The local preview processes notes entirely in the browser. The private AI beta sends explicitly consented sanitized notes to an approved Azure OpenAI deployment; no incident storage is implemented. Never submit secrets or confidential data. Review every claim before sharing. See [AI-SETUP.md](AI-SETUP.md) for activation, safety, quota and testing details.
