// The port the bet use cases store bets through (#242, ADR 0011). Prisma and
// in-memory adapters implement it; `test/betting/` holds both to one contract.
//
// Implementations throw domain errors: `NotFoundError` from get, update and
// delete when the id doesn't exist; `UnavailableError` when the store can't
// be reached.
//
// This layer imports nothing outside `src/domain/` (enforced by Biome).

import type { Page } from '../../domain/catalog-repository'
import type {
    Bet,
    BetDraft,
    BetMarket,
    BetPatch,
    BetSource,
    BetStatus,
} from './bet'

export interface BetFilter {
    source?: BetSource
    status?: BetStatus
    sport?: string
    market?: BetMarket
    /** Placed at or after. */
    placedFrom?: Date
    /** Placed at or before. */
    placedTo?: Date
}

export interface BetRepository {
    /** Newest placed first, then newest id. With no page, every match. */
    list(filter: BetFilter, page?: Page): Promise<Bet[]>
    get(id: number): Promise<Bet>
    /** Logs the bet as PENDING. */
    create(draft: BetDraft): Promise<Bet>
    update(id: number, patch: BetPatch): Promise<Bet>
    delete(id: number): Promise<Bet>
}
