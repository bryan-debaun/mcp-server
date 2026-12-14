# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

An extensible **Model Context Protocol (MCP) server** that exposes the same tool logic two ways: as **MCP tools** (for VS Code Copilot / MCP clients) and as a **REST API** (with auto-generated OpenAPI/Swagger). Tool categories: a database-backed catalog (books, authors, movies, video games, content creators, series, albums, artists), articles, the résumé, bets and users over Postgres/Prisma, plus betting-odds tools (The Odds API). The GitHub Issues/Projects tools were removed in #210; use the `gh` CLI for GitHub work. Also includes a Spotify read-only adapter and Supabase-JWT auth.

ESM project (`"type": "module"`), Node 24 (active LTS; 20+ supported), TypeScript strict mode.

## Commands

```powershell
pnpm run build          # FULL build: prisma generate → build:spec → tsc (type-check only) → tsdown (dist/ + dist/seed.js)
pnpm run build:spec     # Regenerate openapi/openapi.json (+ the client) from the Zod routes (run after editing a route or its schemas)
pnpm run dev            # tsdown --watch
pnpm start              # node dist/index.js (transport auto-selected)
pnpm run start:http     # force HTTP transport (MCP_TRANSPORT=http)

pnpm test               # vitest run (all)
pnpm run test:watch     # vitest watch
pnpm run test:bdd       # the BDD contract (features/*.feature) against the real Express app, no DB; CI runs it after vitest
pnpm run typecheck      # tsc  (tsconfig.json: src, test, features, scripts, prisma — the same config the editor uses)
pnpm run lint           # eslint src/**/*.ts test/**/*.ts
pnpm run lint:fix
pnpm run verify         # lint + typecheck (run before proposing a commit)
```

Run a single test file / single test by name (PowerShell):

```powershell
pnpm exec vitest run test/http/mcp-http.test.ts
pnpm exec vitest run -t "decideTransport prefers stdio"
```

Most tests mock external services and run without a DB. Tests that hit a real Postgres are **opt-in and gated by env flags**, and DB integration runs serially (`fileParallelism` is disabled when the flag is set — see [vitest.config.ts](vitest.config.ts)):

```powershell
$env:RUN_DB_INTEGRATION='true'; pnpm test               # enables test/integration/db.test.ts, RLS tests, etc.
```
`vitest.config.ts` loads `.env.local` for tests.

