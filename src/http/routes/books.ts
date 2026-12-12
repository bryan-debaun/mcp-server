import { z } from 'zod'
import {
    BookSchema,
    BookWithAuthorsSchema,
    CreateBookRequestSchema,
    DeleteBookResponseSchema,
    ListBooksQuerySchema,
    ListBooksResponseSchema,
    UpdateBookRequestSchema,
} from '../../tools/db/books/schemas.js'
import { callTool } from '../../tools/local.js'
import {
    httpError,
    isNotFound,
    isUniqueViolation,
} from '../controllers/_http-errors.js'
import { defineRoute } from '../zod-route.js'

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
        // Let failures surface as 5xx via the global error handler - an empty
        // result must mean "no books", never "the database is down".
        handler: ({ query }) => callTool('list-books', query),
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
        handler: async ({ params }) => {
            try {
                return await callTool('get-book', { id: params.id })
            } catch (err: any) {
                if (isNotFound(err)) throw httpError(404, 'Book not found')
                throw err
            }
        },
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
        handler: async ({ req, body }) => {
            if (!body.title) throw httpError(400, 'title is required')
            try {
                const createdBy = (req as any).user?.sub
                    ? Number((req as any).user.sub)
                    : undefined
                return await callTool('create-book', { ...body, createdBy })
            } catch (err: any) {
                if (isUniqueViolation(err))
                    throw httpError(400, 'ISBN already exists')
                throw err
            }
        },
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
        handler: async ({ params, body }) => {
            try {
                return await callTool('update-book', { id: params.id, ...body })
            } catch (err: any) {
                if (isNotFound(err)) throw httpError(404, 'Book not found')
                if (isUniqueViolation(err))
                    throw httpError(400, 'ISBN already exists')
                throw err
            }
        },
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
        handler: async ({ params }) => {
            try {
                await callTool('delete-book', { id: params.id })
                return { success: true }
            } catch (err: any) {
                if (isNotFound(err)) throw httpError(404, 'Book not found')
                throw err
            }
        },
    }),
]
