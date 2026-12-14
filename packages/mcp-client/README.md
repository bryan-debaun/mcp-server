# @bryandebaun/mcp-client

Typed client for the [bad-mcp](https://github.com/bryan-debaun/mcp-server) REST API. It is generated from the server's committed OpenAPI spec ([`openapi/openapi.json`](../../openapi/openapi.json)) with [swagger-typescript-api](https://github.com/acacode/swagger-typescript-api), plus a small hand-written factory that sets the auth headers.

## Use

```ts
import { createMcpClient, type BookWithAuthors } from '@bryandebaun/mcp-client'

// Read path: the gateway key only.
const api = createMcpClient({
    baseURL: process.env.MCP_BASE_URL!,
    apiKey: process.env.MCP_API_KEY,
    userAgent: 'bryandebaun.dev',
})
const { data } = await api.api.listBooks()

// Admin path: the user's Supabase JWT plus the gateway key.
const admin = createMcpClient({
    baseURL,
    apiKey,
    userToken: session.access_token,
})
await admin.api.createBook({ title: 'Dune' })
```

The server checks two credentials that both want `Authorization`: the gateway key and, on admin routes, a Supabase JWT. With a `userToken`, the JWT goes in `Authorization` and the key in `X-Mcp-Api-Key`; without one, the key goes in `Authorization`. `createMcpClient` handles this so callers don't need to know the server's middleware order.

## Versioning

Versions follow the REST contract. On every push to `main` that changes the spec or this package, [`publish-mcp-client.yml`](../../.github/workflows/publish-mcp-client.yml) compares the spec with the last published one:

| Change                                              | Bump  |
| --------------------------------------------------- | ----- |
| Breaking (route removed, response field removed, …) | major |
| Any other spec change                               | minor |
| Only this package changed                           | patch |

PRs that break the contract fail the `OpenAPI contract` check unless labelled `breaking-change`. Each release is tagged `mcp-client-vX.Y.Z` on the commit it was built from.

## Develop

From the repo root:

```sh
pnpm run build:spec      # regenerate the spec and src/api-client.ts (gitignored)
pnpm run client:build    # compile to dist/
pnpm exec vitest run test/mcp-client
```

## First publish (one time)

npm only lets you set up trusted publishing for a package that already exists, so version 1.0.0 is published by hand.

1. On npmjs.com, sign in and make sure the `@bryandebaun` scope is yours: either your username is `bryandebaun`, or create a free organization named `bryandebaun`.
2. With this package merged to `main`, publish from a clean checkout of `main`: (the `&&` chains need Git Bash or PowerShell 7; in Windows PowerShell 5.1 run the commands one per line)

    ```sh
    git switch main && git pull
    pnpm install
    pnpm run client:generate && pnpm run client:build
    cd packages/mcp-client
    npm version 1.0.0 --no-git-tag-version
    npm login
    npm publish
    git checkout package.json
    git tag mcp-client-v1.0.0 && git push origin mcp-client-v1.0.0
    ```

3. On npmjs.com, open the package → **Settings** → **Trusted publishing** → **GitHub Actions**, and enter: user `bryan-debaun`, repository `mcp-server`, workflow `publish-mcp-client.yml`, no environment. Fields are case-sensitive. Under **Allowed actions**, tick **npm publish** as well as _npm publish stage_: new entries allow only staged publishing by default, and the workflow then fails with `403 OIDC permission denied for this action`.
4. **Within 2 days** (npm drops a trusted-publisher setup that hasn't published by then), run the workflow by hand to confirm it works: Actions → _Publish MCP client_ → _Run workflow_ → force `patch`. That publishes 1.0.1 with provenance. npm scans a new version before serving it, so it can show as not found for a few minutes after the run succeeds.
5. Optional, recommended: in the package settings, require trusted publishing and disallow tokens, so only this workflow can publish.
