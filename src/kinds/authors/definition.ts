// The Author kind's Zod shapes: the tool inputs, the published resources,
// and the REST request shapes (ADR 0011, #230).
//
// The REST shapes reproduce what TSOA published for `AuthorsController`, so
// the contract doesn't move. Two things the wire has always carried beyond
// the published schemas stay: `website` on an author, and `bookCount` on a
// listed one.

import { z } from 'zod'
import '../../openapi/extend'
import { pageCount, pageTotal } from '../page'

// ---------------------------------------------------------------------------
// MCP tool inputs
// ---------------------------------------------------------------------------

export const CreateAuthorInput = {
    name: z.string().describe('Author name'),
    bio: z.string().optional().describe('Author biography'),
    website: z.string().optional().describe('Author website URL'),
}

export const UpdateAuthorInput = {
    name: z.string().optional().describe('Author name'),
    bio: z.string().optional().describe('Author biography'),
    website: z.string().optional().describe('Author website URL'),
}

export const AuthorFilterInput = {
    search: z.string().optional().describe('Search in author name and bio'),
}

// ---------------------------------------------------------------------------
// The published resources
// ---------------------------------------------------------------------------

const authorFields = {
    id: z.number(),
    name: z.string(),
    bio: z.string().optional(),
    createdAt: z.string(),
    updatedAt: z.string(),
}

/** An author as the API publishes it: what create and update return. */
export const AuthorSchema = z.object(authorFields).openapi('Author', {
    description: 'Author representation',
    additionalProperties: false,
})

/** An author with their books: what get and list return. */
export const AuthorWithBooksSchema = z
    .object({
        ...authorFields,
        books: z
            .array(z.object({ id: z.number(), title: z.string() }))
            .optional(),
    })
    .openapi('AuthorWithBooks', {
        description: 'Author with books',
        additionalProperties: false,
    })

/** `GET /api/authors`. */
export const ListAuthorsResponseSchema = z
    .object({
        authors: z.array(AuthorWithBooksSchema),
        total: pageTotal,
        count: pageCount,
    })
    .openapi('ListAuthorsResponse', {
        description: 'List authors response',
        additionalProperties: false,
    })

// ---------------------------------------------------------------------------
// REST request shapes, as TSOA published them
// ---------------------------------------------------------------------------

/** `POST /api/authors`. */
export const CreateAuthorRequestSchema = z
    .object({
        name: z.string(),
        bio: z.string().optional(),
        website: z.string().optional(),
    })
    .strict()
    .openapi('CreateAuthorRequest', { description: 'Create author request' })

/** `PUT /api/authors/{id}` (`id` comes from the path). */
export const UpdateAuthorRequestSchema = z
    .object({
        name: z.string().optional(),
        bio: z.string().optional(),
        website: z.string().optional(),
    })
    .strict()
    .openapi('UpdateAuthorRequest', { description: 'Update author request' })

/** `GET /api/authors`. The search has always covered the bio too. */
export const ListAuthorsQuerySchema = z.object({
    search: z.string().optional().describe('Search in author name'),
    limit: z
        .number()
        .optional()
        .describe('Maximum number of results (default 50)'),
    offset: z
        .number()
        .optional()
        .describe('Number of results to skip (default 0)'),
})
