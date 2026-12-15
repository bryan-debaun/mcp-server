// The Book kind's Zod shapes: the tool inputs, the published resources and
// the REST request shapes (ADR 0011, #228, #230).
import { z } from 'zod'
import '../../openapi/extend'
import {
    CreateRatingInputFields,
    MinRatingField,
    ShownRatingSchema,
    UpdateRatingInputFields,
} from '../../tools/db/rating'
import { pageCount, pageTotal } from '../page'
import {
    CreatePlacementFields,
    PlacementFilterFields,
    PlacementResourceFields,
    UpdatePlacementFields,
} from '../series-placement'

/** Reading/watching/playing status; published as the `ItemStatus` component. */
export const ItemStatusSchema = z
    .enum(['NOT_STARTED', 'IN_PROGRESS', 'COMPLETED'])
    .openapi('ItemStatus')
const StatusEnum = ItemStatusSchema

// ---------------------------------------------------------------------------
// MCP tool inputs
// ---------------------------------------------------------------------------

export const CreateBookInput = {
    title: z.string().describe('Book title'),
    status: StatusEnum.optional().describe(
        'Book status (e.g., Not started, In progress, Completed)',
    ),
    description: z.string().optional().describe('Book description'),
    isbn: z.string().optional().describe('ISBN (optional, must be unique)'),
    publishedAt: z
        .string()
        .optional()
        .describe('Publication date (ISO 8601 format)'),
    ...CreateRatingInputFields,
    ...CreatePlacementFields,
    authorIds: z
        .array(z.number())
        .optional()
        .describe('Array of author IDs to associate with this book'),
}

/** Without `id`: the factory adds it. */
export const UpdateBookInput = {
    title: z.string().optional().describe('Book title'),
    status: StatusEnum.optional().describe(
        'Book status (e.g., Not started, In progress, Completed)',
    ),
    description: z.string().optional().describe('Book description'),
    ...UpdateRatingInputFields,
    ...UpdatePlacementFields,
    isbn: z.string().optional().describe('ISBN (must be unique)'),
    publishedAt: z
        .string()
        .optional()
        .describe('Publication date (ISO 8601 format)'),
    authorIds: z
        .array(z.number())
        .optional()
        .describe('Array of author IDs to associate with this book'),
}

/** Without `limit`/`offset`: the factory adds them. */
export const BookFilterInput = {
    authorId: z.number().optional().describe('Filter by author ID'),
    minRating: MinRatingField,
    search: z.string().optional().describe('Search in title and description'),
    status: StatusEnum.optional().describe(
        'Filter by status (Not started, In progress, Completed)',
    ),
    ...PlacementFilterFields,
}

// ---------------------------------------------------------------------------
// The published resources, under the names the website's generated client
// already uses. Plain (non-strict) objects, so response checks tolerate the
// extra fields a book carries (`statusLabel`, and `authors` on a write),
// while `additionalProperties: false` keeps the published contract unchanged.
// ---------------------------------------------------------------------------

const BookFields = {
    id: z.number(),
    title: z.string(),
    description: z.string().optional(),
    isbn: z.string().optional(),
    publishedAt: z.string().optional(),
    status: ItemStatusSchema,
    createdAt: z.string(),
    updatedAt: z.string(),
    // The newest rating and text in its reviews (#238)
    rating: ShownRatingSchema.optional(),
    review: z.string().nullable().optional(),
    ratedAt: z.string().nullable().optional(),
    ...PlacementResourceFields,
}

/** Book representation. */
export const BookSchema = z.object(BookFields).openapi('Book', {
    description: 'Book representation - force TSOA refresh',
    additionalProperties: false,
})

/** Book with author information. */
export const BookWithAuthorsSchema = z
    .object({
        ...BookFields,
        authors: z
            .array(z.object({ id: z.number(), name: z.string() }))
            .optional(),
    })
    .openapi('BookWithAuthors', {
        description: 'Book with author information',
        additionalProperties: false,
    })

/** List books response. */
export const ListBooksResponseSchema = z
    .object({
        books: z.array(BookWithAuthorsSchema),
        total: pageTotal,
        count: pageCount,
    })
    .openapi('ListBooksResponse', {
        description: 'List books response',
        additionalProperties: false,
    })

// ---------------------------------------------------------------------------
// REST request shapes, derived from the tool inputs above so the REST API and
// the MCP tools accept the same fields.
// ---------------------------------------------------------------------------

/**
 * `status` is re-declared without a description: next to a `$ref`, Zod would
 * wrap it in `allOf`, which would change the published parameter/property.
 */
const optionalStatus = ItemStatusSchema.optional()

/** `POST /api/books` body. Strict: unknown fields are rejected. */
export const CreateBookRequestSchema = z
    .object({ ...CreateBookInput, status: optionalStatus })
    .strict()
    .openapi('CreateBookRequest', { description: 'Create book request' })

/** `PUT /api/books/{id}` body (`id` comes from the path). Strict. */
export const UpdateBookRequestSchema = z
    .object({ ...UpdateBookInput, status: optionalStatus })
    .strict()
    .openapi('UpdateBookRequest', { description: 'Update book request' })

/** `GET /api/books` query string. */
export const ListBooksQuerySchema = z.object({
    ...BookFilterInput,
    limit: z
        .number()
        .optional()
        .describe('Maximum number of results (default 50)'),
    offset: z
        .number()
        .optional()
        .describe('Number of results to skip (default 0)'),
    status: optionalStatus,
})
