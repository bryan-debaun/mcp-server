import { beforeEach, describe, expect, it } from 'vitest'
import { systemClock } from '../../../src/domain/catalog-repository'
import { UnavailableError } from '../../../src/domain/errors'
import type { BookRepository } from '../../../src/kinds/books/domain'
import { books } from '../../../src/kinds/books/index'
import {
    createMemoryBookRepository,
    type MemoryBookRepository,
} from '../../../src/kinds/books/memory-repository'
import { createWritingOperations } from '../../../src/writing/operations'
import { offlineCatalogOperations } from '../../support/catalog-fixtures'
import {
    memoryArticleOperations,
    memoryBetOperations,
    memoryDownloadRequestOperations,
    memoryResumeOperations,
    memoryReviewOperations,
    unconfiguredInstagram,
} from '../../support/in-memory-composition'

// The book MCP tools over an in-memory repository (#228, #230): no database
// and no module mocks. The factory builds them from the kind, so these check
// the names and error results Books has always had; the rules themselves are
// in operations.test.ts.

type Handler = (args: any) => Promise<any>

function toolsOver(repo: BookRepository): Map<string, Handler> {
    const handlers = new Map<string, Handler>()
    const server: any = {
        registerTool: (name: string, _cfg: unknown, handler: Handler) =>
            handlers.set(name, handler),
    }
    books.registerTools(server, {
        kinds: new Map([['book', books.createOperations(repo, systemClock)]]),
        reviews: memoryReviewOperations(systemClock, { book: repo }),
        bets: memoryBetOperations(systemClock),
        articles: memoryArticleOperations(systemClock),
        resume: memoryResumeOperations(systemClock),
        downloadRequests: memoryDownloadRequestOperations(systemClock),
        catalog: offlineCatalogOperations(),
        instagram: unconfiguredInstagram(systemClock),
        writing: createWritingOperations(null),
    })
    return handlers
}

const body = (result: any) => JSON.parse(result.content[0].text)

describe('book MCP tools', () => {
    let repo: MemoryBookRepository
    let tools: Map<string, Handler>

    beforeEach(() => {
        repo = createMemoryBookRepository()
        tools = toolsOver(repo)
    })

    const call = (name: string, args: unknown) => tools.get(name)!(args)

    it('registers the five book tools', () => {
        expect([...tools.keys()].sort()).toEqual([
            'create-book',
            'delete-book',
            'get-book',
            'list-books',
            'update-book',
        ])
    })

    it('creates, reads, updates, lists and deletes a book', async () => {
        const author = repo.addAuthor('Frank Herbert')
        const created = body(
            await call('create-book', {
                title: 'Dune',
                status: 'In progress',
                authorIds: [author],
            }),
        )
        expect(created).toMatchObject({
            title: 'Dune',
            status: 'IN_PROGRESS',
            statusLabel: 'In progress',
            authors: [{ id: author, name: 'Frank Herbert' }],
        })

        const updated = body(
            await call('update-book', { id: created.id, rating: 9 }),
        )
        expect(updated.rating).toBe(9)

        expect(body(await call('get-book', { id: created.id })).rating).toBe(9)
        expect(
            body(await call('list-books', { status: 'IN_PROGRESS' })).books,
        ).toHaveLength(1)

        const deleted = body(await call('delete-book', { id: created.id }))
        expect(deleted).toMatchObject({
            message: 'Book deleted successfully',
            book: { id: created.id, title: 'Dune' },
        })
        expect(body(await call('list-books', {})).books).toEqual([])
    })

    it('reports domain failures as error results', async () => {
        const missing = await call('get-book', { id: 404 })
        expect(missing).toMatchObject({ isError: true })
        expect(missing.content[0].text).toBe('Error: Book not found')

        const invalid = await call('create-book', { title: 'x', rating: 0 })
        expect(invalid.isError).toBe(true)
        expect(invalid.content[0].text).toMatch(/Invalid rating/)
    })

    it('says the database is unavailable instead of listing nothing', async () => {
        const down: BookRepository = {
            ...repo,
            list: async () => {
                throw new UnavailableError('DATABASE_URL not configured')
            },
        }
        const result = await toolsOver(down).get('list-books')!({})
        expect(result.isError).toBe(true)
        expect(result.content[0].text).toBe(
            'Error: Database unavailable: DATABASE_URL not configured',
        )
    })
})
