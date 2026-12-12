# syntax=docker/dockerfile:1
# Next.js standalone build for the "web" container (architecture 2.3, 384 MB limit).
FROM node:26-alpine AS base
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /srv/web
# Node 25+ ships without corepack: install the pnpm version pinned in package.json ("packageManager").
COPY package.json ./
RUN npm install -g --no-fund --no-audit "$(node -p "require('./package.json').packageManager")"

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# Lower concurrency: pnpm 12 on node 26-alpine segfaulted (exit 139) under the default parallel downloads on the
# Docker Desktop engine (2026-12-11); these settings and a long fetch timeout install reliably on a slow link.
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile --network-concurrency=4 --child-concurrency=1 --fetch-timeout=600000

FROM base AS build
COPY --from=deps /srv/web/node_modules ./node_modules
COPY . .
RUN pnpm build

FROM node:26-alpine AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /srv/web
# Security fixes for Alpine's packages at every build; npm, npx and corepack are not needed to serve the app (their
# bundled libraries, such as tar, carried known vulnerabilities).
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
 && addgroup -S eqms && adduser -S -G eqms -u 10001 eqms
COPY --from=build --chown=eqms:eqms /srv/web/.next/standalone ./
COPY --from=build --chown=eqms:eqms /srv/web/.next/static ./.next/static
COPY --from=build --chown=eqms:eqms /srv/web/public ./public
USER eqms
EXPOSE 3000
CMD ["node", "server.js"]
