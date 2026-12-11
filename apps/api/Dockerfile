# syntax=docker/dockerfile:1
# Spera Tea API. Build from the repository root:
#   docker build -f apps/api/Dockerfile -t spera-tea-api .
ARG NODE_IMAGE=node:24.14.0-bookworm-slim

# ---- build: compile shared + api (TypeScript → dist)
FROM ${NODE_IMAGE} AS build
WORKDIR /repo
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --no-audit --no-fund -w @spera-tea/shared -w @spera-tea/api --include-workspace-root
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN npm run build -w @spera-tea/shared && npm run build -w @spera-tea/api

# ---- deps: production dependencies only (argon2 uses its prebuilt native binary)
FROM ${NODE_IMAGE} AS deps
WORKDIR /repo
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --no-audit --no-fund --omit=dev -w @spera-tea/shared -w @spera-tea/api \
 && rm -rf apps/web /root/.npm

# ---- runtime
FROM ${NODE_IMAGE}
ENV NODE_ENV=production \
    PORT=4000
WORKDIR /app
COPY --from=deps /repo ./
COPY --from=build /repo/packages/shared/dist packages/shared/dist
COPY --from=build /repo/apps/api/dist apps/api/dist
# Files stay owned by root (read-only for the app); the process runs unprivileged.
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "apps/api/dist/server.js"]
