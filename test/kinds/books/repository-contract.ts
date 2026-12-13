import { beforeEach, describe, expect, it } from 'vitest'
import {
    ConflictError,
    NotFoundError,
    ValidationError,
} from '../../../src/domain/errors'
import type { Rating } from '../../../src/domain/rating'
import type { BookDraft, BookRepository } from '../../../src/kinds/books/domain'
import {
    memorySeriesSource,
    type SeriesSource,
    seriesPlacementContract,
} from '../series-placement-contract'

/**
 * What every BookRepository must do (#228). Run against the in-memory adapter
 * in the unit suite and against Postgres in the db-integration job, so the
 * adapter the tests use can't quietly behave differently from production.
 */
export interface ContractFixture {
    repo: BookRepository
    /** Create an author the repository can reference. */
    addAuthor(name: string): Promise<number>
    /**
     * A string unique to this test, put in every title, so list filters see
     * only this test's books when the store is shared (the integration DB has
     * seed data, and earlier tests' rows until cleanup).
     */
    tag: string
    /** An id that no book has. */
    missingId: number
    /** Series to place books in (#274). Defaults to the in-memory source. */
    series?: SeriesSource
}

/** A valid book with every optional field empty. */
const blankBook = (tag: string): BookDraft => ({
    title: `${tag} Dune`,
    description: null,
    isbn: null,
    publishedAt: null,
    status: 'NOT_STARTED',
    rating: null,
    ratedAt: null,
    review: null,
    authorIds: [],
    seriesId: null,
    seriesPosition: null,
})

