# Production Dockerfile for MCP Server (pnpm — see issue #106)
FROM node:24-alpine AS build
WORKDIR /app

# Enable pnpm via corepack (version pinned by package.json "packageManager")
RUN corepack enable

# No DATABASE_URL at build time. Nothing here needs a database: Prisma 7's
# `generate` never connects, and prisma.config.ts treats the URL as optional.
# The old `ARG DATABASE_URL` + `ENV DATABASE_URL=$DATABASE_URL` baked the
# production URL (password included) into this stage's metadata, which Render
# exports to its build cache. Without a build arg it also set the variable to an
# empty string, which config.ts rejects as an invalid URL, so local
# `docker build` failed.

# Install full deps (with frozen lockfile) — leverage layer caching on lockfile changes.
# pnpm-workspace.yaml carries the pnpm 11 `allowBuilds` approval; without it the
# strict build-script check fails the install (ERR_PNPM_IGNORED_BUILDS).
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN pnpm install --frozen-lockfile

# Copy source and build (prisma generate + tsoa routes + tsc + seed compile)
COPY . .
RUN pnpm run build
# (`build` already ends with `build:seed`, which compiles prisma/seed.ts to
# dist/seed.js. A second tsc step here used to repeat that.)

# Reduce to production dependencies in place. pnpm's content-addressed node_modules
# stays self-contained: the generated @prisma/client (with its embedded WASM query
# compiler) is a prod dependency and is preserved; dev tooling (tsc/tsoa/vitest/eslint)
# is removed. This replaces the old npm-era manual copy of @prisma/client + .prisma,
# which does not work with pnpm's symlinked layout.
RUN pnpm prune --prod

# Runtime image
FROM node:24-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production

# No pnpm at runtime, deliberately. pnpm 11 re-verifies the WHOLE lockfile
# (1,274 entries, dev deps included) against its supply-chain policies before
# `pnpm exec`/`pnpm run`, fetching full registry metadata for every package. Its
# verification cache lives in the build stage, so every boot started from
# scratch, and on a slow registry day it blew through the 512 MB instance
# (2026-12-11: "Out of memory" before the server ever started). Everything here
# runs as plain `node` or `./node_modules/.bin/*`. Hence no corepack, and no
# lockfile / pnpm-workspace.yaml / .npmrc in this image: without them pnpm has
# nothing to verify even if someone runs it in the Render shell.

# package.json stays: "type": "module" is what makes dist/*.js load as ESM.
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/openapi ./openapi
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/prisma.config.ts ./prisma.config.ts
COPY --from=build /app/scripts ./scripts

EXPOSE 8080
ENV PORT=8080

# Apply pending DB migrations on boot, then start. Render's free tier has no
# Pre-Deploy Command, so this is how migrations reach prod automatically (#126
# follow-up). `prisma` + `@prisma/config` are prod deps so the CLI survives the
# prod prune; `migrate deploy` is a fast no-op when nothing is pending.
#
# The logic moved into a script because it is no longer a one-liner: it migrates
# over DATABASE_URL_DIRECT (Supabase's transaction pooler cannot take the
# advisory locks migrate deploy needs) and distinguishes an unreachable database
# — survivable, start anyway — from a migration that genuinely failed, which is
# not. See scripts/docker-entrypoint.sh for the full rationale.
# (scripts/ is already copied above; invoked via `sh` so no exec bit is needed —
# which also avoids depending on the file mode surviving a Windows checkout.)
CMD ["sh", "./scripts/docker-entrypoint.sh"]
