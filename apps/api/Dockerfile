# syntax=docker/dockerfile:1

FROM node:22-alpine AS builder
WORKDIR /app

# Copy workspace manifests first for layer caching
COPY package.json ./
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/

# Install workspace dependencies needed for API TypeScript build
RUN npm install --workspace=apps/api --include-workspace-root --no-package-lock --no-audit --no-fund

# Copy API source and compile TypeScript
COPY apps/api/tsconfig.json ./apps/api/
COPY apps/api/src ./apps/api/src
RUN npm run build --workspace=apps/api \
  && mkdir -p ./apps/api/dist/db/migrations \
  && cp -r ./apps/api/src/db/migrations/. ./apps/api/dist/db/migrations/

FROM node:22-alpine AS prod-deps
WORKDIR /app

COPY package.json ./
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/

# Install strictly production dependencies (omits typescript, tsx, vitest, supertest)
RUN npm install --workspace=apps/api --include-workspace-root --omit=dev --no-package-lock --no-audit --no-fund

FROM node:22-alpine AS runtime
WORKDIR /app

ENV NODE_ENV=production

# dumb-init cleanly forwards SIGTERM/SIGINT for graceful PostgreSQL pool drain
RUN apk add --no-cache dumb-init

COPY --chown=node:node package.json ./
COPY --chown=node:node apps/api/package.json ./apps/api/
COPY --chown=node:node --from=prod-deps /app/node_modules ./node_modules
COPY --chown=node:node --from=builder /app/apps/api/dist ./apps/api/dist

USER node

EXPOSE 4000

HEALTHCHECK --interval=10s --timeout=3s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4000) + '/readyz').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

ENTRYPOINT ["dumb-init", "--"]
CMD ["node", "apps/api/dist/server.js"]
