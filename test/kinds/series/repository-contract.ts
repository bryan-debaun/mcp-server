import { beforeEach, describe, expect, it } from 'vitest'
import { ConflictError, NotFoundError } from '../../../src/domain/errors'
import type {
    SeriesDraft,
    SeriesRepository,
} from '../../../src/kinds/series/domain'

/**
 * What every SeriesRepository must do (#274). Run against the in-memory
 * adapter in the unit suite and against Postgres in the db-integration job,
 * which adds what only Postgres can show (entries, reviews).
 */
export interface SeriesContractFixture {
    repo: SeriesRepository
    /** Unique to the test; in every title. */
    tag: string
    /** An id no series has. */
    missingId: number
}

export function seriesRepositoryContract(
    adapter: string,
    setup: () => Promise<SeriesContractFixture>,
): void {
    describe(`SeriesRepository contract: ${adapter}`, () => {
        let f: SeriesContractFixture
        beforeEach(async () => {
            f = await setup()
        })

        const draft = (over: Partial<SeriesDraft> = {}): SeriesDraft => ({
            kind: 'book',
            title: `${f.tag} Dungeon Crawler Carl`,
            description: null,
            ...over,
        })
        const page = { limit: 50, offset: 0 }

        it('creates a series and reads it back, unrated', async () => {
            const created = await f.repo.create(
                draft({ description: 'A LitRPG series' }),
            )
            expect(created).toMatchObject({
                id: expect.any(Number),
                kind: 'book',
                title: `${f.tag} Dungeon Crawler Carl`,
                description: 'A LitRPG series',
                rating: null,
                review: null,
                ratedAt: null,
            })
            expect(created.createdAt).toBeInstanceOf(Date)
            expect(await f.repo.get(created.id)).toEqual(created)
        })

        it('refuses a second series of a kind with the same title, but not of another kind', async () => {
            await f.repo.create(draft())
            await expect(f.repo.create(draft())).rejects.toBeInstanceOf(
                ConflictError,
            )
            await expect(
                f.repo.create(draft({ kind: 'videogame' })),
            ).resolves.toMatchObject({ kind: 'videogame' })

            const other = await f.repo.create(
                draft({ title: `${f.tag} Other` }),
            )
            await expect(
                f.repo.update(other.id, {
                    title: `${f.tag} Dungeon Crawler Carl`,
                }),
            ).rejects.toBeInstanceOf(ConflictError)
        })

        it('updates the title and description only', async () => {
            const created = await f.repo.create(draft({ description: 'old' }))
            const updated = await f.repo.update(created.id, {
                description: null,
            })
            expect(updated).toMatchObject({
                kind: 'book',
                title: created.title,
                description: null,
            })
        })

        it('filters by kind and searches, lists by title, and counts', async () => {
            const b = await f.repo.create(draft({ title: `${f.tag} B` }))
            const a = await f.repo.create(draft({ title: `${f.tag} A` }))
            const game = await f.repo.create(
                draft({ kind: 'videogame', title: `${f.tag} Witcher` }),
            )
            const ids = async (filter: object) =>
                (await f.repo.list({ search: f.tag, ...filter }, page)).map(
                    (s) => s.id,
                )
            expect(await ids({})).toEqual([a.id, b.id, game.id])
            expect(await ids({ kind: 'book' })).toEqual([a.id, b.id])
            expect(await ids({ search: `${f.tag} witch` })).toEqual([game.id])
            expect(await f.repo.count({ search: f.tag, kind: 'book' })).toBe(2)
            expect(
                (
                    await f.repo.list(
                        { search: f.tag },
                        { limit: 1, offset: 1 },
                    )
                ).map((s) => s.id),
            ).toEqual([b.id])
        })

        it('deletes a series and returns it', async () => {
            const created = await f.repo.create(draft())
            expect((await f.repo.delete(created.id)).id).toBe(created.id)
            await expect(f.repo.get(created.id)).rejects.toBeInstanceOf(
                NotFoundError,
            )
        })

        it('throws NotFoundError for a missing id', async () => {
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
    })
}
