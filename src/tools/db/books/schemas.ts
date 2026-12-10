// Input schemas for book-related MCP tools
import { z } from 'zod'
import '../../../openapi/extend.js'

/** Reading/watching/playing status; published as the `ItemStatus` component. */
export const ItemStatusSchema = z
    .enum(['NOT_STARTED', 'IN_PROGRESS', 'COMPLETED'])
    .openapi('ItemStatus')
const StatusEnum = ItemStatusSchema

export const CreateBookInputSchema = {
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
    rating: z
        .number()
        .optional()
        .describe('Your rating (1-10 scale, optional)'),
    review: z.string().optional().describe('Your review text (optional)'),
    authorIds: z
        .array(z.number())
        .optional()
        .describe('Array of author IDs to associate with this book'),
}

export const UpdateBookInputSchema = {
    id: z.number().describe('Book ID'),
    title: z.string().optional().describe('Book title'),
    status: StatusEnum.optional().describe(
        'Book status (e.g., Not started, In progress, Completed)',
    ),
    description: z.string().optional().describe('Book description'),
    rating: z
        .number()
        .optional()
        .describe('Your rating (1-10 scale, optional)'),
    review: z.string().optional().describe('Your review text (optional)'),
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

export const DeleteBookInputSchema = {
    id: z.number().describe('Book ID to delete'),
}

export const GetBookInputSchema = {
    id: z.number().describe('Book ID to retrieve'),
}

export const ListBooksInputSchema = {
    authorId: z.number().optional().describe('Filter by author ID'),
    minRating: z.number().optional().describe('Minimum average rating (1-10)'),
    search: z.string().optional().describe('Search in title and description'),
    status: StatusEnum.optional().describe(
        'Filter by status (Not started, In progress, Completed)',
    ),
    limit: z
        .number()
        .optional()
        .describe('Maximum number of results (default 50)'),
    offset: z
        .number()
        .optional()
        .describe('Number of results to skip (default 0)'),
}

// ---------------------------------------------------------------------------
// Response shapes (what `get-book` / `list-books` / `create-book` / ... return)
//
// Declared once here; the REST layer publishes them in the OpenAPI document
// under the names the website's generated client already uses. #206 will reuse
// them as the tools' `outputSchema`.
//
// These are plain (non-strict) objects so response validation tolerates the
// extra fields the tools return (`statusLabel`, `limit`, `offset`, ...), while
// `additionalProperties: false` keeps the published contract unchanged.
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
    // Embedded rating fields
    rating: z.number().nullable().optional(),
    review: z.string().nullable().optional(),
    ratedAt: z.string().nullable().optional(),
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
        total: z.number(),
    })
    .openapi('ListBooksResponse', {
        description: 'List books response',
        additionalProperties: false,
    })

/** Result of deleting a book. */
export const DeleteBookResponseSchema = z.object({ success: z.boolean() })

// ---------------------------------------------------------------------------
// HTTP request shapes, derived from the tool inputs above so the REST API and
// the MCP tools accept the same fields.
// ---------------------------------------------------------------------------

/**
 * `status` is re-declared without a description: next to a `$ref`, Zod would
 * wrap it in `allOf`, which would change the published parameter/property.
 */
const optionalStatus = ItemStatusSchema.optional()

/** `POST /api/books` body. Strict: unknown fields are rejected. */
export const CreateBookRequestSchema = z
    .object({ ...CreateBookInputSchema, status: optionalStatus })
    .strict()
    .openapi('CreateBookRequest', { description: 'Create book request' })

/** `PUT /api/books/{id}` body (`id` comes from the path). Strict. */
export const UpdateBookRequestSchema = z
    .object(UpdateBookInputSchema)
    .omit({ id: true })
    .extend({ status: optionalStatus })
    .strict()
    .openapi('UpdateBookRequest', { description: 'Update book request' })

/** `GET /api/books` query string. */
export const ListBooksQuerySchema = z.object({
    ...ListBooksInputSchema,
    status: optionalStatus,
})
