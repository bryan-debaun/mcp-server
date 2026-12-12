// Request fields as TSOA published them for the catalog controllers, which
// the kinds moved onto the factory reproduce so the spec doesn't move (#219,
// #229, #230). Candidates for ADR 0011's contract change (#233).

import { z } from 'zod'
import '../openapi/extend'
import type { KindDocs } from './resource-kind'

/** `rating` and `review` on a create body. */
export const TsoaCreateRatingFields = {
    rating: z
        .number()
        .optional()
        .describe(
            'Your rating, a whole number from 1 to 10. Checked by the server (#227).',
        ),
    review: z.string().optional().describe('Your review text.'),
}

/** `rating` and `review` on an update body; `null` clears them. */
export const TsoaUpdateRatingFields = {
    rating: z.number().nullable().optional().describe(
        // The line break is TSOA's, from the JSDoc it was generated from.
        'Your rating, a whole number from 1 to 10. `null` clears it. Checked\nby the server (#227).',
    ),
    review: z
        .string()
        .nullable()
        .optional()
        .describe('Your review text. `null` clears it.'),
}

/**
 * The route docs a TSOA catalog controller published: the same summaries,
 * descriptions and documented statuses for every kind, in its own words.
 */
export function tsoaControllerDocs(noun: {
    /** "book" */
    singular: string
    /** "books" */
    plural: string
    /** "a" or "an" */
    article: 'a' | 'an'
}): KindDocs {
    const { singular, plural, article } = noun
    const one = `${article} ${singular}`
    const writeErrors = {
        400: 'Invalid request',
        401: 'Unauthorized',
        500: 'Internal server error',
    }
    const badId = { 400: `Invalid ${singular} ID` }
    const label = singular.charAt(0).toUpperCase() + singular.slice(1)
    return {
        list: {
            summary: `Get a list of ${plural}`,
            description: `List ${plural} with optional filtering`,
            errors: { 500: 'Internal server error' },
        },
        get: {
            summary: `Get ${singular} details by ID`,
            description: `Get ${one} by ID`,
            errors: badId,
        },
        create: {
            summary: `Create a new ${singular}`,
            description: `Create a new ${singular} (admin only)`,
            body: `${label} data`,
            errors: writeErrors,
        },
        update: {
            summary: `Update an existing ${singular}`,
            description: `Update ${one} (admin only)`,
            body: `Updated ${singular} data`,
            errors: writeErrors,
        },
        delete: {
            summary: `Delete ${one} by ID`,
            description: `Delete ${one} (admin only)`,
            errors: { ...writeErrors, ...badId },
        },
    }
}
