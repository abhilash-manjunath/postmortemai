# Deploy PostmortemAI to Azure Static Web Apps Free

## Deploy the static site
1. In [Azure Portal](https://portal.azure.com), create a **Static Web App** and choose the **Free** hosting plan.
2. Choose **GitHub** as the source, select `abhilash-manjunath/postmortemai`, and select branch `main`.
3. Choose build preset **Custom**, app location `/`, leave API location blank, and use output location `/` (or blank if Azure's portal indicates no build output).
4. The portal may create its own GitHub Actions workflow and deployment secret. **Use only one active deployment workflow**: if Azure generated a workflow, disable/delete the repository's starter `.github/workflows/azure-static-web-apps.yml` or use the existing workflow instead.
5. To use the *existing* workflow, set repository Actions secret `AZURE_STATIC_WEB_APPS_API_TOKEN` to the Static Web App deployment token from Azure. Then create repository Actions variable `AZURE_STATIC_WEB_APP_READY` with value `true`. Push to `main` or run the workflow manually.
6. Find the `*.azurestaticapps.net` URL on the Azure resource Overview. Test desktop/mobile and verify the incident demo works.

## Costs and production readiness
The static site can fit within Azure Static Web Apps' Free plan. Domain registration and any future back-end/API/database/AI services may cost extra.

The landing page is not an operational SaaS. It has no live model integration, signup storage, or billing. Replace the early-access placeholder with a working form before advertising signups.
