// The bet REST contract (#242, #219), as the TSOA `BetsController` published
// it. One addition: `SettleBetRequest.correction`, the explicit way to change
// a settled bet's result.
//
// TSOA published every response as closed (`additionalProperties: false`).
// `closed` keeps that in the spec without making the runtime check strict:
// the list route has always sent `limit` and `offset` besides.

import { z } from 'zod'
import '../openapi/extend'
import {
    BET_MARKETS,
    BET_SOURCES,
    BET_STATUSES,
    SETTLED_STATUSES,
} from '../domain/betting/bet'

const closed = { additionalProperties: false } as any

export const BetMarketSchema = z.enum(BET_MARKETS).openapi('BetMarket')
export const BetSourceSchema = z.enum(BET_SOURCES).openapi('BetSource')
export const BetStatusSchema = z.enum(BET_STATUSES).openapi('BetStatus')

export const BetSchema = z
    .object({
        id: z.number(),
        placedAt: z.string(),
        sport: z.string(),
        league: z.string().nullable().optional(),
        event: z.string(),
        market: BetMarketSchema,
        selection: z.string(),
        line: z.number().nullable().optional(),
        oddsAmerican: z.number(),
        stake: z.number(),
        book: z.string(),
        status: BetStatusSchema,
        settledAt: z.string().nullable().optional(),
        payout: z.number().nullable().optional(),
        source: BetSourceSchema,
        aiModel: z.string().nullable().optional(),
        aiRationale: z.string().nullable().optional(),
        aiEstProb: z.number().nullable().optional(),
        aiEV: z.number().nullable().optional(),
        closingLine: z.number().nullable().optional(),
        closingOddsAmerican: z.number().nullable().optional(),
        // Free-form JSON, as TSOA had it; Zod would otherwise publish it nullable.
        legs: z.unknown().openapi({ nullable: false } as any),
        notes: z.string().nullable().optional(),
        createdAt: z.string(),
        updatedAt: z.string(),
    })
    .openapi('Bet', closed)

/** The route also sends `limit` and `offset`, as it always has. */
export const ListBetsResponseSchema = z
    .object({ bets: z.array(BetSchema), total: z.number() })
    .openapi('ListBetsResponse', closed)

const BetMetricsSchema = z
    .object({
        count: z.number(),
        pending: z.number(),
        settled: z.number(),
        wins: z.number(),
        losses: z.number(),
        pushes: z.number(),
        voids: z.number(),
        hitRate: z.number().nullable(),
        staked: z.number(),
        profit: z.number(),
        roi: z.number().nullable(),
        units: z.number().nullable(),
        clvCount: z.number(),
        avgClvPct: z.number().nullable(),
    })
    .openapi('BetMetrics', closed)

export const BetAnalyticsResponseSchema = z
    .object({
        overall: BetMetricsSchema,
        bySource: z.object({
            INTUITION: BetMetricsSchema,
            AI_ASSISTED: BetMetricsSchema,
        }),
    })
    .openapi('BetAnalyticsResponse', closed)

const BetLegSchema = z
    .object({
        event: z.string(),
        selection: z.string(),
        oddsAmerican: z.number().optional().openapi({
            description:
                'Optional: same-game parlays expose only the combined price, not per-leg odds (#137).',
        }),
        line: z.number().optional(),
    })
    .strict()
    .openapi('BetLeg')

export const CreateBetRequestSchema = z
    .object({
        sport: z.string(),
        event: z.string(),
        market: BetMarketSchema,
        selection: z.string(),
        oddsAmerican: z.number(),
        stake: z.number(),
        source: BetSourceSchema,
        league: z.string().optional(),
        line: z.number().optional(),
        book: z.string().optional(),
        placedAt: z.string().optional(),
        aiModel: z.string().optional(),
        aiRationale: z.string().optional(),
        aiEstProb: z.number().optional(),
        aiEV: z.number().optional(),
        legs: z.array(BetLegSchema).optional(),
        notes: z.string().optional(),
    })
    .strict()
    .openapi('CreateBetRequest')

export const UpdateBetRequestSchema = z
    .object({
        sport: z.string().optional(),
        league: z.string().optional(),
        event: z.string().optional(),
        market: BetMarketSchema.optional(),
        selection: z.string().optional(),
        line: z.number().optional(),
        oddsAmerican: z.number().optional(),
        stake: z.number().optional(),
        book: z.string().optional(),
        source: BetSourceSchema.optional(),
        aiModel: z.string().optional(),
        aiRationale: z.string().optional(),
        aiEstProb: z.number().optional(),
        aiEV: z.number().optional(),
        closingLine: z.number().optional(),
        closingOddsAmerican: z.number().optional(),
        legs: z.array(BetLegSchema).optional(),
        notes: z.string().optional(),
    })
    .strict()
    .openapi('UpdateBetRequest')

export const SettleBetRequestSchema = z
    .object({
        status: z.enum(SETTLED_STATUSES),
        payout: z.number().optional(),
        correction: z.boolean().optional().openapi({
            description:
                'Set true to change the result of a bet that is already settled; without it, settling a settled bet is refused (400).',
        }),
    })
    .strict()
    .openapi('SettleBetRequest')

/** A parameter's description, kept off its schema so a `$ref` stays bare. */
const described = (description: string) => ({ param: { description } }) as any

export const ListBetsQuerySchema = z.object({
    source: BetSourceSchema.optional().openapi(
        described('Filter by source (INTUITION | AI_ASSISTED)'),
    ),
    status: BetStatusSchema.optional().openapi(described('Filter by status')),
    sport: z.string().optional().openapi(described('Filter by sport')),
    market: BetMarketSchema.optional().openapi(described('Filter by market')),
    limit: z.number().optional(),
    offset: z.number().optional(),
})

export const BetAnalyticsQuerySchema = z.object({
    source: BetSourceSchema.optional(),
    sport: z.string().optional(),
    market: BetMarketSchema.optional(),
    from: z.string().optional(),
    to: z.string().optional(),
})
