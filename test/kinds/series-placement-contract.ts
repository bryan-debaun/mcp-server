import { beforeEach, describe, expect, it } from 'vitest'
import type { CatalogRepository } from '../../src/domain/catalog-repository'
import { ConflictError, ValidationError } from '../../src/domain/errors'
import type { SeriesPlacement } from '../../src/domain/series'

/**
 * What every work kind's repository does with a place in a series (#274),
 * against its in-memory adapter in the unit suite and Postgres in the
 * db-integration job.
 *
 * The in-memory adapters can't see the series, so whether one exists and is
 * of the right kind is checked only where `series.otherKind` is given.
 */

interface Entry extends SeriesPlacement {
    id: number
    title: string
}

type Repo<Draft> = CatalogRepository<Entry, Draft, Partial<Draft>, any>

/** Where the contract gets series from. */
export interface SeriesSource {
    /** A new series this kind's entries may join. */
    make(tag: string): Promise<number>
    /** A series of another kind; left out where the adapter can't tell. */
    otherKind?(tag: string): Promise<number>
    /** An id no series has; left out where the adapter can't tell. */
    missingId?: number
}

export interface PlacementFixture<Draft> {
    repo: Repo<Draft>
    /** Unique to the test; in every title. */
    tag: string
    series: SeriesSource
}

export function seriesPlacementContract<Draft extends SeriesPlacement>(
    name: string,
    adapter: string,
    blank: (tag: string) => Draft,
    setup: () => Promise<PlacementFixture<Draft>>,
): void {
    describe(`${name} series placement: ${adapter}`, () => {
        let f: PlacementFixture<Draft>
        beforeEach(async () => {
            f = await setup()
        })

        const entry = (title: string, placement: Partial<SeriesPlacement>) =>
            f.repo.create({
                ...blank(f.tag),
                title: `${f.tag} ${title}`,
                ...placement,
            } as Draft)
        const page = { limit: 50, offset: 0 }

        it('stores and reads back a place in a series', async () => {
            const seriesId = await f.series.make(f.tag)
            const created = await entry('One', { seriesId, seriesPosition: 1 })
            expect(created).toMatchObject({ seriesId, seriesPosition: 1 })
            expect(await f.repo.get(created.id)).toMatchObject({
                seriesId,
                seriesPosition: 1,
            })
            const loose = await entry('Loose', {})
            expect(loose).toMatchObject({
                seriesId: null,
                seriesPosition: null,
            })
        })

        it("lists a series' entries in series order, the unpositioned last", async () => {
            const seriesId = await f.series.make(f.tag)
            const other = await f.series.make(`${f.tag}x`)
            const spinOff = await entry('Spin-off', { seriesId })
            const second = await entry('Two', { seriesId, seriesPosition: 2 })
            const first = await entry('One', { seriesId, seriesPosition: 1 })
            await entry('Elsewhere', { seriesId: other, seriesPosition: 1 })
            await entry('Loose', {})

            const listed = await f.repo.list({ seriesId }, page)
            expect(listed.map((e) => e.id)).toEqual([
                first.id,
                second.id,
                spinOff.id,
            ])
            expect(await f.repo.count({ seriesId })).toBe(3)
        })

        it('refuses a position already taken in the series, and only there', async () => {
            const seriesId = await f.series.make(f.tag)
            const other = await f.series.make(`${f.tag}x`)
            await entry('One', { seriesId, seriesPosition: 1 })
            await expect(
                entry('Also one', { seriesId, seriesPosition: 1 }),
            ).rejects.toBeInstanceOf(ConflictError)
            await expect(
                entry('One elsewhere', { seriesId: other, seriesPosition: 1 }),
            ).resolves.toBeTruthy()
            // Any number without a position.
            await entry('Side A', { seriesId })
            await expect(entry('Side B', { seriesId })).resolves.toBeTruthy()

            const two = await entry('Two', { seriesId, seriesPosition: 2 })
            await expect(
                f.repo.update(two.id, { seriesPosition: 1 } as Partial<Draft>),
            ).rejects.toBeInstanceOf(ConflictError)
        })

        it('moves an entry within its series, and takes it out', async () => {
            const seriesId = await f.series.make(f.tag)
            const created = await entry('One', { seriesId, seriesPosition: 1 })
            const moved = await f.repo.update(created.id, {
                seriesPosition: 3,
            } as Partial<Draft>)
            expect(moved).toMatchObject({ seriesId, seriesPosition: 3 })
            // Moving to its own position is no conflict.
            await expect(
                f.repo.update(created.id, {
                    seriesPosition: 3,
                } as Partial<Draft>),
            ).resolves.toBeTruthy()

            const out = await f.repo.update(created.id, {
                seriesId: null,
                seriesPosition: null,
            } as Partial<Draft>)
            expect(out).toMatchObject({ seriesId: null, seriesPosition: null })
            expect(await f.repo.count({ seriesId })).toBe(0)
        })

        it('refuses a position for an entry in no series', async () => {
            const loose = await entry('Loose', {})
            await expect(
                f.repo.update(loose.id, {
                    seriesPosition: 2,
                } as Partial<Draft>),
            ).rejects.toBeInstanceOf(ValidationError)
        })

        it('refuses a series that does not exist or is of another kind', async (ctx) => {
            const { otherKind, missingId } = f.series
            if (!otherKind || missingId === undefined) {
                ctx.skip()
                return
            }
            await expect(
                entry('Lost', { seriesId: missingId }),
            ).rejects.toBeInstanceOf(ValidationError)
            await expect(
                entry('Wrong kind', { seriesId: await otherKind(f.tag) }),
            ).rejects.toBeInstanceOf(ValidationError)
            const loose = await entry('Loose', {})
            await expect(
                f.repo.update(loose.id, {
                    seriesId: await otherKind(`${f.tag}y`),
                } as Partial<Draft>),
            ).rejects.toBeInstanceOf(ValidationError)
        })
    })
}

// Shared by every in-memory source: a suite keeps one repository across its
// tests, as Postgres does, so a series id must not come round again.
let nextMemorySeriesId = 1000

/** In memory, any unused id will do: the adapters can't see series. */
export function memorySeriesSource(): SeriesSource {
    return { make: async () => nextMemorySeriesId++ }
}
