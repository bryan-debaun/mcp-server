// The published shapes of the odds routes (#259). Request shapes are the
// tools' input schemas (`src/tools/odds/schemas.ts`); these are the answers,
// as `./analysis` and the odds math produce them.

import { z } from 'zod'
import '../openapi/extend'
import {
    BuildParlayInputSchema,
    DevigInputSchema,
    FindArbitrageInputSchema,
    FindPositiveEvInputSchema,
    GetOddsInputSchema,
    GetScoresInputSchema,
    ListEventsInputSchema,
} from '../tools/odds/schemas'

// --- Requests --------------------------------------------------------------

export const SportParamsSchema = z.object(ListEventsInputSchema)

export const EventParamsSchema = z.object({
    sport: GetOddsInputSchema.sport,
    eventId: GetOddsInputSchema.eventId.unwrap(),
})

export const OddsScopeQuerySchema = z.object({
    markets: GetOddsInputSchema.markets,
    regions: GetOddsInputSchema.regions,
})

export const ScoresQuerySchema = z.object({
    daysFrom: GetScoresInputSchema.daysFrom,
})

export const PositiveEvQuerySchema = z.object({
    markets: FindPositiveEvInputSchema.markets,
    regions: FindPositiveEvInputSchema.regions,
    threshold: FindPositiveEvInputSchema.threshold,
})

export const ArbitrageQuerySchema = z.object({
    markets: FindArbitrageInputSchema.markets,
    regions: FindArbitrageInputSchema.regions,
})

export const DevigRequestSchema = z
    .object(DevigInputSchema)
    .strict()
    .openapi('DevigRequest')

export const ParlayRequestSchema = z
    .object(BuildParlayInputSchema)
    .strict()
    .openapi('ParlayRequest')

// --- Responses -------------------------------------------------------------

const OddsSportSchema = z
    .object({
        key: z.string(),
        group: z.string(),
        title: z.string(),
        description: z.string(),
        active: z.boolean(),
        has_outcomes: z.boolean(),
    })
    .openapi('OddsSport')

export const OddsSportsResponseSchema = z
    .object({ count: z.number(), sports: z.array(OddsSportSchema) })
    .openapi('OddsSportsResponse')

const OddsEventSchema = z
    .object({
        id: z.string(),
        sport_key: z.string(),
        sport_title: z.string().optional(),
        commence_time: z.string(),
        home_team: z.string().nullable(),
        away_team: z.string().nullable(),
    })
    .openapi('OddsEvent')

export const OddsEventsResponseSchema = z
    .object({ count: z.number(), events: z.array(OddsEventSchema) })
    .openapi('OddsEventsResponse')

export const EventOddsSchema = z
    .object({
        eventId: z.string(),
        commenceTime: z.string(),
        matchup: z.string(),
        books: z.array(
            z.object({
                book: z.string(),
                markets: z.array(
                    z.object({
                        market: z.string(),
                        outcomes: z.array(
                            z.object({
                                name: z.string(),
                                price: z.number(),
                                point: z.number().optional(),
                            }),
                        ),
                    }),
                ),
            }),
        ),
    })
    .openapi('EventOdds', {
        description: "One event's prices across books, in American odds.",
    })

export const SportOddsResponseSchema = z
    .object({ count: z.number(), events: z.array(EventOddsSchema) })
    .openapi('SportOddsResponse')

const OddsScoreSchema = OddsEventSchema.extend({
    completed: z.boolean(),
    scores: z
        .array(z.object({ name: z.string(), score: z.string() }))
        .nullable(),
    last_update: z.string().nullable(),
}).openapi('OddsScore')

export const ScoresResponseSchema = z
    .object({ count: z.number(), scores: z.array(OddsScoreSchema) })
    .openapi('ScoresResponse')

const PositiveEvOpportunitySchema = z
    .object({
        event: z.string(),
        market: z.string(),
        outcome: z.string(),
        book: z.string(),
        price: z.number(),
        fairProb: z.number(),
        ev: z.number(),
        edgePct: z.number(),
    })
    .openapi('PositiveEvOpportunity')

export const PositiveEvResponseSchema = z
    .object({
        threshold: z.number(),
        count: z.number(),
        opportunities: z.array(PositiveEvOpportunitySchema),
        note: z.string(),
    })
    .openapi('PositiveEvResponse', {
        description:
            'Prices beating the no-vig consensus across books, best first (at most 50).',
    })

const ArbitrageSchema = z
    .object({
        event: z.string(),
        market: z.string(),
        isArb: z.boolean(),
        sumImplied: z.number(),
        profitPct: z.number(),
        stakes: z.array(
            z.object({ label: z.string(), stakeFraction: z.number() }),
        ),
    })
    .openapi('Arbitrage')

export const ArbitrageResponseSchema = z
    .object({
        count: z.number(),
        arbitrage: z.array(ArbitrageSchema),
        note: z.string(),
    })
    .openapi('ArbitrageResponse')

export const DevigResultSchema = z
    .object({
        impliedProbs: z.array(z.number()),
        fairProbs: z.array(z.number()),
        holdPct: z.number(),
    })
    .openapi('DevigResult')

export const ParlayResultSchema = z
    .object({
        legCount: z.number(),
        combinedDecimal: z.number(),
        combinedAmerican: z.number(),
        impliedProb: z.number(),
        fairProb: z.number().nullable(),
        ev: z.number().nullable(),
        edgePct: z.number().nullable(),
        caveat: z.string(),
    })
    .openapi('ParlayResult')
