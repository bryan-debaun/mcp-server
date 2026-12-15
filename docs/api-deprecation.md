# Deprecating part of the API

How a field, parameter or route leaves the REST contract (and the MCP tools that share its shapes) without breaking `bryandebaun.dev` or anyone using the published [`@bryandebaun/mcp-client`](../packages/mcp-client/README.md). This builds on the expand/contract rule in [CLAUDE.md](../CLAUDE.md) and the client's [versioning](../packages/mcp-client/README.md#versioning). First used for `VideoGame.platform` (#233).

## The steps

1. **Add the replacement next to the old shape (a minor release).** Both are accepted and both are returned, so no caller notices. Decide how they interact when a caller sends both, and say so in each field's description. For example, `platform` is merged into `platforms`.
2. **Mark the old shape deprecated in the same release.** In the Zod definition:

   ```ts
   platform: z.string().openapi({
       deprecated: true,
       description: 'The first of `platforms`. Deprecated: use `platforms`. Removed in the next major release (#233).',
   }),
   ```

   The spec then carries `deprecated: true`, which the generated client and Swagger UI both show. Name the replacement and the issue that removes it. The MCP tool inputs can't carry the flag, so their `.describe()` text says the same thing.
3. **Move the website onto the replacement.** It takes the new minor release through its Dependabot bump. Until that change is deployed, the old shape stays.
4. **Remove the old shape (a major release).** The PR drops the field and gets the `breaking-change` label, so the `OpenAPI contract` check lets it through. The next publish is then a major version. Leave a deprecated field in place for at least one release that the website has already taken, never zero.

## Changes oasdiff can't see

Some breaks leave the schema untouched, such as content-creator ids changing value in #233. The contract check passes them silently. Ship such a change in the same release as a schema break, so it gets the major bump anyway, or force one through the `FORCE` input of [`scripts/next-mcp-client-version.sh`](../scripts/next-mcp-client-version.sh). Either way, say so in the PR.

## Columns behind a deprecated field

The database comes last. Render runs `prisma migrate deploy` when a new revision boots, while the previous revision is still serving, so a column the old code reads must outlive it:

1. Stop reading and writing the column, and only relax its constraints (for example `DROP NOT NULL`). Ship that.
2. Drop the column in a later release, after a read-only check of production data and a `pnpm db:snapshot`.
