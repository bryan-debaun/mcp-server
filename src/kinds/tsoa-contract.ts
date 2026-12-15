// The route docs TSOA published for the catalog controllers, which the kinds
// moved onto the factory reproduce (#219, #229, #230). The request fields it
// published went with the contract change (#233): the rating fields in 2.0,
// the `id` its PUT bodies carried in 3.0.

import type { KindDocs } from './resource-kind'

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