export function bookRepositoryContract(
    name: string,
    setup: () => Promise<ContractFixture>,
): void {
    describe(`BookRepository contract: ${name}`, () => {
        let f: ContractFixture
        let isbnSeq = 0

        beforeEach(async () => {
            f = await setup()
        })

        const draft = (over: Partial<BookDraft> = {}): BookDraft => ({
            title: `${f.tag} Dune`,
            description: null,
            isbn: null,
            publishedAt: null,
            status: 'NOT_STARTED',
            rating: null,
            ratedAt: null,
            review: null,
            authorIds: [],
            seriesId: null,
            seriesPosition: null,
            ...over,
        })
        const uniqueIsbn = () => `${f.tag}-${++isbnSeq}`

        it('creates a book and reads it back, with its authors', async () => {
            const author = await f.addAuthor(`${f.tag} Frank Herbert`)
            const published = new Date('1965-08-01T00:00:00.000Z')
            const rated = new Date('2026-12-01T00:00:00.000Z')
            const created = await f.repo.create(
                draft({
                    description: 'Spice',
                    publishedAt: published,
                    status: 'COMPLETED',
                    rating: 9 as Rating,
                    ratedAt: rated,
                    review: 'Great',
                    authorIds: [author],
                }),
            )

            expect(created.id).toBeTypeOf('number')
            const read = await f.repo.get(created.id)
            expect(read).toEqual(created)
            expect(read).toMatchObject({
                title: `${f.tag} Dune`,
                description: 'Spice',
                status: 'COMPLETED',
                rating: 9,
                review: 'Great',
                authors: [{ id: author, name: `${f.tag} Frank Herbert` }],
            })
            expect(read.publishedAt?.toISOString()).toBe(
                published.toISOString(),
            )
            expect(read.ratedAt?.toISOString()).toBe(rated.toISOString())
            expect(read.createdAt).toBeInstanceOf(Date)
        })

        it('reports a missing book as NotFoundError on get, update and delete', async () => {
            await expect(f.repo.get(f.missingId)).rejects.toBeInstanceOf(
                NotFoundError,
            )
            await expect(
                f.repo.update(f.missingId, { title: 'x' }),
            ).rejects.toBeInstanceOf(NotFoundError)
            await expect(f.repo.delete(f.missingId)).rejects.toBeInstanceOf(
                NotFoundError,
            )
        })

        it('rejects a second book with the same ISBN as a ConflictError', async () => {
            const isbn = uniqueIsbn()
            const first = await f.repo.create(draft({ isbn }))
            await expect(f.repo.create(draft({ isbn }))).rejects.toBeInstanceOf(
                ConflictError,
            )

            const other = await f.repo.create(draft({ isbn: uniqueIsbn() }))
            await expect(
                f.repo.update(other.id, { isbn }),
            ).rejects.toBeInstanceOf(ConflictError)
            // A book keeping its own ISBN is not a conflict.
            await expect(
                f.repo.update(first.id, { isbn }),
            ).resolves.toMatchObject({ isbn })
        })

        it('rejects an unknown author as a ValidationError', async () => {
            await expect(
                f.repo.create(draft({ authorIds: [f.missingId] })),
            ).rejects.toBeInstanceOf(ValidationError)
        })

        it('updates only the fields in the patch, and replaces the author set', async () => {
            const a = await f.addAuthor(`${f.tag} A`)
            const b = await f.addAuthor(`${f.tag} B`)
            const book = await f.repo.create(
                draft({
                    description: 'keep me',
                    rating: 7 as Rating,
                    ratedAt: new Date(),
                    authorIds: [a],
                }),
            )

            const renamed = await f.repo.update(book.id, {
                title: `${f.tag} Dune Messiah`,
                authorIds: [b],
            })
            expect(renamed).toMatchObject({
                title: `${f.tag} Dune Messiah`,
                description: 'keep me',
                rating: 7,
                authors: [{ id: b, name: `${f.tag} B` }],
            })

            const cleared = await f.repo.update(book.id, {
                rating: null,
                ratedAt: null,
                review: null,
            })
            expect(cleared).toMatchObject({
                rating: null,
                ratedAt: null,
                review: null,
            })
            expect(cleared.authors).toEqual([{ id: b, name: `${f.tag} B` }])
        })

        it('deletes a book and returns what it was', async () => {
            const book = await f.repo.create(draft())
            const deleted = await f.repo.delete(book.id)
            expect(deleted.id).toBe(book.id)
            await expect(f.repo.get(book.id)).rejects.toBeInstanceOf(
                NotFoundError,
            )
        })

        it('filters by search, status, minimum rating and author, newest first', async () => {
            const author = await f.addAuthor(`${f.tag} Le Guin`)
            const older = await f.repo.create(
                draft({
                    title: `${f.tag} Earthsea`,
                    status: 'COMPLETED',
                    rating: 8 as Rating,
                    ratedAt: new Date(),
                    authorIds: [author],
                }),
            )
            const newer = await f.repo.create(
                draft({
                    title: `${f.tag} Lathe`,
                    description: 'dreams that change the world',
                    rating: 5 as Rating,
                    ratedAt: new Date(),
                }),
            )
            const page = { limit: 50, offset: 0 }
            const ids = async (filter: object) =>
                (await f.repo.list({ search: f.tag, ...filter }, page)).map(
                    (b) => b.id,
                )

            expect(await ids({})).toEqual([newer.id, older.id])
            expect(await ids({ status: 'COMPLETED' })).toEqual([older.id])
            expect(await ids({ minRating: 6 })).toEqual([older.id])
            expect(await ids({ authorId: author })).toEqual([older.id])
            // Search is case-insensitive and also matches the description.
            const byDescription = await f.repo.list(
                { search: 'DREAMS THAT CHANGE' },
                page,
            )
            expect(byDescription.map((b) => b.id)).toContain(newer.id)
        })

        it('pages through results', async () => {
            const made = []
            for (const n of [1, 2, 3]) {
                made.push(
                    await f.repo.create(draft({ title: `${f.tag} ${n}` })),
                )
            }
            const firstTwo = await f.repo.list(
                { search: f.tag },
                { limit: 2, offset: 0 },
            )
            const rest = await f.repo.list(
                { search: f.tag },
                { limit: 2, offset: 2 },
            )
            expect(firstTwo.map((b) => b.id)).toEqual([made[2].id, made[1].id])
            expect(rest.map((b) => b.id)).toEqual([made[0].id])
        })

        it('returns an empty list when nothing matches', async () => {
            await expect(
                f.repo.list(
                    { search: `${f.tag}-nothing-matches` },
                    { limit: 10, offset: 0 },
                ),
            ).resolves.toEqual([])
        })
    })

    seriesPlacementContract('Book', name, blankBook, async () => {
        const f = await setup()
        return { ...f, series: f.series ?? memorySeriesSource() }
    })
}
