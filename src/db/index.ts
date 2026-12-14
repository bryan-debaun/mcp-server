import { config } from '../config'
import { logger } from '../logger'
import { withRequestClaims, writeTransaction } from './with-request-claims'

// `prisma` is captured by reference by importers. `initPrisma()` populates it
// with either a real PrismaClient (model accessors + raw helpers forwarded) or,
// when `DATABASE_URL` is unset or the client can't load, a set of stubs so the
// server still starts in a degraded, DB-less mode (reads empty, writes throw).
// It stays a plain mutable object so tests can override individual models.
export const prisma: any = {}

let prismaReadyPromise: Promise<void> | null = null

// Why the database is unusable, or null when a real client is connected (or
// initialisation hasn't run yet). Repository adapters check this so that a
// missing database surfaces as "unavailable" instead of the stubs' empty reads.
let unavailableReason: string | null = null

/** Why the database can't be used, or null if it can. Call after `initPrisma()`. */
export function databaseUnavailableReason(): string | null {
    return unavailableReason
}

/**
 * Models the application uses directly — the source of truth for both stub
 * generation and real-client forwarding. Keep in sync with `prisma/schema.prisma`;
 * the `test/db/stub-coverage.test.ts` guard fails if a schema model is neither
 * here nor owned by a registered kind. (`user`/`role`/`auditLog` are retained
 * beyond the current schema for the users tools and admin audit logging.)
 *
 * Models owned by a resource kind (ADR 0011, #229) are not listed: the kind's
 * Prisma adapter calls `registerPrismaModel` instead, so adding a kind doesn't
 * edit this file.
 */
export const MODEL_NAMES = [
    'user',
    'profile',
    'role',
    'auditLog',
    'article',
    'resume',
    'resumeDownloadRequest',
    'bet',
    'rating',
    'integrationToken',
] as const

/** Every model to forward or stub: `MODEL_NAMES` plus those kinds registered. */
const models = new Set<string>(MODEL_NAMES)

/**
 * How to install one model on `prisma` once initialisation has picked a real
 * client or stubs. Null until then: a model registered earlier is installed
 * with the rest.
 */
let installModel: ((name: string) => void) | null = null

/**
 * Make a model available on `prisma`, forwarded from the real client or
 * stubbed when there is none. Idempotent, and safe before or after
 * `initPrisma()`. Resource kinds call it for the models they own.
 */
export function registerPrismaModel(name: string): void {
    if (models.has(name)) return
    models.add(name)
    installModel?.(name)
}

/** A model stub: reads resolve empty, writes throw a clear "not configured" error. */
function makeStubModel(fail: () => never) {
    return {
        findMany: async (_opts?: any) => [],
        findUnique: async (_opts?: any) => null,
        findFirst: async (_opts?: any) => null,
        count: async (_opts?: any) => 0,
        create: async (_data?: any) => fail(),
        update: async (_opts?: any) => fail(),
        updateMany: async (_opts?: any) => fail(),
        upsert: async (_opts?: any) => fail(),
        delete: async (_opts?: any) => fail(),
        deleteMany: async (_opts?: any) => fail(),
    }
}

/**
 * Install DB-less stubs onto `prisma`. Used both when `DATABASE_URL` is unset and
 * when the Prisma client fails to load; `reason` is the error thrown by writes.
 */
function applyStubs(reason: string) {
    unavailableReason = reason
    const fail = (): never => {
        throw new Error(reason)
    }

    prisma.$queryRaw = async () => fail()
    prisma.$executeRaw = async () => fail()
    prisma.$transaction = async () => fail()
    prisma.$writeTransaction = async () => fail()
    prisma.$disconnect = async () => {
        /* noop */
    }

    installModel = (name) => {
        prisma[name] = makeStubModel(fail)
    }
    for (const name of models) installModel(name)

    // A couple of stubs intentionally return values rather than throwing so
    // best-effort callers (role provisioning, audit logging) don't crash sans DB.
    prisma.role = {
        findUnique: async () => null,
        create: async () => ({ id: 1, name: 'user' }),
    }
    prisma.auditLog = { create: async () => ({ id: 1 }) }
}

export async function initPrisma() {
    if (prismaReadyPromise) return prismaReadyPromise

    const dbUrl = config.database.url
    if (!dbUrl) {
        // No DB configured: provide safe stubs so the server (e.g. GitHub-only
        // tooling, preview envs) still runs without a database.
        applyStubs('DATABASE_URL not configured')
        prismaReadyPromise = Promise.resolve()
        return prismaReadyPromise
    }

    prismaReadyPromise = (async () => {
        try {
            const { PrismaClient } = (await import('@prisma/client')) as any
            const { PrismaPg } = (await import('@prisma/adapter-pg')) as any
            const adapter = new PrismaPg({ connectionString: dbUrl })
            const real = new PrismaClient({ adapter })

            // Identity-carrying client: writes run inside a transaction that
            // sets `request.jwt.claims.*` first, so RLS policies can evaluate
            // who is acting. Reads deliberately skip this — see
            // `IDENTITY_REQUIRED_OPERATIONS`.
            const scoped = withRequestClaims(real)

            // Forward the raw helpers and model accessors onto the shared `prisma`
            // object. Direct assignment keeps each model reassignable by tests.
            prisma.$queryRaw = (...args: any[]) => real.$queryRaw(...args)
            prisma.$executeRaw = (...args: any[]) => real.$executeRaw(...args)
            prisma.$transaction = (...args: any[]) => real.$transaction(...args)
            // Several writes as one transaction, claims included. See
            // `writeTransaction`.
            prisma.$writeTransaction = writeTransaction(real)
            prisma.$disconnect = () =>
                real.$disconnect ? real.$disconnect() : Promise.resolve()

            installModel = (name) => {
                if (name in scoped) prisma[name] = (scoped as any)[name]
            }
            for (const name of models) installModel(name)

            unavailableReason = null
            logger.info('PrismaClient initialized successfully')
        } catch (err) {
            logger.error(
                'failed to initialize PrismaClient dynamically; falling back to stub',
                err,
            )
            applyStubs('PrismaClient not initialized')
        }
    })()

    return prismaReadyPromise
}

export function prismaReady() {
    return prismaReadyPromise ?? Promise.resolve()
}

export async function testConnection() {
    // Wait for the async Prisma initialization to complete to avoid races in tests/CI
    await initPrisma()

    // Basic connectivity check with retries to tolerate transient connection errors
    const maxAttempts = 10
    const delayMs = 500
    let lastErr: any = null
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
            const res = await (prisma as any).$queryRaw`SELECT 1 as ok`
            return res
        } catch (err) {
            lastErr = err
            logger.warn(
                `testConnection attempt ${attempt} failed:`,
                (err as any)?.message ?? err,
            )
            if (attempt < maxAttempts) {
                await new Promise((r) => setTimeout(r, delayMs))
                continue
            }
            break
        }
    }

    // If we get here, all retries failed — surface the last error for diagnostics
    throw lastErr
}
