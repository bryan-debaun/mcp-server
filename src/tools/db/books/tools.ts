// The five book MCP tools. Each is a thin adapter over `BookOperations` (#228):
// the use case does the work, and a domain error becomes an MCP error result.
// The tools no longer touch the database client.

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import type { BookOperations } from '../../../kinds/books/operations'
import {
    createErrorResult,
    createSuccessResult,
} from '../../github-issues/results'
import { registerTool } from '../../registration'
import {
    CreateBookInputSchema,
    DeleteBookInputSchema,
    GetBookInputSchema,
    ListBooksInputSchema,
    UpdateBookInputSchema,
} from './schemas'

/** Run a use case and wrap its outcome as an MCP tool result. */
async function result(fn: () => Promise<unknown>): Promise<CallToolResult> {
    try {
        return createSuccessResult(await fn())
    } catch (error) {
        return createErrorResult(
            error instanceof Error ? error.message : String(error),
        )
    }
}

export function registerCreateBookTool(
    server: McpServer,
    books: BookOperations,
): void {
    registerTool(
        server,
        'create-book',
        {
            title: 'Create Book',
            description:
                'Create a new book with optional author associations (admin only)',
            inputSchema: CreateBookInputSchema,
        },
        (args: any) => result(() => books.create(args)),
    )
}

export function registerUpdateBookTool(
    server: McpServer,
    books: BookOperations,
): void {
    registerTool(
        server,
        'update-book',
        {
            title: 'Update Book',
            description:
                "Update an existing book's details and/or author associations (admin only)",
            inputSchema: UpdateBookInputSchema,
        },
        ({ id, ...changes }: any) => result(() => books.update(id, changes)),
    )
}

export function registerDeleteBookTool(
    server: McpServer,
    books: BookOperations,
): void {
    registerTool(
        server,
        'delete-book',
        {
            title: 'Delete Book',
            description:
                'Delete a book (cascades to ratings and author associations) (admin only)',
            inputSchema: DeleteBookInputSchema,
        },
        ({ id }: any) =>
            result(async () => ({
                message: 'Book deleted successfully',
                book: await books.remove(id),
            })),
    )
}

export function registerGetBookTool(
    server: McpServer,
    books: BookOperations,
): void {
    registerTool(
        server,
        'get-book',
        {
            title: 'Get Book',
            description:
                'Get a book by ID with authors and ratings summary (public)',
            inputSchema: GetBookInputSchema,
        },
        ({ id }: any) => result(() => books.get(id)),
    )
}

export function registerListBooksTool(
    server: McpServer,
    books: BookOperations,
): void {
    registerTool(
        server,
        'list-books',
        {
            title: 'List Books',
            description:
                'List books with optional filters (author, rating, search) (public)',
            inputSchema: ListBooksInputSchema,
        },
        (args: any) => result(() => books.list(args)),
    )
}

/** All five, in the order they've always been registered. */
export function registerBookTools(
    server: McpServer,
    books: BookOperations,
): void {
    registerCreateBookTool(server, books)
    registerUpdateBookTool(server, books)
    registerDeleteBookTool(server, books)
    registerGetBookTool(server, books)
    registerListBooksTool(server, books)
}
