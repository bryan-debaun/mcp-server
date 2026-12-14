# @bryan-debaun/mcp-server

The MCP server and HTTP API behind bryandebaun.dev: the reading library catalog (books, authors, movies, video games, content creators, series, albums and artists), articles, the résumé, and betting-odds tools. GitHub issue and project work goes through the `gh` CLI; the GitHub tools this server once had were removed in #210.

## Features

- **Book Catalog REST API**: Manage books, authors, and ratings with full CRUD operations
- **OpenAPI 3.0 Specification**: Auto-generated API documentation with Swagger UI at `/docs`
- **Extensible Architecture**: Easily add new tool categories without major refactoring
- **Zod Validation**: All tool inputs are validated with zod schemas
- **Error Handling**: Graceful error handling with clear messages
- **HTTP Stream & SSE Transport**: Hosts MCP over `POST /mcp` (NDJSON stream) and SSE fallback at `GET /mcp` with `POST /mcp/events` for event delivery. Protect endpoints with `MCP_API_KEY` using `Authorization: Bearer <MCP_API_KEY>`.

## Available Tools

### Database - Books

| Tool          | Description                               | Parameters                                                                   |
| ------------- | ----------------------------------------- | ---------------------------------------------------------------------------- |
| `list-books`  | List books with optional filters          | `limit?`, `offset?`, `search?`, `authorId?`, `minRating?`                    |
| `get-book`    | Get book details with authors and ratings | `id`                                                                         |
| `create-book` | Create a new book (admin)                 | `title`, `description?`, `isbn?`, `publishedAt?`, `authorIds?`, `createdBy?` |
| `update-book` | Update book details (admin)               | `id`, `title?`, `description?`, `isbn?`, `publishedAt?`, `authorIds?`        |
| `delete-book` | Delete a book (admin)                     | `id`                                                                         |

### Database - Authors

| Tool            | Description                       | Parameters                               |
| --------------- | --------------------------------- | ---------------------------------------- |
| `list-authors`  | List authors with optional search | `limit?`, `offset?`, `search?`           |
| `get-author`    | Get author details with books     | `id`                                     |
| `create-author` | Create a new author (admin)       | `name`, `bio?`, `website?`, `createdBy?` |
| `update-author` | Update author details (admin)     | `id`, `name?`, `bio?`, `website?`        |
| `delete-author` | Delete an author (admin)          | `id`                                     |

### Database - Reviews

Any work or creator can be reviewed, and reviews accumulate. A work's `rating` and `ratedAt` show the newest rating given, and its `review` the newest text, so a later note with no rating doesn't hide the last rating. `subject` is a kind's name: `book`, `author`, `movie`, `videogame`, `content-creator`, `series`, `album` or `artist`.

| Tool            | Description                                         | Parameters                                                                                  |
| --------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `add-review`    | Review a work or a creator (admin)                  | `subject`, `id`, `rating?` (1-10), `body?`, `reviewedAt?` (one of `rating`/`body` required) |
| `list-reviews`  | A subject's reviews, newest first                   | `subject`, `id`, `limit?`, `offset?`                                                        |
| `update-review` | Edit a review; only the fields given change (admin) | `reviewId`, `rating?`, `body?`, `reviewedAt?`                                               |
| `delete-review` | Delete a review (admin)                             | `reviewId`                                                                                  |

## REST API & OpenAPI Documentation

The server exposes a RESTful API for all book catalog operations with auto-generated OpenAPI 3.0 documentation.

### Interactive API Documentation

Access Swagger UI for interactive API exploration:

- **Local**: `http://localhost:3000/docs`
- **Production**: `https://your-server.onrender.com/docs`

### Endpoints

#### Public Endpoints (No Authentication)

- `GET /api/books` - List books with filtering
- `GET /api/books/:id` - Get book details
- `GET /api/authors` - List authors
- `GET /api/authors/:id` - Get author details
- `GET /api/{kind}/:id/reviews` - A book's, movie's, game's, author's or content creator's reviews (e.g. `/api/books/12/reviews`)

#### Admin Endpoints (Require JWT Authentication)

