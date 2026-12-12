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
import { UpdateMovieInputSchema } from './schemas'

const name = 'update-movie'
const config = {
    title: 'Update Movie',
    description: 'Update an existing movie (admin only)',
    inputSchema: UpdateMovieInputSchema,
}

export function registerUpdateMovieTool(server: McpServer): void {
    registerTool(
        server,
        name,
        config,
        async (args: any): Promise<CallToolResult> => {
            try {
                const {
                    id,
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
                const data: any = { ...ratingData({ rating, review }) }
                if (title !== undefined) data.title = title
                if (description !== undefined) data.description = description
                if (iasn !== undefined) data.iasn = iasn
                if (imdbId !== undefined) data.imdbId = imdbId
                if (releasedAt !== undefined)
                    data.releasedAt = releasedAt ? new Date(releasedAt) : null
                if (status !== undefined)
                    data.status = normalizeStatusInput(status)

                const movie = await prisma.movie.update({ where: { id }, data })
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
