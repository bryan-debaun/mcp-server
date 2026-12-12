import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { prisma } from '../../../db/index'
import {
    createErrorResult,
    createSuccessResult,
} from '../../github-issues/results'
import { registerTool } from '../../registration'
import { ratingData, ratingError } from '../rating'
import { CreateBookInputSchema } from './schemas'
import { normalizeStatusInput, statusLabel } from './status'

const name = 'create-book'
const config = {
    title: 'Create Book',
    description:
        'Create a new book with optional author associations (admin only)',
    inputSchema: CreateBookInputSchema,
}

export function registerCreateBookTool(server: McpServer): void {
    registerTool(
        server,
        name,
        config,
        async (args: any): Promise<CallToolResult> => {
            try {
                const {
                    title,
                    description,
                    isbn,
                    publishedAt,
                    authorIds,
                    status,
                    rating,
                    review,
                } = args
                const normalizedStatus = normalizeStatusInput(status)

                const ratingProblem = ratingError(rating)
                if (ratingProblem) return createErrorResult(ratingProblem)

                const book = await prisma.book.create({
                    data: {
                        title,
                        description,
                        isbn,
                        publishedAt: publishedAt ? new Date(publishedAt) : null,
                        status: normalizedStatus,
                        ...ratingData({ rating, review }),
                        authors: authorIds
                            ? {
                                  create: authorIds.map((authorId: number) => ({
                                      authorId,
                                  })),
                              }
                            : undefined,
                    },
                    include: {
                        authors: {
                            include: {
                                author: true,
                            },
                        },
                    },
                })

                return createSuccessResult({
                    ...book,
                    authors: book.authors.map((ba: any) => ba.author),
                    statusLabel: statusLabel(book.status),
                })
            } catch (error) {
                const message =
                    error instanceof Error ? error.message : String(error)
                return createErrorResult(message)
            }
        },
    )
}
