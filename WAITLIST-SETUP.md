# Early-access waitlist setup

This feature uses Azure Static Web Apps managed Azure Functions and an Azure Storage Table.
The landing-page form calls `POST /api/waitlist` on the same origin.
Emails are stored in `PostmortemWaitlist` with creation time and explicit consent.
Do not put storage keys in the repository, browser source, or GitHub Actions workflow.

## Azure setup (one time)

1. Create a **Standard general-purpose v2 Azure Storage account** in your subscription. Azure Storage charges may apply, even if Static Web Apps hosting is Free. Disable public blob access and require HTTPS.
2. In the storage account **Access keys**, copy one **connection string** privately.
3. In Azure Portal, open **Static Web Apps → postmortem → Environment variables** (application settings for backend API), and add `WAITLIST_STORAGE_CONNECTION_STRING` with that connection string. Save.
4. Ensure the Static Web App deployment token / GitHub secret still works. The deployment workflow points `api_location` to `api`.
5. Merge this PR after review. The API gets deployed with the website; it is not live until the deployment succeeds.
6. Test with a non-sensitive email, verify a new record in Azure Storage Explorer under Tables → `PostmortemWaitlist`, and submit again to confirm idempotent behavior.

## Local development

From `api/` run `npm install` then `npm test`.
For a local Azure Functions host, copy your private connection string into `api/local.settings.json` (gitignored) under `Values.WAITLIST_STORAGE_CONNECTION_STRING`; run Functions Core Tools. Do not commit the file.

## Privacy and operation

- Only email address, consent, and signup time are stored. There is **no** notification email or export dashboard yet.
- The honeypot discourages simple bots but is **not** a full rate limiter. Apply Azure Front Door/WAF or an application-level throttle before broad promotion.
- Use a dedicated storage account/key with rotation; review costs, access controls, and retention/deletion workflow before soliciting signups widely.
- On configuration/service failure the endpoint returns 503; it never claims a registration succeeded if storage failed.
- No incident notes are transmitted by this waitlist form. The incident demo remains local.
