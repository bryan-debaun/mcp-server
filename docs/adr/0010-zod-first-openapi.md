# 0010 - Zod-first OpenAPI: retire TSOA, one schema per shape

Date: 2026-12-10

## Status

Accepted. **Done (2026-12-13, #243):** the last controllers (articles, the résumé, résumé download requests) moved, and TSOA, `tsoa.json` and the generated routes are gone. `scripts/generate-openapi.ts` now writes the whole spec from the Zod registry.

## Context

The REST API is a facade over the MCP tools: each TSOA controller method calls a tool through `callTool` and reshapes its result. The tools already describe their inputs with Zod (`src/tools/db/*/schemas.ts`), and #206 will add Zod output schemas next to them. TSOA, though, builds the OpenAPI spec and the request validation from **hand-written TypeScript interfaces** in each controller. Every request and response shape therefore exists twice, kept in step by hand.

They have already drifted. Comparing each `Create*Request` / `Update*Request` in the committed spec with the matching tool input schema (spike, December 2026):

| HTTP request type   | Tool accepts, HTTP drops                                                   |
| ------------------- | -------------------------------------------------------------------------- |
| `CreateBookRequest` | `rating`, `review`                                                         |
| `UpdateBookRequest` | `rating`, `review`                                                         |
| the other 12        | in sync (`UpdateArticleRequest`'s `slug` is the path parameter, not drift) |

So no HTTP caller can set a book's rating, while the same field works on movies, games and the rest, and nothing flagged it (corrected below: it doesn't). That check only compared field _names_; types and optionality can drift the same way without even that much visibility.

TSOA itself carries further costs:

- **Pre-release dependency.** We run `tsoa@7.0.0-alpha.0`. On npm the `latest` tag is itself a pre-release (`7.0.0-rc.0`); there is no stable 7.x to move to.
- **A post-processing step.** Its generated routes don't work under ESM until `scripts/fix-tsoa-imports.ts` rewrites their imports.
- **2,400 lines of generated routes** (`src/http/tsoa-routes.ts`) that nobody reviews.

#206 makes the question urgent: once output schemas exist in Zod, TSOA's response interfaces become a third copy unless something gives.

## Options considered

1. **Keep TSOA**, and type-check its interfaces against the Zod types (`satisfies`/assignability tests). Catches some drift at compile time, but two declarations per shape remain, plus the pre-release dependency and the import fixer.
2. **Zod-first OpenAPI on Express** with [`@asteasolutions/zod-to-openapi`](https://github.com/asteasolutions/zod-to-openapi) (9.x supports Zod 4). Routes are declared with the schemas the tools use; the same schema validates the request, types the handler, and generates the spec. TSOA and the import fixer go away.
3. **Swap the HTTP layer** to Hono + `@hono/zod-openapi`. Gets option 2's benefit, but also moves the MCP Streamable HTTP/SSE transport, the WebSocket transport, the Spotify and playback routes, and all middleware onto a new framework. Nothing about Express is causing problems that would pay for that.

## Spike: can option 2 reproduce TSOA's spec exactly?

The #203 drift gate and #204 breaking-change gate both read `openapi/openapi.json`, so a migration is safe only if it doesn't change the published contract. To test that, `GET /api/books` was declared Zod-first: `ListBooksInputSchema` (the tool's own schema) for the query string, and a Zod `BookWithAuthors` / `ListBooksResponse` like #206 would add. The result was spliced into the committed spec and compared with oasdiff 1.42.0 under CI's own settings (`--severity-levels .github/oasdiff-levels.txt --fail-on ERR`).

- **First pass:** 7 breaking errors, all the same: TSOA writes every TypeScript `number` as `{ type: number, format: double }`, and Zod writes no `format`. Query parameters built with `z.coerce.number()` also came out `nullable`.
- **After a one-line helper** (`const num = () => z.number().openapi({ format: 'double' })`) and pinning the coerced query parameters' type: **no breaking changes and an empty changelog**. The only structural difference left is that each parameter's description is repeated inside its schema.

So the spec can be held stable while routes move one at a time. The gates added in #203/#204 are what make that verifiable rather than hoped-for.

On the runtime side there is little to replace. TSOA's validation failures already end in the global error handler as `400 { error }`, which a Zod route helper can produce identically. Its three security schemes (`api_key` ×21, `jwt` ×2, `jwt` with the `admin` scope ×28) all call `src/http/authentication.ts`, which a helper can call unchanged.

## Decision

**Option 2.** Zod is the single source of truth for every request and response shape. HTTP routes are declared with `@asteasolutions/zod-to-openapi`, reusing the tool schemas, and TSOA is removed once no controller depends on it.

How the migration goes:

- **Incremental, one controller per PR, with the spec diff empty.** `build:spec` runs TSOA for the controllers not yet migrated and merges the Zod-generated paths into the same `openapi/openapi.json`. Each PR must leave oasdiff's changelog empty, except where the PR exists to change the contract, which then goes through the normal expand/contract rules.
- **A small route helper** (`src/http/zod-route.ts` or similar): it registers the path in the OpenAPI registry, validates `params`/`query`/`body` with the declared schemas, applies the declared security through `authentication.ts`, and validates the response in non-production builds.
- **TSOA's spec conventions are preserved on purpose** during the migration: `format: double` on numbers, `additionalProperties: false` (`.strict()`), and the same component names, so the client the website generates from the spec doesn't change. Tightening them (`integer` for ids, for example) is a later, deliberate contract change, not a side effect of the migration.
- **Order:** Books first, since it carries the known drift. Fixing it, by having the HTTP create/update accept `rating` and `review`, is an additive, non-breaking change made deliberately in that PR. Then the remaining catalog controllers, then the admin/Spotify/resume controllers. The last PR removes `tsoa`, `@tsoa/runtime`, `tsoa.json`, `tsoa-routes.ts` and `scripts/fix-tsoa-imports.ts`.
- **#206 lands in this shape:** output schemas are Zod schemas registered with the OpenAPI registry, and serve as the MCP tool's `outputSchema` too, so one declaration covers the MCP tool, the HTTP response, and the spec.

## Consequences

- One declaration per shape, so the HTTP API can no longer quietly lag the tools.
- The pre-release TSOA dependency and the ESM import fixer go away, and no route code is generated: what runs is what's reviewed.
- A new dependency on `@asteasolutions/zod-to-openapi`. If it is ever abandoned, the exit is cheap: Zod 4's own `z.toJSONSchema` produces the schemas, and only the thin path/registry layer would need replacing.
- During the migration two generators feed one spec. This is temporary, and the oasdiff gates catch any mismatch between them.
- Express 5 (#217) is unaffected either way: `@tsoa/runtime@7.0.0-rc.0` already accepts Express 5, and once TSOA is gone the question disappears.

## Alternatives considered

See _Options considered_. Option 1 was rejected because it keeps the duplicate declarations and only detects drift after the fact. Option 3 was rejected because it is a framework migration whose cost is mostly in the parts of the server that have nothing to do with the REST spec.

## Correction (2026-12-12)

The Context section says the rating field "works on movies, games and the rest". It doesn't. Movies and video games have `rating`/`review`/`ratedAt` columns and return them, but neither their tools nor their HTTP requests accept them, so the drift table above missed it. Both sides were missing the field, so a comparison of the two found no difference. Fixed by #227; the root cause is addressed in [ADR 0011](0011-catalog-library-domain-model.md). The decision in this ADR is unaffected.
