import { beforeEach, describe, expect, it } from 'vitest'
import { ConflictError, NotFoundError } from '../../../src/domain/errors'
import type { Rating } from '../../../src/domain/rating'
import type {
    MovieDraft,
    MovieRepository,
} from '../../../src/kinds/movies/domain'

/**
 * What every MovieRepository must do (#229). Run against the in-memory adapter
 * in the unit suite and against Postgres in the db-integration job, so the
 * adapter the tests use can't quietly behave differently from production.
 */
export interface MovieContractFixture {
    repo: MovieRepository
    /**
     * A string unique to this test, put in every title and unique key, so list
     * filters see only this test's movies when the store is shared.
     */
    tag: string
    /** An id that no movie has. */
    missingId: number
}

export function movieRepositoryContract(
    name: string,
    setup: () => Promise<MovieContractFixture>,
): void {
    describe(`MovieRepository contract: ${name}`, () => {
        let f: MovieContractFixture

        beforeEach(async () => {
            f = await setup()
        })

        const draft = (over: Partial<MovieDraft> = {}): MovieDraft => ({
            title: `${f.tag} Arrival`,
            description: null,
            iasn: null,
            imdbId: null,
            releasedAt: null,
            status: 'NOT_STARTED',
            rating: null,
            ratedAt: null,
            review: null,
            ...over,
        })

        it('creates a movie and reads it back', async () => {
            const released = new Date('2016-11-11T00:00:00.000Z')
            const rated = new Date('2026-12-01T00:00:00.000Z')
            const created = await f.repo.create(
                draft({
                    description: 'First contact',
                    imdbId: `${f.tag}tt2543164`,
                    releasedAt: released,
                    status: 'COMPLETED',
                    rating: 9 as Rating,
                    ratedAt: rated,
                    review: 'Loved it',
                }),
            )

            expect(created.id).toEqual(expect.any(Number))
            expect(created.createdAt).toBeInstanceOf(Date)
            const read = await f.repo.get(created.id)
            expect(read).toMatchObject({
                title: `${f.tag} Arrival`,
                description: 'First contact',
                iasn: null,
                imdbId: `${f.tag}tt2543164`,
                releasedAt: released,
                status: 'COMPLETED',
                rating: 9,
                ratedAt: rated,
                review: 'Loved it',
            })
        })

        it('throws NotFoundError for a missing id on get, update and delete', async () => {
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

        it('rejects a second movie with the same IMDb id or IASN', async () => {
            await f.repo.create(
                draft({ imdbId: `${f.tag}imdb`, iasn: `${f.tag}iasn` }),
            )
            await expect(
                f.repo.create(draft({ imdbId: `${f.tag}imdb` })),
            ).rejects.toBeInstanceOf(ConflictError)
            await expect(
                f.repo.create(draft({ iasn: `${f.tag}iasn` })),
            ).rejects.toBeInstanceOf(ConflictError)
        })

        it('allows any number of movies without the unique ids', async () => {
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
                }),
            )
            const updated = await f.repo.update(created.id, {
                status: 'IN_PROGRESS',
                rating: null,
                ratedAt: null,
                review: null,
            })
            expect(updated).toMatchObject({
                id: created.id,
                title: `${f.tag} Arrival`,
                description: 'keep me',
                status: 'IN_PROGRESS',
                rating: null,
                ratedAt: null,
                review: null,
            })
        })

        it('rejects an update that would duplicate another movie’s IMDb id', async () => {
            await f.repo.create(draft({ imdbId: `${f.tag}taken` }))
            const other = await f.repo.create(draft())
            await expect(
                f.repo.update(other.id, { imdbId: `${f.tag}taken` }),
            ).rejects.toBeInstanceOf(ConflictError)
        })

        it('filters by status, minimum rating and search', async () => {
            const watched = await f.repo.create(
                draft({
                    title: `${f.tag} Dune`,
                    status: 'COMPLETED',
                    rating: 8 as Rating,
                }),
            )
            await f.repo.create(
                draft({
                    title: `${f.tag} Cats`,
                    status: 'COMPLETED',
                    rating: 2 as Rating,
                }),
            )
            const described = await f.repo.create(
                draft({
                    title: `${f.tag} Tenet`,
                    description: `A ${f.tag.toUpperCase()}PALINDROME`,
                }),
            )
            const page = { limit: 50, offset: 0 }
            const ids = async (filter: object) =>
                (await f.repo.list({ search: f.tag, ...filter }, page)).map(
                    (m) => m.id,
                )

            expect(await ids({ status: 'COMPLETED', minRating: 7 })).toEqual([
                watched.id,
            ])
            expect(await ids({ search: `${f.tag} Dune` })).toEqual([watched.id])
            // Matches the description, ignoring case.
            expect(await ids({ search: `${f.tag}palindrome` })).toEqual([
                described.id,
            ])
        })

        it('lists newest first and pages stably', async () => {
            const made = []
            for (let i = 0; i < 4; i++) {
                made.push(
                    await f.repo.create(draft({ title: `${f.tag} ${i}` })),
                )
            }
            const newestFirst = made.map((m) => m.id).reverse()
            const all = await f.repo.list(
                { search: f.tag },
                { limit: 50, offset: 0 },
            )
            expect(all.map((m) => m.id)).toEqual(newestFirst)

            const second = await f.repo.list(
                { search: f.tag },
                { limit: 2, offset: 2 },
            )
            expect(second.map((m) => m.id)).toEqual(newestFirst.slice(2))
        })

        it('deletes a movie and returns it', async () => {
            const created = await f.repo.create(draft())
            const deleted = await f.repo.delete(created.id)
            expect(deleted.id).toBe(created.id)
            await expect(f.repo.get(created.id)).rejects.toBeInstanceOf(
                NotFoundError,
            )
        })
    })
}
