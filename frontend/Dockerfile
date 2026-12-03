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
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile

FROM base AS build
COPY --from=deps /srv/web/node_modules ./node_modules
COPY . .
RUN pnpm build

FROM node:26-alpine AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /srv/web
RUN addgroup -S eqms && adduser -S -G eqms -u 10001 eqms
COPY --from=build --chown=eqms:eqms /srv/web/.next/standalone ./
COPY --from=build --chown=eqms:eqms /srv/web/.next/static ./.next/static
COPY --from=build --chown=eqms:eqms /srv/web/public ./public
USER eqms
EXPOSE 3000
CMD ["node", "server.js"]
