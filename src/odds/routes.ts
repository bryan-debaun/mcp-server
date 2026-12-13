// The odds-analysis routes, Zod-first (ADR 0010, #259). The same analysis as
// the MCP tools, over REST, so the website can use it with the gateway key it
// already holds server-side, instead of handing a credential to a third party
// to reach `/mcp`. Every route is a read: nothing here writes.

import {
    OddsApiNotConfiguredError,
    OddsApiRequestError,
} from '../adapters/odds/the-odds-api'
import { httpError } from '../http/controllers/_http-errors'
import { defineRoute, type ZodRoute } from '../http/zod-route'
import { buildParlay, devig } from '../tools/odds/odds-math'
import {
    eventOdds,
    findArbitrageOpportunities,
    findPositiveEv,
    listEvents,
    listSports,
    recentScores,
    sportOdds,
} from './analysis'
import {
    ArbitrageQuerySchema,
    ArbitrageResponseSchema,
    DevigRequestSchema,
    DevigResultSchema,
    EventOddsSchema,
    EventParamsSchema,
    OddsEventsResponseSchema,
    OddsScopeQuerySchema,
    OddsSportsResponseSchema,
    ParlayRequestSchema,
    ParlayResultSchema,
    PositiveEvQuerySchema,
    PositiveEvResponseSchema,
    ScoresQuerySchema,
    ScoresResponseSchema,
    SportOddsResponseSchema,
    SportParamsSchema,
} from './definition'

const tags = ['Odds']
const security = [{ api_key: [] }]

/** What the routes that call The Odds API can answer besides 200. */
const upstream = {
    404: 'Unknown sport or event',
    502: 'The Odds API failed',
    503: 'The Odds API is not configured (ODDS_API_KEY)',
}

/**
 * Run a call to The Odds API, translating its failures: not configured → 503,
 * an unknown sport or event → 404, a rejected parameter → 400, anything else
 * from upstream (or no answer at all) → 502. The upstream body is not passed
 * on.
 */
async function fromOddsApi<T>(run: () => Promise<T>): Promise<T> {
    try {
        return await run()
    } catch (err) {
        if (err instanceof OddsApiNotConfiguredError) {
            throw httpError(503, 'Odds API not configured')
        }
        if (err instanceof OddsApiRequestError) {
            if (err.status === 404) {
                throw httpError(404, 'Unknown sport or event')
            }
            if (err.status === 400 || err.status === 422) {
                throw httpError(400, 'The Odds API rejected the request')
            }
            throw httpError(502, `The Odds API failed (${err.status})`)
        }
        // fetch throws a TypeError when the network fails; anything else is
        // ours, and stays a 500.
        if (err instanceof TypeError) {
            throw httpError(502, 'The Odds API could not be reached')
        }
        throw err
    }
}

export const oddsRoutes: ZodRoute[] = [
    defineRoute({
        method: 'get',
        path: '/api/odds/sports',
        operationId: 'ListOddsSports',
        description: 'In-season sports and their keys.',
        tags,
        security,
        success: {
            status: 200,
            description: 'Sports',
            schema: OddsSportsResponseSchema,
        },
        errors: upstream,
        handler: () => fromOddsApi(() => listSports()),
    }),
    defineRoute({
        method: 'get',
        path: '/api/odds/sports/{sport}/events',
        operationId: 'ListOddsEvents',
        description: 'Upcoming events for a sport.',
        tags,
        security,
        params: SportParamsSchema,
        success: {
            status: 200,
            description: 'Events',
            schema: OddsEventsResponseSchema,
        },
        errors: upstream,
        handler: ({ params }) => fromOddsApi(() => listEvents(params.sport)),
    }),
    defineRoute({
        method: 'get',
        path: '/api/odds/sports/{sport}/odds',
        operationId: 'GetSportOdds',
        description:
            "Every upcoming event's prices across books for the given markets.",
        tags,
        security,
        params: SportParamsSchema,
        query: OddsScopeQuerySchema,
        success: {
            status: 200,
            description: 'Odds',
            schema: SportOddsResponseSchema,
        },
        errors: upstream,
        handler: ({ params, query }) =>
            fromOddsApi(() => sportOdds(params.sport, query)),
    }),
    defineRoute({
        method: 'get',
        path: '/api/odds/sports/{sport}/events/{eventId}/odds',
        operationId: 'GetEventOdds',
        description:
            "One event's prices across books (supports richer markets and props).",
        tags,
        security,
        params: EventParamsSchema,
        query: OddsScopeQuerySchema,
        success: {
            status: 200,
            description: 'Odds',
            schema: EventOddsSchema,
        },
        errors: upstream,
        handler: ({ params, query }) =>
            fromOddsApi(() => eventOdds(params.sport, params.eventId, query)),
    }),
    defineRoute({
        method: 'get',
        path: '/api/odds/sports/{sport}/scores',
        operationId: 'GetOddsScores',
        description:
            'Recent and upcoming scores; `daysFrom` (1-3) adds completed games.',
        tags,
        security,
        params: SportParamsSchema,
        query: ScoresQuerySchema,
        success: {
            status: 200,
            description: 'Scores',
            schema: ScoresResponseSchema,
        },
        errors: upstream,
        handler: ({ params, query }) =>
            fromOddsApi(() => recentScores(params.sport, query.daysFrom)),
    }),
    defineRoute({
        method: 'get',
        path: '/api/odds/sports/{sport}/positive-ev',
        operationId: 'FindPositiveEv',
        description:
            'Prices that beat the no-vig consensus across books (positive expected value).',
        tags,
        security,
        params: SportParamsSchema,
        query: PositiveEvQuerySchema,
        success: {
            status: 200,
            description: '+EV opportunities',
            schema: PositiveEvResponseSchema,
        },
        errors: upstream,
        handler: ({ params, query }) =>
            fromOddsApi(() =>
                findPositiveEv(
                    params.sport,
                    { markets: query.markets, regions: query.regions },
                    query.threshold,
                ),
            ),
    }),
    defineRoute({
        method: 'get',
        path: '/api/odds/sports/{sport}/arbitrage',
        operationId: 'FindArbitrage',
        description: 'Cross-book arbitrage on moneyline (h2h) markets.',
        tags,
        security,
        params: SportParamsSchema,
        query: ArbitrageQuerySchema,
        success: {
            status: 200,
            description: 'Arbitrage opportunities',
            schema: ArbitrageResponseSchema,
        },
        errors: upstream,
        handler: ({ params, query }) =>
            fromOddsApi(() => findArbitrageOpportunities(params.sport, query)),
    }),
    defineRoute({
        method: 'post',
        path: '/api/odds/devig',
        operationId: 'Devig',
        description:
            "Strip the vig from one market's prices: fair probabilities and the book's hold. No upstream call.",
        tags,
        security,
        body: { schema: DevigRequestSchema },
        success: {
            status: 200,
            description: 'Fair probabilities',
            schema: DevigResultSchema,
        },
        errors: { 400: 'Invalid request' },
        handler: async ({ body }) => devig(body.oddsAmerican),
    }),
    defineRoute({
        method: 'post',
        path: '/api/odds/parlay',
        operationId: 'BuildParlay',
        description:
            'Combine legs into a parlay: combined odds, implied and fair probability, EV. No upstream call.',
        tags,
        security,
        body: { schema: ParlayRequestSchema },
        success: {
            status: 200,
            description: 'The combined parlay',
            schema: ParlayResultSchema,
        },
        errors: { 400: 'Invalid request' },
        handler: async ({ body }) => buildParlay(body.legs),
    }),
]
