// The bet use cases (#242), shared by the MCP tools and the REST routes.
// Time comes from the injected clock; the rules from `src/domain/betting/`.

import {
    type Bet,
    type BetMarket,
    type BetSource,
    type BetStatus,
    draftBet,
    reviseBet,
    type SettledStatus,
} from '../domain/betting/bet'
import { type BetMetrics, computeMetrics } from '../domain/betting/metrics'
import type { BetFilter, BetRepository } from '../domain/betting/repository'
import { settle } from '../domain/betting/settlement'
import type { Clock } from '../domain/catalog-repository'
import { ValidationError } from '../domain/errors'
import { parseDate } from '../kinds/input'

type Input = Record<string, unknown>

/** A bet as the API publishes it: dates as ISO strings. */
export interface BetResource {
    id: number
    placedAt: string
    sport: string
    league: string | null
    event: string
    market: BetMarket
    selection: string
    line: number | null
    oddsAmerican: number
    stake: number
    book: string
    status: BetStatus
    settledAt: string | null
    payout: number | null
    source: BetSource
    aiModel: string | null
    aiRationale: string | null
    aiEstProb: number | null
    aiEV: number | null
    closingLine: number | null
    closingOddsAmerican: number | null
    legs: unknown
    notes: string | null
    createdAt: string
    updatedAt: string
}

export interface BetPage {
    bets: BetResource[]
    /** The number of bets on this page, as it has always been. */
    total: number
    limit: number
    offset: number
}

export interface BetAnalytics {
    overall: BetMetrics
    bySource: Record<BetSource, BetMetrics>
}

export interface BetOperations {
    list(input?: Input): Promise<BetPage>
    analytics(input?: Input): Promise<BetAnalytics>
    get(id: number): Promise<BetResource>
    create(input: Input): Promise<BetResource>
    update(id: number, input: Input): Promise<BetResource>
    /** `input`: `status`, optional `payout`, and `correction` to change a settled result. */
    settle(id: number, input: Input): Promise<BetResource>
    remove(id: number): Promise<BetResource>
}

const DEFAULT_LIMIT = 100

export function toBetResource(bet: Bet): BetResource {
    return {
        ...bet,
        placedAt: bet.placedAt.toISOString(),
        settledAt: bet.settledAt?.toISOString() ?? null,
        createdAt: bet.createdAt.toISOString(),
        updatedAt: bet.updatedAt.toISOString(),
    }
}

function date(field: string, value: unknown): Date | undefined {
    const parsed = parseDate(field, value)
    if (parsed === null)
        throw new ValidationError(`Invalid ${field}: not a date`)
    return parsed
}

/**
 * The filters `list` and `analytics` take (each schema admits its own subset).
 * Unset ones are left out.
 */
function filterOf(input: Input): BetFilter {
    const filter: BetFilter = {}
    if (input.source) filter.source = input.source as BetSource
    if (input.status) filter.status = input.status as BetStatus
    if (input.sport) filter.sport = input.sport as string
    if (input.market) filter.market = input.market as BetMarket
    const placedFrom = date('from', input.from)
    const placedTo = date('to', input.to)
    if (placedFrom) filter.placedFrom = placedFrom
    if (placedTo) filter.placedTo = placedTo
    return filter
}

export function createBetOperations(
    repository: BetRepository,
    clock: Clock,
): BetOperations {
    return {
        async list(input = {}) {
            const limit = (input.limit as number | undefined) ?? DEFAULT_LIMIT
            const offset = (input.offset as number | undefined) ?? 0
            const bets = await repository.list(filterOf(input), {
                limit,
                offset,
            })
            return {
                bets: bets.map(toBetResource),
                total: bets.length,
                limit,
                offset,
            }
        },

        async analytics(input = {}) {
            const bets = await repository.list(filterOf(input))
            const of = (source: BetSource) =>
                computeMetrics(bets.filter((bet) => bet.source === source))
            return {
                overall: computeMetrics(bets),
                bySource: {
                    INTUITION: of('INTUITION'),
                    AI_ASSISTED: of('AI_ASSISTED'),
                },
            }
        },

        get: async (id) => toBetResource(await repository.get(id)),

        create: async (input) =>
            toBetResource(
                await repository.create(
                    draftBet(
                        {
                            ...input,
                            placedAt: date('placedAt', input.placedAt),
                        },
                        clock(),
                    ),
                ),
            ),

        update: async (id, input) =>
            toBetResource(await repository.update(id, reviseBet(input))),

        async settle(id, input) {
            const bet = await repository.get(id)
            const settlement = settle(
                bet,
                {
                    status: input.status as SettledStatus,
                    ...(input.payout != null && {
                        payout: input.payout as number,
                    }),
                },
                clock(),
                { correction: input.correction === true },
            )
            return toBetResource(await repository.update(id, settlement))
        },

        remove: async (id) => toBetResource(await repository.delete(id)),
    }
}
