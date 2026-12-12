// An in-memory `BetRepository`, for tests that need no database. It holds to
// the same contract as the Prisma adapter (test/betting/ runs both).

import type { Bet, BetDraft, BetPatch } from '../domain/betting/bet'
import type { BetFilter, BetRepository } from '../domain/betting/repository'
import type { Clock, Page } from '../domain/catalog-repository'
import { NotFoundError } from '../domain/errors'

function matches(bet: Bet, filter: BetFilter): boolean {
    if (filter.source && bet.source !== filter.source) return false
    if (filter.status && bet.status !== filter.status) return false
    if (filter.sport && bet.sport !== filter.sport) return false
    if (filter.market && bet.market !== filter.market) return false
    if (filter.placedFrom && bet.placedAt < filter.placedFrom) return false
    if (filter.placedTo && bet.placedAt > filter.placedTo) return false
    return true
}

function newestFirst(a: Bet, b: Bet): number {
    return b.placedAt.getTime() - a.placedAt.getTime() || b.id - a.id
}

const copy = (bet: Bet): Bet => ({
    ...bet,
    legs: bet.legs?.map((leg) => ({ ...leg })) ?? null,
})

export function createMemoryBetRepository(
    clock: Clock = () => new Date(),
): BetRepository {
    const rows = new Map<number, Bet>()
    let nextId = 1

    const find = (id: number): Bet => {
        const row = rows.get(id)
        if (!row) throw new NotFoundError('Bet', id)
        return row
    }

    return {
        async list(filter: BetFilter, page?: Page) {
            const found = [...rows.values()]
                .filter((bet) => matches(bet, filter))
                .sort(newestFirst)
            return (
                page
                    ? found.slice(page.offset, page.offset + page.limit)
                    : found
            ).map(copy)
        },

        get: async (id: number) => copy(find(id)),

        async create(draft: BetDraft) {
            const now = clock()
            const bet: Bet = {
                ...draft,
                id: nextId++,
                status: 'PENDING',
                payout: null,
                settledAt: null,
                createdAt: now,
                updatedAt: now,
            }
            rows.set(bet.id, bet)
            return copy(bet)
        },

        async update(id: number, patch: BetPatch) {
            const revised: Bet = { ...find(id), ...patch, updatedAt: clock() }
            rows.set(id, revised)
            return copy(revised)
        },

        async delete(id: number) {
            const bet = find(id)
            rows.delete(id)
            return copy(bet)
        },
    }
}
