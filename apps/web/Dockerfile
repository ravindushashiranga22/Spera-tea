# syntax=docker/dockerfile:1
# Spera Tea web app (Next.js standalone server). Build from the repository root:
#   docker build -f apps/web/Dockerfile -t spera-tea-web .
ARG NODE_IMAGE=node:24.14.0-bookworm-slim

FROM ${NODE_IMAGE} AS build
WORKDIR /repo
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --no-audit --no-fund -w @spera-tea/shared -w @spera-tea/web --include-workspace-root
COPY packages/shared packages/shared
COPY apps/web apps/web
# In production the reverse proxy sends /api and /socket.io straight to the API; this internal address
# is only the fallback for the app's own rewrites.
ARG API_ORIGIN=http://api:4000
RUN npm run build -w @spera-tea/shared \
 && NEXT_OUTPUT=standalone API_ORIGIN=${API_ORIGIN} npm run build -w @spera-tea/web

FROM ${NODE_IMAGE}
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build /repo/apps/web/.next/standalone ./
COPY --from=build /repo/apps/web/.next/static apps/web/.next/static
COPY --from=build /repo/apps/web/public apps/web/public
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/login').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "apps/web/server.js"]
