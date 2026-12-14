// The bet tools (#128), over the bet use cases (#242) rather than the
// database client. Names, inputs and output text are as they were; settling
// a settled bet now needs `correction: true`.

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { Services } from '../composition'
import {
    BetAnalyticsInputSchema,
    CreateBetInputSchema,
    DeleteBetInputSchema,
    GetBetInputSchema,
    ListBetsInputSchema,
    SettleBetInputSchema,
    UpdateBetInputSchema,
} from '../tools/db/bets/schemas'
import { registerTool } from '../tools/registration'
import { toolResult as result } from '../tools/results'
import {
    BetAnalyticsResponseSchema,
    BetSchema,
    ListBetsResponseSchema,
} from './definition'

// The REST contract's schemas, loose so a client checking results against
// them accepts a field the contract doesn't name yet (#206).
const bet = BetSchema.loose()
const page = { limit: z.number(), offset: z.number() }

export function registerBetTools(server: McpServer, services: Services): void {
    const bets = () => services.bets

    registerTool(
        server,
        'create-bet',
        {
            title: 'Create Bet',
            description:
                'Log a sports bet (intuition or AI-assisted) with status PENDING (admin only)',
            inputSchema: CreateBetInputSchema,
            outputSchema: bet,
        },
        (args) => result(() => bets().create(args)),
    )
    registerTool(
        server,
        'update-bet',
        {
            title: 'Update Bet',
            description:
                'Update a bet by id — edit details or set closing line for CLV (admin only)',
            inputSchema: UpdateBetInputSchema,
            outputSchema: bet,
        },
        ({ id, ...fields }) => result(() => bets().update(id, fields)),
    )
    registerTool(
        server,
        'get-bet',
        {
            title: 'Get Bet',
            description: 'Get a bet by id',
            inputSchema: GetBetInputSchema,
            outputSchema: bet,
        },
        ({ id }) => result(() => bets().get(id)),
    )
    registerTool(
        server,
        'list-bets',
        {
            title: 'List Bets',
            description:
                'List bets with optional filters (source, status, sport, market)',
            inputSchema: ListBetsInputSchema,
            outputSchema: ListBetsResponseSchema.extend({
                bets: z.array(bet),
                ...page,
            }).loose(),
        },
        (args) => result(() => bets().list(args)),
    )
    registerTool(
        server,
        'delete-bet',
        {
            title: 'Delete Bet',
            description: 'Delete a bet by id (admin only)',
            inputSchema: DeleteBetInputSchema,
            outputSchema: z.object({ message: z.string(), bet }),
        },
        ({ id }) =>
            result(async () => ({
                message: 'Bet deleted successfully',
                bet: await bets().remove(id),
            })),
    )
    registerTool(
        server,
        'settle-bet',
        {
            title: 'Settle Bet',
            description:
                'Settle a bet outcome (WON/LOST/PUSH/VOID); payout auto-computed on a win. A settled bet is settled again only as a correction (admin only)',
            inputSchema: SettleBetInputSchema,
            outputSchema: bet,
        },
        ({ id, ...outcome }) => result(() => bets().settle(id, outcome)),
    )
    registerTool(
        server,
        'bet-analytics',
        {
            title: 'Bet Analytics',
            description:
                'Betting performance (ROI, hit-rate, units, CLV) segmented by source (intuition vs AI-assisted)',
            inputSchema: BetAnalyticsInputSchema,
            outputSchema: BetAnalyticsResponseSchema.loose(),
        },
        (args) => result(() => bets().analytics(args)),
    )
}
