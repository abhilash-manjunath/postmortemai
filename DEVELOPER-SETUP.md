# Developer API v1: operator setup (disabled by default)
This is a foundation for a paid, server-to-server API, not a checkout or invoice system. Do not enable it for public customers until billing, tenant onboarding, rate/spend controls, privacy review, and live integration testing are complete.

## Configuration
Use dedicated Azure Table Storage credentials for developer records. The operator CLI and function must access the same table, PostmortemDeveloper. Store credentials only in the local secure environment and Azure application settings (never in source code or browser). Do not enable cloud/request logging of Authorization headers or incident payloads.

- POSTMORTEM_DEVELOPER_STORAGE_CONNECTION_STRING: server-side connection string for developer table access.
- POSTMORTEM_DEVELOPER_API_ENABLED: defaults off; set true only after storage and entitlements are configured and tested.
- POSTMORTEM_AI_ENABLED: defaults off. The POST endpoint requires this and valid Azure OpenAI endpoint, deployment and API key (see AI-SETUP.md). GET usage does not call AI. The beta code is independent; do not configure it unless the shared beta is intended to be available.

## Operator CLI
From api/ after installing dependencies and privately setting the developer storage connection string:

    node scripts/developer-admin.cjs init
    node scripts/developer-admin.cjs entitlement acme-sre 100 2027-02-01
    node scripts/developer-admin.cjs issue-key acme-sre
    node scripts/developer-admin.cjs usage acme-sre 2027-01
    node scripts/developer-admin.cjs revoke-key acme-sre <key-id>

Dates are exclusive at midnight UTC; 2027-02-01 allows access through Jan 31 UTC. The limit is an integer of 1–100,000 generation attempts/calendar month. Set an entitlement only after verifying payment or other authorized access separately. To suspend access, set expiry to a past date. To renew, update expiry and monthly limit; existing month's attempts are preserved. Historical admin usage returns attempt totals, not historical pricing or limits. Organization identifiers are lowercase letters, digits and hyphens (1–40 chars, starting alphanumeric). These are illustrative names/dates, not actual customers.

Issue a new key before revoking the previous key to rotate without downtime. Up to ten simultaneous keys per organization; all share one quota. Keys contain randomly generated 256-bit secrets; only SHA-256 hashes and key IDs are retained. The CLI displays plaintext once. Run issuance privately, do not capture terminal output in logs, and deliver directly through an approved secret manager; lost keys must be revoked and reissued. Do not put keys in URLs or browser code.

## Metering and semantics
- POST /api/v1/postmortem uses the same validated request/Markdown response as the beta but requires Authorization: Bearer <key>.
- GET /api/v1/usage returns only the authenticated organization's current UTC month metrics. It consumes no attempts.
- Conditional same-partition Table Storage transactions couple the entitlement/key version to each increment. A stale key, concurrent reservation or admin update cannot silently overwrite a metering update. Conflicts retry up to five times; storage failures fail closed before provider execution. Already-admitted in-flight work cannot be retroactively revoked.
- Monthly usage rows remain for operator reconciliation; counts are **attempts**, not successful generations, tokens, charges or invoices. Reservation precedes provider invocation; failures or ambiguous responses can consume quota. No idempotency or automatic refund. Do not bill based on these counts until billing policy, reconciliation and failure semantics are implemented.
- Existing temporary per-instance guard (10 attempts/hour and one concurrent) also applies to v1; it is not a cross-instance rate limit or global cost cap. Provider quotas and independent budget controls remain required.
- No notes or generated reports are written to storage. Keep test and production storage separate.

## Before enabling
Run the offline test suite. In separately authorized non-production Azure storage, verify initialization, key creation/rotation, two organizations, parallel quota boundary, storage outage, expiry and monthly rollover. Test with an approved model budget only after configuring the provider. Confirm payment provider, signed/idempotent payment events, entitlement updates, reconciliation, pricing, global cost ceilings and privacy controls before accepting money. No Azure resource, model or payment service is created merely by merging this code.
