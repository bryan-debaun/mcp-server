// What every kind's Prisma adapter shares (ADR 0011): reaching the client,
// refusing the DB-less stubs, and turning Prisma's failures into domain
// errors. Prisma's types and error codes stay in the adapters; callers see
// domain types and domain errors only.

import { databaseUnavailableReason, initPrisma, prisma } from '../db/index'
import {
    ConflictError,
    NotFoundError,
    UnavailableError,
    ValidationError,
} from '../domain/errors'
import { logger } from '../logger'

/** Resolves the Prisma client, or throws `UnavailableError` if there is none. */
export type PrismaClientSource = () => Promise<any>

/**
 * The shared client from `src/db`, once initialised. When `DATABASE_URL` is
 * unset or the client failed to load, `src/db` installs stubs whose reads
 * return empty results; this refuses to use them.
 */
export const sharedPrismaClient: PrismaClientSource = async () => {
    await initPrisma()
    const reason = databaseUnavailableReason()
    if (reason) throw new UnavailableError(reason)
    return prisma
}

// Connection-level failures: the server, not the request, is the problem.
// https://www.prisma.io/docs/orm/reference/error-reference
const CONNECTION_CODES = new Set([
    'P1000',
    'P1001',
    'P1002',
    'P1008',
    'P1011',
    'P1017',
])

/** What a kind says about its own failures. */
export interface PrismaErrorMessages {
    /** The entity name in "<entity> not found", e.g. "Movie". */
    entity: string
    /** The message for a unique-constraint violation (P2002). */
    conflict: string
    /** The message for a missing referenced row (P2003), if the kind has references. */
    missingReference?: string
}

/** Translate a Prisma failure into a domain error. Unknown errors pass through. */
export function translatePrismaError(
    err: any,
    messages: PrismaErrorMessages,
    id?: number | string,
): unknown {
    if (err instanceof UnavailableError) return err
    const code: string | undefined = err?.code
    if (code === 'P2025' && id !== undefined) {
        return new NotFoundError(messages.entity, id)
    }
    if (code === 'P2002') return new ConflictError(messages.conflict)
    if (code === 'P2003' && messages.missingReference) {
        return new ValidationError(messages.missingReference)
    }
    if (
        (code && CONNECTION_CODES.has(code)) ||
        err?.name === 'PrismaClientInitializationError'
    ) {
        // Log the detail; the error a caller sees doesn't carry hostnames.
        logger.error(
            `${messages.entity.toLowerCase()} repository: database connection failed`,
            err,
        )
        return new UnavailableError('connection failed')
    }
    return err
}

/**
 * Run one repository operation against the client, translating failures.
 * `id` is the row the operation targets (an id, or a unique key such as a
 * slug), so a P2025 becomes "not found".
 */
export function prismaRunner(
    client: PrismaClientSource,
    messages: PrismaErrorMessages,
) {
    return async function run<T>(
        fn: (db: any) => Promise<T>,
        id?: number | string,
    ): Promise<T> {
        try {
            return await fn(await client())
        } catch (err) {
            throw translatePrismaError(err, messages, id)
        }
    }
}

/**
 * The catalog's `search`: a case-insensitive match on any of `fields`, by
 * default a work's title and description.
 */
export function searchClause(
    search: string | undefined,
    fields: readonly string[] = ['title', 'description'],
) {
    if (!search) return {}
    return {
        OR: fields.map((field) => ({
            [field]: { contains: search, mode: 'insensitive' },
        })),
    }
}
