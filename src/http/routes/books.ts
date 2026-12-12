import { z } from 'zod'
import {
    BookSchema,
    BookWithAuthorsSchema,
    CreateBookRequestSchema,
    DeleteBookResponseSchema,
    ListBooksQuerySchema,
    ListBooksResponseSchema,
    UpdateBookRequestSchema,
} from '../../tools/db/books/schemas'
import { servicesOf } from '../services'
import { defineRoute } from '../zod-route'

const TAGS = ['Books']

const BookIdParams = z.object({ id: z.number().describe('Book ID') })

/** `/api/books`, formerly `BooksController` (#218). */
export const booksRoutes = [
    defineRoute({
        method: 'get',
        path: '/api/books',
        operationId: 'ListBooks',
        summary: 'Get a list of books',
        description: 'List books with optional filtering',
        tags: TAGS,
        security: [{ api_key: [] }],
        query: ListBooksQuerySchema,
        success: {
            status: 200,
            description: 'Books retrieved successfully',
            schema: ListBooksResponseSchema,
        },
        errors: { 500: 'Internal server error' },
        // An empty result means "no books". A missing database is a 503,
        // never an empty list (#228).
        handler: ({ req, query }) => servicesOf(req).books.list(query),
    }),

    defineRoute({
        method: 'get',
        path: '/api/books/{id}',
        operationId: 'GetBook',
        summary: 'Get book details by ID',
        description: 'Get a book by ID',
        tags: TAGS,
        security: [{ api_key: [] }],
        params: BookIdParams,
        success: {
            status: 200,
            description: 'Book retrieved successfully',
            schema: BookWithAuthorsSchema,
        },
        errors: { 400: 'Invalid book ID', 404: 'Book not found' },
        handler: ({ req, params }) => servicesOf(req).books.get(params.id),
    }),

    defineRoute({
        method: 'post',
        path: '/api/books',
        operationId: 'CreateBook',
        summary: 'Create a new book',
        description: 'Create a new book (admin only)',
        tags: TAGS,
        security: [{ jwt: ['admin'] }],
        body: { schema: CreateBookRequestSchema, description: 'Book data' },
        success: {
            status: 201,
            description: 'Book created successfully',
            schema: BookSchema,
        },
        errors: {
            400: 'Invalid request',
            401: 'Unauthorized',
            500: 'Internal server error',
        },
        handler: ({ req, body }) => servicesOf(req).books.create(body),
    }),

    defineRoute({
        method: 'put',
        path: '/api/books/{id}',
        operationId: 'UpdateBook',
        summary: 'Update an existing book',
        description: 'Update a book (admin only)',
        tags: TAGS,
        security: [{ jwt: ['admin'] }],
        params: BookIdParams,
        body: {
            schema: UpdateBookRequestSchema,
            description: 'Updated book data',
        },
        success: {
            status: 200,
            description: 'Book updated successfully',
            schema: BookSchema,
        },
        errors: {
            400: 'Invalid request',
            401: 'Unauthorized',
            404: 'Book not found',
            500: 'Internal server error',
        },
        handler: ({ req, params, body }) =>
            servicesOf(req).books.update(params.id, body),
    }),

    defineRoute({
        method: 'delete',
        path: '/api/books/{id}',
        operationId: 'DeleteBook',
        summary: 'Delete a book by ID',
        description: 'Delete a book (admin only)',
        tags: TAGS,
        security: [{ jwt: ['admin'] }],
        params: BookIdParams,
        success: {
            status: 200,
            description: 'Book deleted successfully',
            schema: DeleteBookResponseSchema,
        },
        errors: {
            400: 'Invalid book ID',
            401: 'Unauthorized',
            404: 'Book not found',
            500: 'Internal server error',
        },
        handler: async ({ req, params }) => {
            await servicesOf(req).books.remove(params.id)
            return { success: true }
        },
    }),
]
