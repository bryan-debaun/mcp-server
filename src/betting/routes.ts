// The bet routes, Zod-first (ADR 0010, #219). They replace the TSOA
// `BetsController` with its contract unchanged, except that settling a
// settled bet now needs `correction` (#242). Reads take the gateway key,
// writes an admin. Bets are private at the RLS layer too.

import { z } from 'zod'
import { servicesOf } from '../http/services'
import { defineRoute, type ZodRoute } from '../http/zod-route'
import {
    BetAnalyticsQuerySchema,
    BetAnalyticsResponseSchema,
    BetSchema,
    CreateBetRequestSchema,
    ListBetsQuerySchema,
    ListBetsResponseSchema,
    SettleBetRequestSchema,
    UpdateBetRequestSchema,
} from './definition'

const tags = ['Bets']
const read = [{ api_key: [] }]
const write = [{ jwt: ['admin'] }]
const params = z.object({ id: z.number().describe('Bet ID') })
const notFound = { 404: 'Bet not found' }

export const betRoutes: ZodRoute[] = [
    defineRoute({
        method: 'get',
        path: '/api/bets',
        operationId: 'ListBets',
        description: 'List bets with optional filters.',
        tags,
        security: read,
        query: ListBetsQuerySchema,
        success: {
            status: 200,
            description: 'Bets retrieved successfully',
            schema: ListBetsResponseSchema,
        },
        handler: ({ req, query }) => servicesOf(req).bets.list(query),
    }),
    defineRoute({
        method: 'post',
        path: '/api/bets',
        operationId: 'CreateBet',
        description: 'Log a new bet (admin only).',
        tags,
        security: write,
        body: { schema: CreateBetRequestSchema },
        success: {
            status: 201,
            description: 'Bet created successfully',
            schema: BetSchema,
        },
        errors: { 400: 'Invalid request', 401: 'Unauthorized' },
        handler: ({ req, body }) => servicesOf(req).bets.create(body),
    }),
    // Before `{id}`, which would otherwise claim "analytics".
    defineRoute({
        method: 'get',
        path: '/api/bets/analytics',
        operationId: 'GetAnalytics',
        description:
            'Performance analytics (ROI, hit-rate, units, CLV) segmented by source —\nthe intuition-vs-AI scoreboard. Declared before `{id}` to avoid a route clash.',
        tags,
        security: read,
        query: BetAnalyticsQuerySchema,
        success: {
            status: 200,
            description: 'Analytics computed',
            schema: BetAnalyticsResponseSchema,
        },
        handler: ({ req, query }) => servicesOf(req).bets.analytics(query),
    }),
    defineRoute({
        method: 'get',
        path: '/api/bets/{id}',
        operationId: 'GetBet',
        description: 'Get a bet by ID.',
        tags,
        security: read,
        params,
        success: {
            status: 200,
            description: 'Bet retrieved successfully',
            schema: BetSchema,
        },
        errors: notFound,
        handler: ({ req, params }) => servicesOf(req).bets.get(params.id),
    }),
    defineRoute({
        method: 'put',
        path: '/api/bets/{id}',
        operationId: 'UpdateBet',
        description:
            'Update a bet by ID (admin only) — edit details or set closing line for CLV.',
        tags,
        security: write,
        params,
        body: { schema: UpdateBetRequestSchema },
        success: {
            status: 200,
            description: 'Bet updated successfully',
            schema: BetSchema,
        },
        errors: notFound,
        handler: ({ req, params, body }) =>
            servicesOf(req).bets.update(params.id, body),
    }),
    defineRoute({
        method: 'post',
        path: '/api/bets/{id}/settle',
        operationId: 'SettleBet',
        description:
            'Settle a bet outcome (admin only). Payout auto-computed on a win.\nA bet is settled once: to change a settled result, send `correction: true`.',
        tags,
        security: write,
        params,
        body: { schema: SettleBetRequestSchema },
        success: {
            status: 200,
            description: 'Bet settled',
            schema: BetSchema,
        },
        errors: {
            400: 'Already settled (and not a correction), or an invalid payout',
            ...notFound,
        },
        handler: ({ req, params, body }) =>
            servicesOf(req).bets.settle(params.id, body),
    }),
    defineRoute({
        method: 'delete',
        path: '/api/bets/{id}',
        operationId: 'DeleteBet',
        description: 'Delete a bet by ID (admin only).',
        tags,
        security: write,
        params,
        success: {
            status: 200,
            description: 'Bet deleted successfully',
            schema: z.object({ success: z.boolean() }),
        },
        errors: notFound,
        handler: async ({ req, params }) => {
            await servicesOf(req).bets.remove(params.id)
            return { success: true }
        },
    }),
]
