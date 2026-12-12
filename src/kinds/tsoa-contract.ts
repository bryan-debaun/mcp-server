// Request fields as TSOA published them for the catalog controllers, which
// the kinds moved onto the factory reproduce so the spec doesn't move (#219,
// #229, #230). Candidates for ADR 0011's contract change (#233).

import { z } from 'zod'
import '../openapi/extend'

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
