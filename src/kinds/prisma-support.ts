// What every kind's Prisma adapter shares (ADR 0011): reaching the client,
// refusing the DB-less stubs, and turning Prisma's failures into domain
// errors. Prisma's types and error codes stay in the adapters; callers see
// domain types and domain errors only.

import {
    databaseUnavailableReason,
    initPrisma,
    prisma,
    registerPrismaModel,
} from '../db/index'
import type { CatalogRepository, Page } from '../domain/catalog-repository'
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
    id?: number,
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
 * `id` is the row the operation targets, so a P2025 becomes "not found".
 */
export function prismaRunner(
    client: PrismaClientSource,
    messages: PrismaErrorMessages,
) {
    return async function run<T>(
        fn: (db: any) => Promise<T>,
        id?: number,
    ): Promise<T> {
        try {
            return await fn(await client())
        } catch (err) {
            throw translatePrismaError(err, messages, id)
        }
    }
}

/** How a kind with no relations maps to its table. */
export interface PrismaCatalogMapping<View, Filter>
    extends PrismaErrorMessages {
    /** The Prisma model accessor, e.g. "movie". */
    model: string
    /** A row as Prisma returns it → the kind's view. */
    toView(row: any): View
    /** The kind's filter → a Prisma `where` clause. */
    where(filter: Filter): object
}

/**
 * A `CatalogRepository` for a kind whose rows have no relations: the draft
 * and patch are written as they are. Lists are newest first, `id` breaking
 * ties so paging is stable.
 *
 * The model is registered with `src/db` on first use (the no-database
 * registration), so adding a kind doesn't edit the shared model list.
 */
export function createPrismaCatalogRepository<
    View,
    Draft extends object,
    Patch extends object,
    Filter,
>(
    mapping: PrismaCatalogMapping<View, Filter>,
    client: PrismaClientSource = sharedPrismaClient,
): CatalogRepository<View, Draft, Patch, Filter> {
    const { model } = mapping
    const source: PrismaClientSource = async () => {
        registerPrismaModel(model)
        return client()
    }
    const run = prismaRunner(source, mapping)

    return {
        list: (filter: Filter, page: Page) =>
            run(async (db) => {
                const rows = await db[model].findMany({
                    where: mapping.where(filter),
                    take: page.limit,
                    skip: page.offset,
                    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                })
                return rows.map(mapping.toView)
            }),

        get: (id: number) =>
            run(async (db) => {
                const row = await db[model].findUnique({ where: { id } })
                if (!row) throw new NotFoundError(mapping.entity, id)
                return mapping.toView(row)
            }, id),

        create: (draft: Draft) =>
            run(async (db) =>
                mapping.toView(await db[model].create({ data: draft })),
            ),

        update: (id: number, patch: Patch) =>
            run(
                async (db) =>
                    mapping.toView(
                        await db[model].update({ where: { id }, data: patch }),
                    ),
                id,
            ),

        delete: (id: number) =>
            run(
                async (db) =>
                    mapping.toView(await db[model].delete({ where: { id } })),
                id,
            ),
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
