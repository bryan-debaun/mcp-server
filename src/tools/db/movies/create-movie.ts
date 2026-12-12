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
import { CreateMovieInputSchema } from './schemas'

const name = 'create-movie'
const config = {
    title: 'Create Movie',
    description: 'Create a new movie (admin only)',
    inputSchema: CreateMovieInputSchema,
}

export function registerCreateMovieTool(server: McpServer): void {
    registerTool(
        server,
        name,
        config,
        async (args: any): Promise<CallToolResult> => {
            try {
                const {
                    title,
                    description,
                    iasn,
                    imdbId,
                    releasedAt,
                    status,
                    rating,
                    review,
                } = args
                const ratingProblem = ratingError(rating)
                if (ratingProblem) return createErrorResult(ratingProblem)
                const normalizedStatus = normalizeStatusInput(status)

                const movie = await prisma.movie.create({
                    data: {
                        title,
                        description,
                        iasn,
                        imdbId,
                        releasedAt: releasedAt ? new Date(releasedAt) : null,
                        status: normalizedStatus,
                        ...ratingData({ rating, review }),
                    },
                })

                return createSuccessResult({
                    ...movie,
                    statusLabel: statusLabel(movie.status),
                })
            } catch (error) {
                const message =
                    error instanceof Error ? error.message : String(error)
                return createErrorResult(message)
            }
        },
    )
}
