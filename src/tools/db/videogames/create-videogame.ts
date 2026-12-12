import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { prisma } from '../../../db/index'
import {
    parseItemStatus as normalizeStatusInput,
    itemStatusLabel as statusLabel,
} from '../../../domain/item-status'
import {
    createErrorResult,
    createSuccessResult,
} from '../../github-issues/results'
import { registerTool } from '../../registration'
import { ratingData, ratingError } from '../rating'
import { CreateVideoGameInputSchema } from './schemas'

const name = 'create-videogame'
const config = {
    title: 'Create VideoGame',
    description: 'Create a new video game (admin only)',
    inputSchema: CreateVideoGameInputSchema,
}

export function registerCreateVideoGameTool(server: McpServer): void {
    registerTool(
        server,
        name,
        config,
        async (args: any): Promise<CallToolResult> => {
            try {
                const {
                    title,
                    description,
                    platform,
                    igdbId,
                    releasedAt,
                    status,
                    rating,
                    review,
                } = args
                const ratingProblem = ratingError(rating)
                if (ratingProblem) return createErrorResult(ratingProblem)
                const normalizedStatus = normalizeStatusInput(status)

                const game = await prisma.videoGame.create({
                    data: {
                        title,
                        description,
                        platform,
                        igdbId,
                        releasedAt: releasedAt ? new Date(releasedAt) : null,
                        status: normalizedStatus,
                        ...ratingData({ rating, review }),
                    },
                })

                return createSuccessResult({
                    ...game,
                    statusLabel: statusLabel(game.status),
                })
            } catch (error) {
                const message =
                    error instanceof Error ? error.message : String(error)
                return createErrorResult(message)
            }
        },
    )
}
