# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS dependencies
WORKDIR /app/api
COPY api/package.json ./
COPY container/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production PORT=8080 HOST=0.0.0.0
WORKDIR /app
COPY --from=dependencies --chown=node:node /app/api/node_modules ./api/node_modules
COPY --chown=node:node api/src/server.cjs api/src/waitlist.cjs api/src/validation.cjs api/src/postmortem.cjs api/src/paid.cjs ./api/src/
COPY --chown=node:node index.html api-docs.html api-docs.js postmortem.js openapi.json favicon.svg ./
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "api/src/server.cjs"]
