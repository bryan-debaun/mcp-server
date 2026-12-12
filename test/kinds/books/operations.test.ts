import { describe, expect, it } from 'vitest'
import { ValidationError } from '../../../src/domain/errors'
import { books as bookKind } from '../../../src/kinds/books/index'
import { createMemoryBookRepository } from '../../../src/kinds/books/memory-repository'

// The book use cases, as the factory builds them from the kind (#230).
const NOW = new Date('2026-12-12T10:00:00.000Z')

function setup() {
    const books = createMemoryBookRepository(() => NOW)
    // The operations are typed for any kind; these tests read book fields.
    const ops: Record<
        'list' | 'get' | 'create' | 'update' | 'remove',
        (...args: any[]) => Promise<any>
    > = bookKind.createOperations(books, () => NOW)
    return { books, ops }
}

describe('book operations (#228, #230)', () => {
    it('keeps a release date as a calendar date, as the database does (#232)', async () => {
        const { ops } = setup()
        const created = await ops.create({
            title: 'Dune',
            publishedAt: '1965-08-01T15:30:00.000Z',
        })
        expect(created.publishedAt).toBe('1965-08-01T00:00:00.000Z')
        const updated = await ops.update(created.id, {
            publishedAt: '1965-08-02T09:00:00.000Z',
        })
        expect(updated.publishedAt).toBe('1965-08-02T00:00:00.000Z')
    })

    it('publishes a book in the contract shape: ISO dates, absent optionals omitted', async () => {
        const { books, ops } = setup()
        const author = books.addAuthor('Frank Herbert')
        const created = await ops.create({
            title: 'Dune',
            publishedAt: '1965-08-01',
            status: 'In progress',
            rating: 9,
            review: 'Great',
            authorIds: [author],
        })

        expect(created).toEqual({
            id: created.id,
            title: 'Dune',
            publishedAt: '1965-08-01T00:00:00.000Z',
            status: 'IN_PROGRESS',
            statusLabel: 'In progress',
            rating: 9,
            review: 'Great',
            ratedAt: NOW.toISOString(),
            createdAt: NOW.toISOString(),
            updatedAt: NOW.toISOString(),
            authors: [{ id: author, name: 'Frank Herbert' }],
        })
        // The spec declares these optional, not nullable.
        expect(created).not.toHaveProperty('description')
        expect(created).not.toHaveProperty('isbn')
    })

    it('defaults the status, and ignores one it does not recognise', async () => {
        const { ops } = setup()
        expect((await ops.create({ title: 'A' })).status).toBe('NOT_STARTED')
        expect(
            (await ops.create({ title: 'B', status: 'abandoned' })).status,
        ).toBe('NOT_STARTED')
    })

    it('stamps ratedAt from the clock, and clears it with the rating', async () => {
        const { ops } = setup()
        const book = await ops.create({ title: 'Dune' })
        expect(book.ratedAt).toBeNull()

        const rated = await ops.update(book.id, { rating: 7 })
        expect(rated).toMatchObject({ rating: 7, ratedAt: NOW.toISOString() })

        const cleared = await ops.update(book.id, { rating: null })
        expect(cleared).toMatchObject({ rating: null, ratedAt: null })
    })

    it.each([
        [{ title: '' }, /Invalid title/],
        [{ title: 'x', rating: 11 }, /Invalid rating/],
        [{ title: 'x', rating: 2.5 }, /Invalid rating/],
        [{ title: 'x', publishedAt: 'not a date' }, /Invalid publishedAt/],
    ])('rejects %o', async (input, message) => {
        const { ops } = setup()
        const attempt = ops.create(input)
        await expect(attempt).rejects.toBeInstanceOf(ValidationError)
        await expect(attempt).rejects.toThrow(message)
    })

    it('clears a publication date with "" or null', async () => {
        const { ops } = setup()
        const book = await ops.create({ title: 'x', publishedAt: '2001-01-01' })
        for (const publishedAt of ['', null]) {
            await ops.update(book.id, { publishedAt: '2001-01-01' })
            const cleared = await ops.update(book.id, { publishedAt })
            expect(cleared).not.toHaveProperty('publishedAt')
        }
    })

    it('lists with defaults, and reports the page size as total', async () => {
        const { ops } = setup()
        await ops.create({ title: 'One', status: 'COMPLETED' })
        await ops.create({ title: 'Two' })

        const all = await ops.list({})
        expect(all).toMatchObject({ total: 2, limit: 50, offset: 0 })

        const done = await ops.list({ status: 'completed' })
        expect(done.books.map((b: any) => b.title)).toEqual(['One'])
    })
})