- `POST /api/books` - Create book
- `PUT /api/books/:id` - Update book
- `DELETE /api/books/:id` - Delete book
- `POST /api/authors` - Create author
- `PUT /api/authors/:id` - Update author
- `DELETE /api/authors/:id` - Delete author
- `POST /api/{kind}/:id/reviews` - Add a review
- `PATCH /api/reviews/:reviewId` - Edit a review
- `DELETE /api/reviews/:reviewId` - Delete a review
- `GET /api/{books,movies,videogames,albums}/suggest?q=` - Title suggestions from Open Library, TMDB, IGDB or MusicBrainz (#285)
- `GET /api/books/lookup?isbn=`, `/api/movies/lookup?tmdbId=`, `/api/videogames/lookup?igdbId=`, `/api/albums/lookup?musicbrainzId=` - One work as a draft of the create input; nothing is saved

### OpenAPI Specification

Download the raw OpenAPI spec:

- **Local**: `http://localhost:3000/docs/swagger.json`
- **Production**: `https://your-server.onrender.com/docs/swagger.json`

Use this spec to generate client SDKs for any language using tools like [OpenAPI Generator](https://openapi-generator.tech/).

## Prerequisites

- **Node.js 24 (active LTS)**: The toolchain (Docker image, CI, `.nvmrc`) targets Node 24; 20+ is the supported minimum (`engines.node`)
- **pnpm**: This project uses [pnpm](https://pnpm.io) as its package manager (pinned via the `packageManager` field in `package.json`). The easiest way to get the right version is Corepack, which ships with Node.js — run `corepack enable` once and pnpm commands will use the pinned version automatically.
- **PostgreSQL Database**: Required for the catalog, articles, résumé and bets (the server starts without one, and reports those as unavailable)

## Environment Variables

Create a `.env` file in the project root:

```env
# Required for database features
DATABASE_URL=postgresql://user:password@localhost:5432/dbname

# Optional: For HTTP MCP transport authentication
# When `MCP_API_KEY` is set, MCP transport endpoints (eg. `/mcp`) and DB-dependent routes (`/api/*` for books/authors/ratings) require `Authorization: Bearer <MCP_API_KEY>`.
MCP_API_KEY=your-secret-key

> Note: The gateway key may also be sent via the `X-Mcp-Api-Key` header. This is a first-class, supported second factor for callers whose `Authorization` header already carries a Supabase user JWT (e.g. the website's admin requests, which send `Authorization: Bearer <SUPABASE_JWT>` + `X-Mcp-Api-Key: <MCP_API_KEY>`). Pure MCP clients may instead send the key directly as `Authorization: Bearer <MCP_API_KEY>`.

# Optional: For admin endpoints
INTERNAL_ADMIN_KEY=your-admin-key
ADMIN_DEBUG_ENABLED=true

# Optional: Sentry error alerting. When SENTRY_DSN is set, unhandled errors and
# every logger.error are reported to Sentry. Unset = disabled (dev/test default).
SENTRY_DSN=https://<key>@o<org>.ingest.sentry.io/<project>

# Optional: catalog lookups (#285). Without them, movie and game lookups answer 503.
TMDB_READ_ACCESS_TOKEN=
TWITCH_CLIENT_ID=
TWITCH_CLIENT_SECRET=
# SENTRY_ENVIRONMENT=production        # defaults to NODE_ENV
# SENTRY_TRACES_SAMPLE_RATE=0          # 0..1; 0 = errors only (no perf tracing)
# SENTRY_RELEASE=mcp-server@0.1.0
```

## Installation

1. **C

2. **Database Setup** (if using book catalog features):

    ```bash
    # Run migrations
    pnpm exec prisma migrate deploy
    ```

    **Deploy-time seeding (recommended)**

    ```bash
    # Seed initial data (creates admin user and sample books)
    # NOTE: Run this as a deploy step (CI or Render deploy hook) to avoid re-seeding on cold-starts
    pnpm run prisma:seed
    ```

    Example GitHub Actions snippet (run seed after migrations):

    ```yaml
    jobs:
      deploy:
        runs-on: ubuntu-latest
        steps:
          - uses: actions/checkout@v4
          - uses: pnpm/action-setup@v4
          - uses: actions/setup-node@v4
            with:
              node-version: 24
              cache: 'pnpm'
          - run: pnpm install --frozen-lockfile
          - run: pnpm exec prisma migrate deploy
          - run: pnpm run prisma:seed
    ```

    Render: you can add a post-deploy command in your service settings (Render UI) to run `pnpm run prisma:seed`, or use a Deploy Hook to trigger seeding after deploy.

    ```bash
    git clone https://github.com/bryan-debaun/mcp-server.git
    cd mcp-server
    ```

3. **Install dependencies**:

    ```bash
    pnpm install
    ```

4. **Build**:

    ```bash
    pnpm run build
    ```

## VS Code Configuration

### Option 1: Remote (Deployed Server — Recommended)

Connect any VS Code installation to the deployed Render instance over HTTP Stream. Open your user MCP config (Command Palette → **MCP: Open User Configuration**) and add:

```json
{
    "servers": {
        "bryan-debaun-mcp": {
            "type": "http",
            "url": "https://mcp-server.onrender.com/mcp",
            "headers": {
                "Authorization": "Bearer ${input:mcpApiKey}"
            }
        }
    },
    "inputs": [
        {
            "id": "mcpApiKey",
            "type": "promptString",
            "description": "MCP API Key",
            "password": true
        }
    ]
}
```

VS Code will prompt once for the `MCP_API_KEY` the first time the server connects. The key is stored securely in VS Code's secret storage and reused for subsequent sessions.

> **Note for other apps**: Any MCP client that supports HTTP Stream transport can connect the same way. Point it at `https://mcp-server.onrender.com/mcp` with `Authorization: Bearer <MCP_API_KEY>`.

---

### Option 2: Local (stdio — for development)

Run the server from a local build. Useful when iterating on the server itself.

Create or update `.vscode/mcp.json` in your workspace, or add to your VS Code user MCP config:

```json
{
    "servers": {
        "bryan-debaun-mcp-local": {
            "type": "stdio",
            "command": "node",
            "args": ["C:/path/to/mcp-server/dist/index.js"],
            "env": {
                "MCP_TRANSPORT": "stdio"
            }
        }
    }
}
```

### Option 3: Legacy User Configuration

Add to your VS Code user settings (use Command Palette → "MCP: Open User Configuration"):

````json
{
  "servers": {
    "bryan-debaun-mcp": {
### VS Code Copilot

Once configured, the MCP tools are available in VS Code Copilot chat:

1. Open Copilot Chat (`Ctrl+Alt+I`)
2. Enable the MCP server from the Tools picker
3. Ask questions like:
   - "List open issues in bryan-debaun/mcp-server"
   - "Show me issue #2 in bryan-debaun/mcp-server"
   - "Create an issue titled 'Bug fix' in owner/repo"
   - "Close issue #5 in owner/repo with comment 'Fixed in PR #10'"
   - "List all books in the catalog"
   - "Show me books by Brandon Sanderson"

### HTTP API

The server also exposes HTTP endpoints for direct access:

#### Books

```bash
# List books
curl http://localhost:8080/api/books?limit=10

# Get book by ID
curl http://localhost:8080/api/books/1

# Create book (requires admin JWT)
curl -X POST http://localhost:8080/api/books \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_JWT" \
  -H "X-INTERNAL-KEY: YOUR_ADMIN_KEY" \
  -d '{
    "title": "New Book",
    "description": "A great book",
    "isbn": "978-1234567890",
    ├── db/
│   │   └── index.ts          # Prisma client initialization
│   ├── http/
│   │   ├── server.ts         # HTTP server setup
│   │   ├── books-route.ts    # Book catalog endpoints
│   │   ├── authors-route.ts  # Author endpoints
│   │   └── ratings-route.ts  # Rating endpoints
│   └── tools/
│       ├── index.ts          # Tool registration aggregator
│       ├── local.ts          # Tool dispatcher for HTTP routes
│       ├── results.ts        # MCP tool result helpers
│       └── db/               # Database tool categories
│           ├── books/        # Book CRUD tools
│           ├── authors/      # Author CRUD tools
│           └── ratings/      # Rating CRUD tools
├── prisma/
│   ├── schema.prisma         # Database schema
│   ├── seed.ts               # Initial data seeding
│   └── migrations/           # Database migr
  -H "X-INTERNAL-KEY: YOUR_ADMIN_KEY" \
  -d '{"title": "Updated Title"}'

# Delete book
curl -X DELETE http://localhost:8080/api/books/1 \
  -H "Authorization: Bearer YOUR_JWT" \
  -H "X-INTERNAL-KEY: YOUR_ADMIN_KEY"
````

#### Authors

```bash
# List authors
curl http://localhost:8080/api/authors?limit=10

# Get author by ID (includes their books)
curl http://localhost:8080/api/authors/1

# Create author (requires admin JWT)
curl -X POST http://localhost:8080/api/authors \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_JWT" \
  -H "X-INTERNAL-KEY: YOUR_ADMIN_KEY" \
  -d '{
    "name": "New Author",
    "bio": "Author biography",
    "website": "https://example.com"
  }'
```

#### Ratings

```bash
# List all ratings
curl http://localhost:8080/api/ratings?limit=10

# Get my ratings (requires JWT)
curl http://localhost:8080/api/users/me/ratings \
  -H "Authorization: Bearer YOUR_JWT"

# Create or update rating (requires JWT)
curl -X POST http://localhost:8080/api/ratings \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_JWT" \
  -d '{
    "bookId": 1,
    "rating": 8,
    "review": "Great book!"
  }'

# Delete rating (requires JWT, owner or admin)
curl -X DELETE http://localhost:8080/api/ratings/1 \
  -H "Authorization: Bearer YOUR_JWT"
```

Once configured, the MCP tools are available in VS Code Copilot chat:

1. Open Copilot Chat (`Ctrl+Alt+I`)
2. Enable the MCP server from the Tools picker
3. Ask questions like:
    - "List open issues in bryan-debaun/mcp-server"
    - "Show me issue #2 in bryan-debaun/mcp-server"
    - "Create an issue titled 'Bug fix' in owner/repo"
    - "Close issue #5 in owner/repo with comment 'Fixed in PR #10'"

## Development

```bash
# Build
pnpm run build

# Watch mode (rebuild on changes)
pnpm run dev

# Run tests
pnpm test

# Run tests in watch mode
pnpm run test:watch

# Type check
pnpm run typecheck
```

## Project Structure

One set of use cases behind two surfaces: MCP tools and a REST API. The
layering is ADR 0011's; [CLAUDE.md](CLAUDE.md) has the detail.

```
mcp-server/
├── src/
│   ├── index.ts              # Entry point: picks stdio or HTTP (transport-selection.ts)
│   ├── server.ts             # McpServer factory
│   ├── config.ts             # Env vars, validated with Zod
│   ├── capabilities.ts       # Optional integrations (Spotify, odds, Sentry) and their state
│   ├── composition.ts        # Composition root: picks Prisma or in-memory adapters
│   ├── domain/               # Pure rules: item status, ratings, reviews, betting, publishing
│   ├── kinds/                # Catalog kinds (books, authors, movies, games, creators),
│   │                         #   each one defineResourceKind() call: tools + routes + spec
│   ├── betting/              # Bets: use cases, repositories, tools, routes
│   ├── publishing/           # Articles, the résumé, résumé download requests: same shape
│   ├── reviews/              # Reviews of any work or creator
│   ├── odds/                 # Odds analysis (The Odds API), REST routes
│   ├── tools/                # MCP tool registration and input schemas; the user tools
│   ├── http/
│   │   ├── server.ts         # Express app: health, metrics, MCP over HTTP, REST
│   │   ├── zod-route.ts      # defineRoute(): Zod-first routes (ADR 0010)
│   │   ├── routes/           # Every Zod route, listed; Spotify's live here
│   │   └── middleware/       # Gateway key, audit log, DB request context
│   ├── adapters/             # Spotify and The Odds API clients
│   ├── auth/                 # JWT verification, admin checks, user directory
│   ├── db/                   # Prisma client, migration status, RLS request context
│   └── openapi/              # Zod → OpenAPI registry
├── prisma/                   # Schema, migrations, seed
├── openapi/openapi.json      # The committed REST contract (generated; checked by oasdiff)
├── packages/mcp-client/      # @bryandebaun/mcp-client, published to npm
├── test/                     # Vitest, mirroring src/
├── features/                 # BDD scenarios (Cucumber), against the real app
├── tools/bruno/              # Bruno API collection, generated from the spec
├── scripts/                  # Spec generation, client versioning, DB and auth helpers
└── docs/                     # ADRs, runbooks, operational readiness review
```

## Adding New Tools

To add a new tool category (e.g., Git operations):

1. Create a new folder: `src/tools/git/`
2. Implement tools following the pattern in `odds/` (a catalog kind goes in `src/kinds/` instead: see CLAUDE.md)
3. Create a registration function: `registerGitTools(server)`
4. Import and call it in `src/tools/index.ts`
