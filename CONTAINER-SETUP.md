# Docker, Azure Container Registry and Kubernetes

The original Azure Static Web Apps deployment remains in place. The separate container workflow does not deploy to Azure or Kubernetes. It runs the same frontend and API contracts behind one standalone Node.js 22 HTTP server, reusing the Azure Functions business handlers. No Functions host is needed inside a container.

## Build and run locally

From the repository root (Docker in Linux-container mode):

    docker build --platform linux/amd64 -t postmortemai:local .
    docker run --rm --publish 127.0.0.1:8080:8080 postmortemai:local

Open http://localhost:8080 and http://localhost:8080/api-docs.html. Health checks:

    curl http://localhost:8080/healthz
    curl http://localhost:8080/readyz

The liveness probe checks the process; readiness checks that the server can accept traffic, not that optional AI or storage is enabled. The Docker image uses the unprivileged node user (UID 1000), no credentials are baked in, and only allowlisted frontend files are publicly served. It supports a read-only root filesystem. The standalone server has bounded request bodies, timeouts, explicit method handling and graceful shutdown. TLS should terminate at a trusted reverse proxy/ingress; do not expose the raw port directly to the public internet.

The container dependency lock is in container/package-lock.json and must match api/package.json. It is separate to avoid altering the existing SWA managed Node 20 installation path; the container runs Node 22. To refresh dependency versions, copy api/package.json into container/, run npm install --package-lock-only --ignore-scripts there, remove the temporary duplicate container/package.json, and commit the updated lock. Check the lock against advisories and run all tests before publishing.

Without runtime credentials, the static local preview works, and unconfigured waitlist/AI/developer endpoints return safe errors. To enable storage or AI later, supply server-side settings as runtime secrets, not build arguments or Dockerfile ENV values. See WAITLIST-SETUP.md, AI-SETUP.md and DEVELOPER-SETUP.md. Use separate test storage and reviewed budgets. Do not paste secrets into generated manifests or logs.

## GitHub Actions → ACR (one-time setup)

The workflow .github/workflows/container-acr.yml builds and smoke-tests a Linux AMD64 image on PRs and main. On main only, a second job builds and smoke-tests the exact release image before OIDC sign-in, then pushes the commit-tagged image:

    <registry-login-server>/postmortemai:sha-<full-git-commit>

The tag identifies source revision, but tags are mutable; use the actual printed registry digest for Kubernetes rollbacks and reproducible deployments. The workflow does not publish if ACR_PUSH_ENABLED is unset or false. Manual workflow dispatch on main can publish after configuring it. No long-lived Azure client secret, registry admin account, or Kubernetes credentials are required.

### Existing Azure registry and GitHub identity

Choose an existing registry in your intended subscription. If no ACR exists, decide on tier/region and expected charges before provisioning. Use a dedicated Microsoft Entra application/service principal OR user-assigned managed identity solely for CI. Following Microsoft's GitHub OIDC setup, configure a federated identity credential for:

- Issuer: https://token.actions.githubusercontent.com
- Subject: repo:abhilash-manjunath/postmortemai:ref:refs/heads/main
- Audience: api://AzureADTokenExchange

Assign the narrowest push role at the selected ACR. For traditional RBAC registries, use AcrPush scoped to that registry; for RBAC + ABAC registries use Container Registry Repository Writer with a repository condition restricting it to postmortemai. Do not grant subscription Contributor/Owner or enable the ACR admin account. If registry metadata lookup is denied, add only the required registry-scoped read access; do not widen to subscription access. GitHub-hosted runners must be able to reach the registry (use an authorized self-hosted runner for private endpoints; do not weaken firewall rules). Confirm role assignment and propagation before enabling pushes.

Microsoft reference: https://learn.microsoft.com/en-us/azure/developer/github/connect-from-azure-openid-connect
Registry roles: https://learn.microsoft.com/en-us/azure/container-registry/container-registry-roles

### GitHub repository variables

Settings → Secrets and variables → Actions → Variables. Set the following non-secret identifiers (IDs are not passwords):

| Variable | Value |
| --- | --- |
| ACR_NAME | Existing Azure registry resource name |
| ACR_LOGIN_SERVER | Exact login server shown in ACR, ending in .azurecr.io |
| AZURE_CLIENT_ID | Dedicated CI identity's client/application ID |
| AZURE_TENANT_ID | Azure tenant ID |
| AZURE_SUBSCRIPTION_ID | Subscription containing the registry |
| ACR_PUSH_ENABLED | true only after identity and registry scope are configured |

You can obtain the first two via az acr show --name <registry> --resource-group <group> --query "{name:name,loginServer:loginServer}" -o json after signing in. Protect the main branch and restrict who can edit the workflow. Do not configure publish credentials for pull request refs or fork workflows.

Merge the feature PR only after CI validation. Once OIDC and variables are configured, enable publishing and run Container CI and ACR Publish on main. Look for the published image tag and manifest digest in the workflow summary. Verify in ACR's Repositories → postmortemai. If publishing fails, inspect OIDC trust, registry permission mode, DNS/firewall and role propagation before changing security settings. Existing SWA deployment remains independent.

## Future Kubernetes use

The template in deploy/k8s/example.yaml is deliberately not applied by CI. It includes a Deployment, ClusterIP Service, liveness/readiness probes, resource requests/limits, non-root security context and graceful termination period. Change the example image to the published ACR image referenced by digest. Use a dedicated namespace and configure read-only image-pull access to the registry (AKS kubelet identity using AcrPull or ABAC repository reader, or a separately managed pull secret for other Kubernetes). Configure external HTTPS ingress and runtime secrets separately before exposing the service; the supplied template is internal only.

Set appropriate requests/limits after load testing; replicas share remote Azure Table Storage, not a local disk. Optional secret postmortemai-runtime contains the existing waitlist/AI/developer application settings. AI and developer API are explicitly disabled in this template even if the secret contains those flags. Change these only after setting credentials, live integration tests, access/privacy and spend controls. Probes do not send AI requests. Do not apply the manifest until the real image and cluster context have been reviewed.

No registry, cluster, public ingress, payment service, AI provider or credentials are created by these files.
