import { beforeEach, describe, expect, it } from 'vitest'
import type { CatalogRepository } from '../../src/domain/catalog-repository'
import { ConflictError, NotFoundError } from '../../src/domain/errors'
import type { Rating } from '../../src/domain/rating'

/**
 * What every catalog kind's repository must do, for kinds whose works have a
 * title, a description and an embedded rating (#229, #230). Each kind runs it
 * against its in-memory adapter in the unit suite and against Postgres in the
 * db-integration job, and adds tests for its own filters.
 */

/** The fields this contract relies on. */
interface Work {
    id: number
    title: string
    description: string | null
    rating: Rating | null
    ratedAt: Date | null
    review: string | null
    createdAt: Date
}

interface WorkDraft {
    title: string
    description: string | null
    rating: Rating | null
    ratedAt: Date | null
    review: string | null
}

// Filters differ per kind.
type Repo<Draft> = CatalogRepository<Work, Draft, Partial<Draft>, any>

export interface CatalogContractFixture<Draft> {
    repo: Repo<Draft>
    /**
     * A string unique to this test, put in every title and unique key, so list
     * filters see only this test's rows when the store is shared (the
     * integration database has seed data, and earlier tests' rows).
     */
    tag: string
    /** An id that no row has. */
    missingId: number
}

export interface CatalogContractKind<Draft extends WorkDraft> {
    /** For the describe block: "Movie". */
    name: string
    /** A valid draft with every optional field empty. */
    blank(tag: string): Draft
    /** Fields that must be unique when present, with a value to try. */
    unique: { field: keyof Draft & string; value(tag: string): string }[]
}

export function catalogRepositoryContract<Draft extends WorkDraft>(
    kind: CatalogContractKind<Draft>,
    adapter: string,
    setup: () => Promise<CatalogContractFixture<Draft>>,
): void {
    describe(`${kind.name}Repository contract: ${adapter}`, () => {
        let f: CatalogContractFixture<Draft>

        beforeEach(async () => {
            f = await setup()
        })

        const draft = (over: Partial<Draft> = {}): Draft => ({
            ...kind.blank(f.tag),
            ...over,
        })

        it('creates a row and reads back every field', async () => {
            const rated = new Date('2026-12-01T00:00:00.000Z')
            const full = draft({
                description: 'Described',
                rating: 9 as Rating,
                ratedAt: rated,
                review: 'Loved it',
                ...Object.fromEntries(
                    kind.unique.map((u) => [u.field, u.value(f.tag)]),
                ),
            } as Partial<Draft>)
            const created = await f.repo.create(full)

            expect(created.id).toEqual(expect.any(Number))
            expect(created.createdAt).toBeInstanceOf(Date)
            expect(await f.repo.get(created.id)).toMatchObject(full)
        })

        it('throws NotFoundError for a missing id on get, update and delete', async () => {
            await expect(f.repo.get(f.missingId)).rejects.toBeInstanceOf(
                NotFoundError,
            )
            await expect(
                f.repo.update(f.missingId, {
                    title: 'x',
                } as Partial<Draft>),
            ).rejects.toBeInstanceOf(NotFoundError)
            await expect(f.repo.delete(f.missingId)).rejects.toBeInstanceOf(
                NotFoundError,
            )
        })

        for (const unique of kind.unique) {
            it(`rejects a second row with the same ${unique.field}, on create and update`, async () => {
                const value = unique.value(f.tag)
                const taken = { [unique.field]: value } as Partial<Draft>
                await f.repo.create(draft(taken))
                await expect(
                    f.repo.create(draft(taken)),
                ).rejects.toBeInstanceOf(ConflictError)
                const other = await f.repo.create(draft())
                await expect(
                    f.repo.update(other.id, taken),
                ).rejects.toBeInstanceOf(ConflictError)
            })
        }

        it('allows any number of rows without the unique fields', async () => {
            await f.repo.create(draft())
            await expect(f.repo.create(draft())).resolves.toBeTruthy()
        })

        it('updates only the fields in the patch, and can clear them', async () => {
            const created = await f.repo.create(
                draft({
                    description: 'keep me',
                    rating: 7 as Rating,
                    ratedAt: new Date('2026-12-01T00:00:00.000Z'),
                    review: 'Fine',
                } as Partial<Draft>),
            )
            const updated = await f.repo.update(created.id, {
                rating: null,
                ratedAt: null,
                review: null,
            } as Partial<Draft>)
            expect(updated).toMatchObject({
                id: created.id,
                title: created.title,
                description: 'keep me',
                rating: null,
                ratedAt: null,
                review: null,
            })
        })

        it('filters by minimum rating and searches title and description, ignoring case', async () => {
            const good = await f.repo.create(
                draft({
                    title: `${f.tag} Good`,
                    rating: 8 as Rating,
                } as Partial<Draft>),
            )
            await f.repo.create(
                draft({
                    title: `${f.tag} Bad`,
                    rating: 2 as Rating,
                } as Partial<Draft>),
            )
            const described = await f.repo.create(
                draft({
                    description: `A ${f.tag.toUpperCase()}PALINDROME`,
                } as Partial<Draft>),
            )
            const ids = async (filter: object) =>
                (
                    await f.repo.list(
                        { search: f.tag, ...filter },
                        { limit: 50, offset: 0 },
                    )
                ).map((row) => row.id)

            expect(await ids({ minRating: 7 })).toEqual([good.id])
            expect(await ids({ search: `${f.tag} good` })).toEqual([good.id])
            expect(await ids({ search: `${f.tag}palindrome` })).toEqual([
                described.id,
            ])

            // `count` applies the same filters (#275).
            expect(await f.repo.count({ search: f.tag })).toBe(3)
            expect(await f.repo.count({ search: f.tag, minRating: 7 })).toBe(1)
        })

        it('lists newest first and pages stably', async () => {
            const made = []
            for (let i = 0; i < 4; i++) {
                made.push(
                    await f.repo.create(
                        draft({ title: `${f.tag} ${i}` } as Partial<Draft>),
                    ),
                )
            }
            const newestFirst = made.map((row) => row.id).reverse()
            const all = await f.repo.list(
                { search: f.tag },
                { limit: 50, offset: 0 },
            )
            expect(all.map((row) => row.id)).toEqual(newestFirst)

            const second = await f.repo.list(
                { search: f.tag },
                { limit: 2, offset: 2 },
            )
            expect(second.map((row) => row.id)).toEqual(newestFirst.slice(2))

            // The count is of every match, not of a page (#275).
            expect(await f.repo.count({ search: f.tag })).toBe(4)
        })

        it('deletes a row and returns it', async () => {
            const created = await f.repo.create(draft())
            const deleted = await f.repo.delete(created.id)
            expect(deleted.id).toBe(created.id)
            await expect(f.repo.get(created.id)).rejects.toBeInstanceOf(
                NotFoundError,
            )
        })
    })
}
