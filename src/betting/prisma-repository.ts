// The `BetRepository` over Postgres (#242). Bets are private: RLS admits the
// admin only, and the shared client carries the request's claims.

import type { Bet, BetDraft, BetPatch } from '../domain/betting/bet'
import type { BetFilter, BetRepository } from '../domain/betting/repository'
import type { Page } from '../domain/catalog-repository'
import { NotFoundError } from '../domain/errors'
import {
    type PrismaClientSource,
    prismaRunner,
    sharedPrismaClient,
} from '../kinds/prisma-support'

const NEWEST_FIRST = [{ placedAt: 'desc' }, { id: 'desc' }]

/** Rows are the domain's shape already; legs come back as stored. */
const toBet = (row: any): Bet => ({ ...row, legs: row.legs ?? null })

function whereOf(filter: BetFilter) {
    const { placedFrom, placedTo, ...exact } = filter
    return {
        ...exact,
        ...((placedFrom || placedTo) && {
            placedAt: {
                ...(placedFrom && { gte: placedFrom }),
                ...(placedTo && { lte: placedTo }),
            },
        }),
    }
}

/**
 * Prisma won't take a bare `null` for a JSON column (it wants `DbNull`), and
 * no input clears the legs, so a null is left out rather than written.
 */
function writable<T extends { legs?: unknown }>(data: T) {
    const { legs, ...rest } = data
    return legs == null ? rest : { ...rest, legs }
}

export function createPrismaBetRepository(
    client: PrismaClientSource = sharedPrismaClient,
): BetRepository {
    const run = prismaRunner(client, {
        entity: 'Bet',
        // The table has no unique columns besides the id.
        conflict: 'Bet already exists',
    })

    return {
        list: (filter: BetFilter, page?: Page) =>
            run(async (db) =>
                (
                    await db.bet.findMany({
                        where: whereOf(filter),
                        orderBy: NEWEST_FIRST,
                        ...(page && { take: page.limit, skip: page.offset }),
                    })
                ).map(toBet),
            ),

        get: (id: number) =>
            run(async (db) => {
                const row = await db.bet.findUnique({ where: { id } })
                if (!row) throw new NotFoundError('Bet', id)
                return toBet(row)
            }),

        create: (draft: BetDraft) =>
            run(async (db) =>
                toBet(await db.bet.create({ data: writable(draft) })),
            ),

        update: (id: number, patch: BetPatch) =>
            run(
                async (db) =>
                    toBet(
                        await db.bet.update({
                            where: { id },
                            data: writable(patch),
                        }),
                    ),
                id,
            ),

        delete: (id: number) =>
            run(
                async (db) => toBet(await db.bet.delete({ where: { id } })),
                id,
            ),
    }
}
