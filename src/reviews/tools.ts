// The review tools (#238): add, list, update and delete a review of anything
// a kind registers. The subject is a kind's name and that kind's id, e.g.
// `{ subject: 'book', id: 12 }`; the list of names comes from the registry.

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import type { Services } from '../composition'
import { registerTool } from '../tools/registration'
import { createErrorResult } from '../tools/results'
import {
    LimitField,
    OffsetField,
    ReviewInputFields,
    ReviewSchema,
} from './definition'

async function result(fn: () => Promise<object>): Promise<CallToolResult> {
    try {
        const data = await fn()
        return {
            content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
            structuredContent: data as Record<string, unknown>,
        }
    } catch (error) {
        return createErrorResult(
            error instanceof Error ? error.message : String(error),
        )
    }
}

/** `kinds`: every registered kind's name; any of them can be reviewed. */
export function registerReviewTools(
    server: McpServer,
    services: Services,
    kinds: readonly string[],
): void {
    const reviews = () => services.reviews
    const subjectFields = {
        subject: z
            .enum(kinds as [string, ...string[]])
            .describe('What kind of thing is reviewed'),
        id: z.number().describe("The reviewed thing's id"),
    }
    const output = ReviewSchema.loose()

    registerTool(
        server,
        'add-review',
        {
            title: 'Add Review',
            description:
                'Review a work or a creator: a rating, some words, or both. Earlier reviews are kept; the newest is what the item shows as its rating and review (admin only)',
            inputSchema: { ...subjectFields, ...ReviewInputFields },
            outputSchema: output,
        },
        ({ subject, id, ...input }) =>
            result(() => reviews().add(subject, id, input)),
    )
    registerTool(
        server,
        'list-reviews',
        {
            title: 'List Reviews',
            description:
                'List the reviews of a work or a creator, newest first (public)',
            inputSchema: {
                ...subjectFields,
                limit: LimitField,
                offset: OffsetField,
            },
            outputSchema: z.object({
                reviews: z.array(output),
                limit: z.number(),
                offset: z.number(),
            }),
        },
        ({ subject, id, ...page }) =>
            result(() => reviews().list(subject, id, page)),
    )
    registerTool(
        server,
        'update-review',
        {
            title: 'Update Review',
            description:
                'Edit a review; only the fields given change. A review must keep a rating or some text (admin only)',
            inputSchema: {
                reviewId: z.number().describe('Review ID'),
                ...ReviewInputFields,
            },
            outputSchema: output,
        },
        ({ reviewId, ...input }) =>
            result(() => reviews().update(reviewId, input)),
    )
    registerTool(
        server,
        'delete-review',
        {
            title: 'Delete Review',
            description:
                'Delete a review. If it was the newest, the one before it becomes what the item shows (admin only)',
            inputSchema: {
                reviewId: z.number().describe('Review ID to delete'),
            },
            outputSchema: z.object({ message: z.string(), review: output }),
        },
        ({ reviewId }) =>
            result(async () => ({
                message: 'Review deleted successfully',
                review: await reviews().remove(reviewId),
            })),
    )
}
