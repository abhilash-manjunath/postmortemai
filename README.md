# PostmortemAI

A responsive static landing page for an AI-assisted incident postmortem service.

## Current status

**Early MVP.** The early-access waitlist is backed by Azure Functions and Azure Table Storage. A stateless AI-assisted report generator is implemented as a private beta, disabled until configured. A local deterministic preview remains available. A separate developer v1 API supports organization keys, manually provisioned entitlements and persistent monthly attempt quotas; it is disabled by default. Persistent report history and payments are future milestones. Prices are hypothetical.

## Run locally

Open `index.html`, or run `python3 -m http.server 8080` and visit http://localhost:8080.

## Developer API

See [API documentation](api-docs.html) for request and response examples, private-beta authentication, usage limits, secure Python and Node.js integration examples, and planned paid API access. The [OpenAPI 3.1 contract](openapi.json) describes both the beta and gated v1 endpoints; it does not advertise an active subscription. See [DEVELOPER-SETUP.md](DEVELOPER-SETUP.md) for operator provisioning and limitations.

## Docker and Kubernetes

The full site and HTTP API can also run in a non-root Node.js 22 Docker image. [Container and ACR setup](CONTAINER-SETUP.md) documents the independent GitHub Actions build/publish pipeline, runtime settings and a future Kubernetes deployment template. The current Azure Static Web Apps workflow remains intact.

## Azure Static Web Apps

Production deployment uses `.github/workflows/ci.yml`, with PR validation and deployment from `main`.
See [WAITLIST-SETUP.md](WAITLIST-SETUP.md) for the API and storage provisioning required for waitlist registration.

## Security

The local preview processes notes entirely in the browser. The private AI beta sends explicitly consented sanitized notes to an approved Azure OpenAI deployment; no incident storage is implemented. Never submit secrets or confidential data. Review every claim before sharing. See [AI-SETUP.md](AI-SETUP.md) for activation, safety, quota and testing details.