**The BDD contract** ([features/](features/), [cucumber.mjs](cucumber.mjs), issue #196) is the server's externally visible contract as executable Gherkin, the constellation recipe (Cucumber-js, TypeScript steps through tsx): the dependency-free `/healthz`, the `MCP_API_KEY` gate and its two header shapes (including the website's admin pair: a user JWT in `Authorization` with the key in `X-Mcp-Api-Key`), RFC 9728 discovery, the MCP `initialize` / `tools/list` handshake, and `/docs/swagger.json` serving exactly the committed `openapi/openapi.json`. The steps start the real app with `startHttpServer()` on a random port and talk to it over HTTP, nothing mocked. It is **DB-free by construction**: `features/support/world.ts` clears `DATABASE_URL` and the Spotify credentials from the loaded config before the first server starts, so the run describes the same server on a laptop with `.env.local`, in CI, and on a fresh clone. DB-backed scenarios are follow-on work behind a tag. A `/` inside a step text is alternation in a Cucumber expression (`tools\/list`).

Database / migrations / SQL tooling:

```powershell
pnpm exec prisma migrate deploy        # apply migrations
pnpm run prisma:dev               # prisma db push + generate (local schema iteration)
pnpm run prisma:seed:dev          # seed via tsx (dev); prisma:seed runs the compiled seed
pnpm run sql:parse                # dry-run lint a migration SQL file (scripts/find-sql-error.ts)
pnpm run sql:validate             # apply-validate a migration SQL file
```

## Architecture — the big picture

### 1. One implementation, two surfaces (the central pattern)

Business logic lives **once**, in use cases over a repository port ([ADR 0011](docs/adr/0011-catalog-library-domain-model.md)). Both surfaces are thin adapters over them:

- **MCP tools:** `src/tools/index.ts` → `registerTools()` registers every category onto the real `McpServer`. A tool calls `server.registerTool(name, config, handler)` (via `registerTool` in `src/tools/registration.ts`) and returns a `CallToolResult` (`{ content: [{ type, text }], isError? }`); its inputs are **Zod** schemas. Inputs are **strict** (#178): `registerTool` wraps the raw shape in `z.strictObject`, so an unknown argument fails with "Unrecognized key" instead of being dropped, and the listed schema says `additionalProperties: false`. Always register through the helper; `test/tools/tool-schemas.test.ts` fails on any tool that isn't strict.
- **REST routes:** every route is Zod-first (section 2) and reaches the use cases through `servicesOf(req)`. There is no REST facade over the tools any more: the TSOA controllers that called tools through `callTool` were retired (#219, #243).

The composition root (`src/composition.ts`) builds the use cases (`Services`) and picks the adapters, so a test hands in in-memory repositories rather than mocking modules.

**Implication:** new logic goes in a use case, not in a tool handler or a route. A new catalog kind: see "Adding a catalog kind" below. Anything else (bets, publishing): rules in `src/domain/<context>/`, a port with Prisma and in-memory adapters held to one contract test, use cases in `Services`, then tools and routes over them. Only the user-directory tools (`list-users`, `get-user`) and `prepare-bet-slip` still hold their own logic in `src/tools/db/`.

**The catalog kinds (Books, Authors, Movies, VideoGames, ContentCreators, Series, Albums, Artists)** ([ADR 0011](docs/adr/0011-catalog-library-domain-model.md), #228–#230) all come from the `defineResourceKind()` factory, which builds a kind's use cases, MCP tools and REST routes from one definition.

- **`src/domain/`** holds the value objects (`Rating`, `ItemStatus`), the domain errors and the generic `CatalogRepository` port. **It imports nothing outside itself**, and neither does `src/kinds/*/domain.ts`: no Zod, Prisma, Express, logger or config. Biome enforces this.
- **`src/kinds/<kind>/`** holds the aggregate and its rules (`domain.ts`), the Zod shapes (`definition.ts`), the Prisma adapter, the in-memory adapter and the kind's definition (`index.ts`). A work kind's Prisma adapter is `createPrismaWorkRepository()` with the kind's columns and relations (Books adds its author links); Authors and ContentCreators are hand-written.
- **`src/composition.ts`** is the one place that picks concrete adapters. `registerTools(server, services?)` and `createHttpApp({ services })` take them; production defaults to Prisma. `Dependencies.kinds` overrides a registered kind's repository by name (tests pass in-memory ones).
- **Errors are domain errors**, translated by class:
    - `ValidationError` → 400
    - `NotFoundError` → 404
    - `ConflictError` → 400 (the books contract's duplicate-ISBN answer)
    - `UnavailableError` → **503**

    A missing database is never an empty list.
- **Tests run against the in-memory adapter**, with no database and no module mocks: `createHttpApp({ services: createServices({ clock, kinds: { movie: repo } }) })`. A test that builds the _production_ app without a database mocks `src/composition` with `test/support/in-memory-composition.ts`, which also exports `memoryKindRepositories(clock)`.
- **One contract for both adapters.** `test/kinds/<kind>/repository-contract.ts` runs against the in-memory adapter in the unit suite and against Postgres in the db-integration job (`test/integration/<kind>-repository.test.ts`).

#### The resource factory and the kind registry (#229)

`defineResourceKind()` (`src/kinds/resource-kind.ts`) turns one definition into: the use cases; the five MCP tools (`create-`, `update-`, `delete-`, `get-<name>`, `list-<plural>`), with input **and output** schemas and `structuredContent`; the five REST routes under `/api/<segment>` through `defineRoute` (and so the OpenAPI paths and components); the audit entity; and the Prisma models the kind owns. `src/kinds/index.ts` is the registry. The composition root, `registerDbTools`, `src/http/routes/index.ts`, the audit middleware's `ENTITY_BY_SEGMENT` and the stub-coverage test all read it, so none of them lists a kind by hand.

- **Shared helpers:** `src/kinds/prisma-support.ts` (the client source that refuses the DB-less stubs, Prisma error → domain error), `src/kinds/prisma-works.ts` (the work kinds' adapter, below) and `src/kinds/memory-support.ts` (the in-memory adapters). `src/kinds/input.ts` parses loose input such as dates.
- **No-database registration:** a kind's Prisma models are _not_ in `MODEL_NAMES` (`src/db/index.ts`). The adapter calls `registerPrismaModel(name)` on first use, which forwards the real model or installs a stub, before or after `initPrisma()`. The tables every kind shares (`CATALOG_MODELS`: Work, LibraryEntry, Review, Creator, CreatorRole, Contribution) are registered by `catalogClient()` and claimed by no kind.
- **The normalised schema, mid-migration (#232 → #233).** A book, movie or game is a `Work` (title, description, `releasedOn DATE`) plus its detail row (`Book.workId`, with `(workId, kind)` keyed to `Work(id, kind)`), a `LibraryEntry` (status) and `Review`s; the API's `rating`/`review`/`ratedAt` come from those reviews (see Reviews below). Authors and content creators are `Creator`s with a `CreatorRole`; a book's authors are `Contribution`s. Public ids didn't change: a work is addressed by its detail row's id, an author is the creator with its id, and a content creator is found by `Creator.legacyContentCreatorId`. **Until #233, adapters write both shapes in one transaction and read the new one.** `createPrismaWorkRepository()` (`src/kinds/prisma-works.ts`) does that for any work kind; Authors and ContentCreators are hand-written. Several writes as one transaction go through `$writeTransaction` (`inTransaction()`), which sets the RLS claims inside it: the per-write claims wrapper can't group writes. `test/integration/catalog-integrity.test.ts` fails if the two shapes disagree or a `Work` has no detail row. Rollback: [docs/runbooks/catalog-expand-rollback.md](docs/runbooks/catalog-expand-rollback.md).
- **Keeping a published contract:** the REST bodies and query default to the tool inputs made strict. A kind moved from TSOA overrides them in `http` with the shapes TSOA published (`src/kinds/tsoa-contract.ts` has the shared rating fields), so the spec doesn't move. Names default from `name`/`plural`/`label`; `typeName`, `typeNamePlural` and `keys` override them where a kind's surfaces have always said something else (VideoGames: `videoGames`, `game`; ContentCreators: `creators`, `cc`). Where the old controller documented more (summaries, extra statuses, parameter descriptions), `http.docs` and `http.idDescription` carry it; Authors is the example. Check with `build:spec`: the oasdiff gate must report nothing.
- **Reviews (#238).** Anything a kind registers can be reviewed, and reviews accumulate. Every kind gets `GET`/`POST /api/<segment>/{id}/reviews` from the factory (`subjectReviewRoutes`, `src/reviews/routes.ts`); a review is then edited or deleted at `/api/reviews/{reviewId}`. The tools are `add-`, `list-`, `update-` and `delete-review`, with the subject given as `{ subject: '<kind name>', id }` (the enum comes from the registry). The rules are in `src/domain/review.ts`: a rating, some text or both, and `reviewedAt` defaults to now but can be backdated. A work's `rating`/`ratedAt` show the **newest rating given** and its `review` the **newest text**: `shownReview()` in the domain. A later note with no rating doesn't hide the last rating. Through a kind's fields, a new value goes on the newest review, and a clear clears the value where it is shown from; a review left with neither is deleted, so an older rating can show again. `minRating` compares the shown rating. That takes SQL (`worksRatedAtLeast`), so `createPrismaWorkRepository`'s `list` applies it, not `workWhere`. Each kind's `repositories.reviewTargets()` maps its public ids onto a review's `workId`/`creatorId` (`workReviewTargets(model, entity)` for a work kind). For work kinds it also copies what shows back onto the old-shape row (`syncShownReview`; #233 deletes that).
- **Series (#274).** A kind's entries grouped and ordered, reviewable as a whole. A series is a registered kind (`src/kinds/series/`), so it gets its tools, routes, audit entries and reviews from the factory; it is of one work kind (`book`, `movie`, `videogame`) for life, and its title is unique within that kind. Entries aren't part of the aggregate: a book, movie or game carries a **placement** (`seriesId`, `seriesPosition`; rules in `src/domain/series.ts`, the shared fields and in-memory rules in `src/kinds/series-placement.ts`), set through its own create/update, and its kind's list filtered by `seriesId` reads a series' entries in series order (position, the unpositioned last). Position is release order from 1, unique within a series; leaving a series drops it. In Postgres the rules are constraints too: `Work.seriesKind` repeats the work's kind (a CHECK) so the composite key `(seriesId, seriesKind) → Series(id, kind)` refuses a book in a movie series; deleting a series unlinks its entries first. The in-memory work adapters can't see series, so a missing or wrong-kind series is the Prisma adapter's to refuse; `test/kinds/series-placement-contract.ts` holds every work kind to the rest.
- **Catalog lookups (#285).** `src/catalog-lookup/` offers title suggestions and drafts from outside catalogs: Open Library (books), TMDB (movies, `TMDB_READ_ACCESS_TOKEN`), IGDB (games, Twitch client credentials, app token renewed in memory) and MusicBrainz plus the Cover Art Archive (albums). One `CatalogSource` per kind behind `createCatalogLookupOperations` (10-minute suggestion cache, 24-hour draft cache), on `Services.catalog`; tests swap sources through `Dependencies.catalogSources`. `createUpstream` paces each source (MusicBrainz 1.1 s, IGDB 260 ms), retries a dropped connection once, retries MusicBrainz's busy 503s twice, and turns failures into `SourceUnavailableError` (503) or `NotFoundError`. Routes are admin-only `GET /api/{kind}/suggest|lookup`, mounted **before** the kinds' routes so `/{id}` doesn't claim them; MCP tools are `suggest-titles` and `lookup-title`. Tests replay recorded responses (`test/catalog-lookup/fixtures`, `test/support/catalog-fixtures.ts`); nothing calls out. Movies gained `tmdbId` for it.
- **Music (#279).** Albums and artists are registered kinds (`src/kinds/albums/`, `src/kinds/artists/`). An album is a `Work` of kind `ALBUM` with an `Album` detail row (album type, Spotify id, cover); an artist is a `Creator` with the `ARTIST` role (plus `imageUrl` and `spotifyId` on `Creator`), and an album credits its artists as `ARTIST` contributions, set through the album's `artistIds`. Both were born after the expand migration, so they have **no old-shape columns**: the album's mapping passes `oldShape: false` to `createPrismaWorkRepository`, which skips copying reviews onto the detail row, and #233 has nothing of theirs to drop. The album adapter checks every `artistId` has the ARTIST role (the contribution's key would accept an author). An artist is rated only through its reviews, as a series is. Albums don't join series (`SERIES_KINDS` is pinned); they group by artist (`artistId` filter). Spotify ids are stored bare, from an id, URI or open.spotify.com link (`src/domain/spotify.ts`); cover, image and website URLs must be http(s) (`src/domain/web-url.ts`), since the website renders them.
- **Bets (#242).** The bet tracker follows ADR 0011's layering without the catalog factory: the aggregate, the `AmericanOdds`/`Stake` value objects, settlement and the analytics metrics are in `src/domain/betting/`; the `BetRepository` port has Prisma and in-memory adapters, the use cases (`createBetOperations`, `Services.bets`) serve both the tools and the routes, all in `src/betting/`. **A bet is settled once:** settling a settled bet is a `ValidationError` (400) unless the caller passes `correction: true`. `test/betting/bet-repository-contract.ts` runs against both adapters. `prepare-bet-slip` (no database) stays in `src/tools/db/bets/`, with the tools' input schemas.
- **Publishing: articles (#243).** Same layering as bets, under ADR 0011's Publishing context: the article rules (draft by default, a publish without a date is stamped from the clock, which status a read may see) are in `src/domain/publishing/`; the `ArticleRepository` port, its Prisma and in-memory adapters, the use cases (`Services.articles`), the Zod routes and the tools are in `src/publishing/articles/`. **Drafts are admin-only over REST:** the routes ask `requestIsAdmin` only when `draft` or `all` is requested, and fall back to `published` otherwise. `test/publishing/articles/article-repository-contract.ts` runs against both adapters. The tools' input schemas stay in `src/tools/db/articles/schemas.ts`.
- **Publishing: the résumé (#243).** One JSON Resume document in a singleton row. The privacy rule, `publicDocument` (a public read never carries `basics.privateContact`; bryandebaun.dev ADR-0007 relies on it), is in `src/domain/publishing/resume.ts`. The `ResumeRepository` port (`get`, `replace`), its adapters, the use cases (`Services.resume`, which also check the document's top-level shape), the routes and the tools are in `src/publishing/resume/`. `GET /api/resume` is stripped; `GET /api/resume/full` takes the gateway key **or** an admin JWT. The document schemas stay open (`catchall`): JSON Resume is extensible.
- **Publishing: résumé download requests (#139, #145, #243).** The rules are in `src/domain/publishing/download-request.ts`, each taking `now`: the quota (3 per user per trailing 30 days, `QuotaExceededError` → 429), approval opening a 72-hour window, lazy expiry (nothing stores `expired`; reads derive it), and the 3-download cap (the download that reaches it marks the request `fulfilled`). The port's `recordDownload` applies the cap guard atomically (one conditional `UPDATE` in Postgres), and the contract test races five downloads at a cap of three. Adapters, use cases (`Services.downloadRequests`), routes and tools are in `src/publishing/download-requests/`. Identity for a new request comes from the JWT (`sub`, `email`), never the body.
- **Odds (#259).** The odds analysis (`src/odds/analysis.ts`: listings, +EV, arbitrage) serves both the MCP odds tools in `src/tools/odds/` and the read-only REST routes under `/api/odds` (`src/odds/routes.ts`, gateway key). The routes translate The Odds API's failures: not configured → 503, unknown sport/event → 404, rejected parameter → 400, any other upstream status or no answer → 502, never echoing the upstream body. Sport keys, market/region lists and event ids are pattern-checked because they end up in the upstream URL.
- **A fuller read:** `schemas.detail` plus `toDetail` is what `get` and `list` publish when it's more than the resource writes return (Authors: an author with their books). The memory adapters take an order (`compare`) for that.
- **Beyond CRUD:** `additional` contributes extra routes, tools, audit entities and Prisma models (Team, League and Venue for a sports-game kind, say), still without touching a shared file.
- `WorkKind` (`src/domain/work-kind.ts`) is a branded string, not a union: the registry decides which kinds exist.

#### Adding a catalog kind

About six files, and no shared file beyond the registry line:

1. **Prisma model** in `prisma/schema.prisma`. A kind of work is a detail table only: its own columns plus `workId` and `kind` (`@default(<KIND>)`), related to `Work` on `[workId, kind]`, as `Movie` is. Its shared fields (title, description, release date, status, rating) live on `Work`, `LibraryEntry` and `Review` already. (While #233 is pending the existing kinds also keep their old copies; a new kind needn't.)
2. **Migration** (`prisma migrate dev`): a value on the `WorkKind` enum, the table, a `CHECK ("kind" = '<KIND>')`, and finally `SELECT apply_standard_rls('"<Table>"');` ([docs/rls.md](docs/rls.md)). The db-integration job fails if RLS is missing.
3. **Kind folder** `src/kinds/<kind>/`: `domain.ts` (the aggregate, draft/patch rules; pure), `definition.ts` (Zod tool inputs and the published resource), `prisma-repository.ts` (`createPrismaWorkRepository({...})`, plus `export const <kind>ReviewTargets = () => workReviewTargets(MODEL, '<Entity>')`), `memory-repository.ts`, and `index.ts` (`defineResourceKind({...})`, with `reviewTargets` under `repositories`). `src/kinds/movies/` is the model to copy.
4. **Registry line** in `src/kinds/index.ts`.
5. **Tests:** `test/kinds/<kind>/repository-contract.ts` (built on `test/kinds/catalog-repository-contract.ts` for titled works, plus the kind's own filters; a kind of another shape, such as ContentCreators, writes its own) with a memory run and a Postgres run, plus the kind through the app (`test/kinds/movies/movies.test.ts` is the model). Run `vitest -u` for the tool-schema snapshot, after reading its diff.
6. **Seed data** in `prisma/seed.ts`, through the kind's repository (the seed's catalog data goes through the repositories, so it is written as the API writes it).

Then `pnpm run bruno:sync` (spec, then the Bruno collection) and commit both. CI fails if either is stale.

### 2. REST routes and the OpenAPI spec (Zod-first)

[ADR 0010](docs/adr/0010-zod-first-openapi.md): Zod is the single source of truth for request and response shapes. Every REST route is declared with the Zod route helper; TSOA is gone (retired one controller per PR, finished in #243).

- `src/http/zod-route.ts` `defineRoute({ method, path, operationId, security, params, query, body, success, errors, handler })` registers the path in the OpenAPI registry (`src/openapi/registry.ts`), authenticates through `expressAuthentication` (`src/http/authentication.ts`; several `security` entries are alternatives), validates `params`/`query`/`body` (numbers in the path and query are coerced; failures are `400 { error }`), runs the handler, maps domain errors to statuses (`toHttpError` in `src/http/services.ts`: validation and conflict 400, not found 404, invalid state 409, expired 410, quota 429, unavailable 503), and outside production checks the result against the success schema (a mismatch is logged, and fails the request under test).
- Routes live next to their use cases (`src/betting/routes.ts`, `src/publishing/*/routes.ts`, a kind's definition) or in `src/http/routes/<resource>.ts`, and are listed in `src/http/routes/index.ts`, which `createHttpApp` mounts behind the shared middleware. Import `src/openapi/extend.ts` in a schema file before calling `.openapi()`.
- Keep the conventions the contract was published with: `.strict()` request bodies, `additionalProperties: false` on responses (`.openapi('Name', closed)`), component names via `.openapi('Name', { description })`, the same `operationId`s. Numbers get `format: double` automatically; use `.int()` only as a deliberate contract change. Don't `.describe()` a property that is a `$ref` (Zod wraps it in `allOf`); a parameter's description goes in `{ param: { description } }`.

`pnpm run build:spec` runs `scripts/generate-openapi.ts`, which writes `openapi/openapi.json` from the registry (deterministic: paths and components in declaration order), then regenerates the client.

- **`openapi/openapi.json` is committed.** It is the REST contract `bryandebaun.dev` is built against, so a change to it must be visible in review. CI regenerates it and fails if the result differs from the committed file (issue #203): after changing a route's path, params, security or schemas, run `build:spec` and commit the spec with the change. The server serves it at `/docs/swagger.json`. The oasdiff gate ("Breaking REST contract changes") flags breaking changes against `main`.

**The published client (issue #205).** `build:spec` also regenerates `packages/mcp-client/src/api-client.ts` (gitignored) from the committed spec. Together with the hand-written `createMcpClient` factory (`packages/mcp-client/src/client.ts`, which owns the gateway-key/JWT header rules), it is published to npm as `@bryandebaun/mcp-client`, which is what `bryandebaun.dev` depends on. `.github/workflows/publish-mcp-client.yml` publishes on push to `main` via npm trusted publishing (no token); `scripts/next-mcp-client-version.sh` picks the version by diffing the spec against the last `mcp-client-v*` tag (breaking → major, other spec change → minor, package-only → patch). PR CI compiles the package (`pnpm run client:build`), and `test/mcp-client/` covers the factory. One-time setup and versioning details: [packages/mcp-client/README.md](packages/mcp-client/README.md).

### 3. Transport selection (stdio vs HTTP)

`src/index.ts` picks a transport using the pure, unit-tested helper `decideTransport()` in [src/transport-selection.ts](src/transport-selection.ts):

- `MCP_TRANSPORT=stdio|http` forces it; otherwise production+PORT → HTTP, stdin-attached+PORT → stdio (VS Code LocalProcess), PORT alone → HTTP, nothing → stdio.
- stdio mode connects a `StdioServerTransport`. HTTP mode calls `startHttpServer()`.

### 4. HTTP server lifecycle (hosted mode)

[src/http/server.ts](src/http/server.ts) `startHttpServer()` is built for fast cold-starts on Render:

- Binds the port early with only liveness/readiness/metrics routes.
- Registers the **MCP HTTP transport at `/mcp` immediately** (no DB dependency) — and a WebSocket transport at `/mcp/ws` when `MCP_API_KEY` is set.
- Then lazily `initPrisma()` and registers DB-dependent routes; flips the **readiness** flag (`src/http/readiness.ts`) only after DB init succeeds. `EARLY_START` runs this in the background so the listener resolves immediately.

### 5. Prisma: lazy init with stub fallback

[src/db/index.ts](src/db/index.ts) exports a shared mutable `prisma` object. `initPrisma()` either populates it with a real `PrismaClient` (via the `@prisma/adapter-pg` Postgres adapter) or, **when `DATABASE_URL` is unset / client unavailable, fills it with no-op stubs** (reads return empty, writes throw). This lets the server and the GitHub-only tooling run without a database. Tool code that still uses `prisma` directly should assume it may be a stub in non-DB environments. Repository adapters must not: they check `databaseUnavailableReason()` and throw `UnavailableError` instead (see section 1).

### 6. Configuration is centralized

[src/config.ts](src/config.ts) is the **only** place that reads `process.env`. It Zod-validates all env vars and `process.exit(1)`s on invalid config. Import it for its side effect (dotenv load + validation) before other modules — `src/index.ts` imports it first. Everywhere else, read from the exported `config` object, never `process.env`.

### 7. Security layers

- `mcpAuthMiddleware` ([src/http/middleware/mcp-auth.ts](src/http/middleware/mcp-auth.ts)): when `MCP_API_KEY` is set, the gateway key is required on DB-dependent `/api/*` routes and `/mcp`, via either `Authorization: Bearer <MCP_API_KEY>` (pure MCP clients) or the `X-Mcp-Api-Key` header (first-class second factor for callers whose `Authorization` already carries a Supabase user JWT).
- `security: [{ jwt: ['admin'] }]` on a Zod route: Supabase-issued JWT verification (`src/auth/jwt.ts`) for user/admin REST endpoints, via `expressAuthentication`.

### 8. Observability

- **Logging:** [src/logger.ts](src/logger.ts) is a pino-backed structured logger (pretty in dev, JSON in prod, silent in tests). Use `logger.{debug,info,warn,error}` — never `console.*` (enforced by eslint `no-console`, except `config.ts`/`logger.ts`). It exposes a single error choke point via `setErrorReporter`.
- **Error alerting:** [src/sentry.ts](src/sentry.ts) `initSentry()` (called first in `index.ts`) is a no-op unless `SENTRY_DSN` is set. When enabled it bridges every `logger.error` to Sentry and captures process-level uncaught errors. Secrets are scrubbed in `beforeSend`.
- **Metrics:** prom-client at `/metrics`.

## Data model

Postgres via Prisma ([prisma/schema.prisma](prisma/schema.prisma)). Catalog entities (`Book`, `Movie`, `VideoGame`) share an `ItemStatus` enum (`NOT_STARTED|IN_PROGRESS|COMPLETED`) and **embed rating fields directly** (`rating`, `review`, `ratedAt`) rather than a separate ratings table for the single-user case. `Profile` is keyed by the Supabase Auth UUID. Row-Level-Security policies are exercised by `test/rls/**` and `test/integration/rls*` (DB-integration-gated), and migration SQL is lint-checked via the `sql:parse`/`sql:validate` scripts.

## Conventions specific to this repo

- **Relative imports are extensionless** (`import { x } from './foo'`), issue #225. `tsconfig.json` uses `"moduleResolution": "bundler"` with `noEmit`, so `tsc` only type-checks. It covers every hand-written root, so the editor and `pnpm typecheck` agree; the build's `tsc -p tsconfig.src.json` re-checks `src/` alone without the `DOM` lib that tests and scripts need, so server code can't lean on browser types. [tsdown](tsdown.config.ts) compiles `src/` to `dist/` file for file (`unbundle`) and writes the `.js` extensions Node needs into the output. Biome's `noRestrictedImports` rejects a relative `.js` specifier in `src`, `test`, `features`, `scripts` and `prisma`. **Exception:** `packages/mcp-client` keeps `.js`, because it is published to npm and built by plain `tsc`, whose output Node consumers load directly. `isolatedModules` is on because tsdown transpiles one file at a time: re-export a type with `export type`.
- **Change the REST contract by expand/contract.** `bryandebaun.dev` is built against `openapi/openapi.json`, and the `OpenAPI contract` workflow (issue #204, [scripts/check-openapi-breaking.sh](scripts/check-openapi-breaking.sh)) fails a PR whose spec drops a route, a response field (optional ones included, since that breaks the generated TypeScript client) or otherwise breaks it. Add the new shape next to the old one, ship it and update the website, then remove the old shape in a later PR. A deliberate break needs the `breaking-change` label and a coordinated website change. To run the check locally (needs [`oasdiff`](https://github.com/oasdiff/oasdiff)): `git show origin/main:openapi/openapi.json > base.json; sh scripts/check-openapi-breaking.sh base.json openapi/openapi.json`.
- One tool = one file + a `registerXxxTool` function; aggregate registration in the category `index.ts`; Zod input schemas in `schemas.ts`; success/error result builders in `results.ts`.
- `docs/adr/` holds architecture decision records (transport, HTTP facade, hosting); `docs/handoffs/` and `agent-artifacts/` hold working notes and agent-generated drafts.
