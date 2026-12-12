// Boot-time question for scripts/docker-entrypoint.sh: does the database need
// `prisma migrate deploy`?
//
// Answered with one query over `pg` (a prod dependency) instead of starting the
// Prisma CLI. On almost every boot nothing is pending, so the CLI (and its
// schema engine) never has to load into the 512 MB instance.
//
// Same rule as src/db/migration-status.ts (the /healthz?deep=1 backstop): a
// migration counts as applied only if it finished and was not rolled back.
// Plain .mjs on purpose: it runs from the runtime image, which has node and the
// pruned node_modules but no TypeScript toolchain.
//
// Exit codes (the entrypoint branches on them):
//   0  up to date: skip migrate deploy
//   10 pending: run migrate deploy (also when _prisma_migrations doesn't exist yet)
//   20 unreachable: the database didn't answer (paused Supabase project?)
//   30 the check itself failed: let migrate deploy decide, as before this existed
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import pg from 'pg'

const url = process.env.DATABASE_URL
const say = (msg) => console.log(`[boot] ${msg}`)

function onDisk() {
    return readdirSync(join(process.cwd(), 'prisma', 'migrations'), {
        withFileTypes: true,
    })
        .filter((e) => e.isDirectory())
        .map((e) => e.name)
        .sort()
}

// Try the URL as-is first (so `sslmode` in it is honoured), then force TLS.
// Same reasoning as db_reachable() in the entrypoint.
async function connect() {
    let lastErr
    for (const extra of [{}, { ssl: { rejectUnauthorized: false } }]) {
        const client = new pg.Client({
            connectionString: url,
            connectionTimeoutMillis: 10000,
            ...extra,
        })
        try {
            await client.connect()
            return client
        } catch (err) {
            lastErr = err
            await client.end().catch(() => undefined)
        }
    }
    throw lastErr
}

async function main() {
    let migrations
    try {
        migrations = onDisk()
    } catch (err) {
        say(`migration check: cannot read prisma/migrations (${err.message})`)
        return 30
    }

    let client
    try {
        client = await connect()
    } catch (err) {
        say(
            `migration check: database unreachable (${err.code ?? err.message})`,
        )
        return 20
    }

    try {
        const { rows } = await client.query(
            `SELECT migration_name FROM _prisma_migrations
             WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`,
        )
        const applied = new Set(rows.map((r) => r.migration_name))
        const pending = migrations.filter((m) => !applied.has(m))
        if (pending.length === 0) {
            say(`migration check: all ${migrations.length} applied`)
            return 0
        }
        say(`migration check: ${pending.length} pending: ${pending.join(', ')}`)
        return 10
    } catch (err) {
        // 42P01: relation does not exist. A fresh database with no migration
        // history: everything is pending.
        if (err.code === '42P01') {
            say('migration check: no _prisma_migrations table yet; all pending')
            return 10
        }
        say(`migration check failed (${err.code ?? err.message})`)
        return 30
    } finally {
        await client.end().catch(() => undefined)
    }
}

process.exit(await main())
