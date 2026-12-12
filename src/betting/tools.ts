// The bet tools (#128), over the bet use cases (#242) rather than the
// database client. Names, inputs and output text are as they were; settling
// a settled bet now needs `correction: true`.

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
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
import { createErrorResult, createSuccessResult } from '../tools/results'

async function result(fn: () => Promise<unknown>): Promise<CallToolResult> {
    try {
        return createSuccessResult(await fn())
    } catch (error) {
        return createErrorResult(
            error instanceof Error ? error.message : String(error),
        )
    }
}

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
        },
        (args) => result(() => bets().analytics(args)),
    )
}
