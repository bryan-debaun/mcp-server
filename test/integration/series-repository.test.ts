import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { initPrisma, prisma } from '../../src/db'
import { systemClock } from '../../src/domain/catalog-repository'
import { kinds } from '../../src/kinds/index'
import { createPrismaSeriesRepository } from '../../src/kinds/series/prisma-repository'
import { createReviewOperations } from '../../src/reviews/operations'
import { createPrismaReviewRepository } from '../../src/reviews/prisma-repository'
import { seriesRepositoryContract } from '../kinds/series/repository-contract'
import { removeTaggedCatalogRows } from './helpers/catalog-cleanup'

// Series against real Postgres (#274), in the db-integration job: the
// repository contract, plus what only Postgres shows: a series' reviews, its
// entries leaving it when it goes, and the constraints that hold whatever
// the application does.
const RUN_DB_TESTS = process.env.RUN_DB_INTEGRATION === 'true'

if (!RUN_DB_TESTS) {
    describe('SeriesRepository: Prisma', () => {
        it.skip('skipped - requires RUN_DB_INTEGRATION=true', () => {})
    })
} else {
    const runTag = `series-${randomUUID().slice(0, 8)}`
    let seq = 0
    const tag = () => `${runTag}-t${++seq}-`

    const kind = (name: string) => kinds.find((k) => k.name === name)!
    const ops = (name: string) =>
        kind(name).createOperations(
            kind(name).productionRepository(),
            systemClock,
        )
    const reviews = () =>
        createReviewOperations(
            createPrismaReviewRepository(
                new Map(kinds.map((k) => [k.name, k.reviewTargets()])),
            ),
            systemClock,
            kinds.map((k) => k.name),
        )

    beforeAll(() => initPrisma())
    afterAll(() => removeTaggedCatalogRows(runTag))

    seriesRepositoryContract('Prisma', async () => ({
        repo: createPrismaSeriesRepository(),
        tag: tag(),
        missingId: 2_000_000_000,
    }))

    describe('Series in Postgres', () => {
        it('shows its newest review, and its reviews go with it', async () => {
            const series: any = await ops('series').create({
                kind: 'book',
                title: `${tag()} Dungeon Crawler Carl`,
            })
            await reviews().add('series', series.id, {
                rating: 8,
                reviewedAt: '2026-01-01T00:00:00.000Z',
            })
            await reviews().add('series', series.id, {
                rating: 10,
                body: 'All eight, back to back.',
            })
            expect(await ops('series').get(series.id)).toMatchObject({
                rating: 10,
                review: 'All eight, back to back.',
            })

            await ops('series').remove(series.id)
            expect(
                await prisma.review.count({ where: { seriesId: series.id } }),
            ).toBe(0)
        })

        it('leaves its entries in the library, out of any series, when deleted', async () => {
            const t = tag()
            const series: any = await ops('series').create({
                kind: 'movie',
                title: `${t} The Matrix`,
            })
            const movie: any = await ops('movie').create({
                title: `${t} The Matrix`,
                seriesId: series.id,
                seriesPosition: 1,
            })
            expect(movie).toMatchObject({
                seriesId: series.id,
                seriesPosition: 1,
            })

            await ops('series').remove(series.id)
            const after: any = await ops('movie').get(movie.id)
            expect(after.seriesId).toBeUndefined()
            expect(after.seriesPosition).toBeUndefined()
        })

        it('refuses, in the database itself, a work in a series of another kind', async () => {
            const t = tag()
            const series: any = await ops('series').create({
                kind: 'book',
                title: `${t} Mistborn`,
            })
            const movie: any = await ops('movie').create({ title: `${t} Heat` })
            const { workId } = await prisma.movie.findUniqueOrThrow({
                where: { id: movie.id },
                select: { workId: true },
            })
            // Claiming the series is a movie one: no such (id, kind) key.
            await expect(
                prisma.work.update({
                    where: { id: workId },
                    data: { seriesId: series.id, seriesKind: 'MOVIE' },
                }),
            ).rejects.toThrow()
            // Telling the truth about the series' kind: the CHECK refuses it.
            await expect(
                prisma.work.update({
                    where: { id: workId },
                    data: { seriesId: series.id, seriesKind: 'BOOK' },
                }),
            ).rejects.toThrow()
        })

        it('refuses, in the database itself, a position without a series', async () => {
            const t = tag()
            const movie: any = await ops('movie').create({
                title: `${t} Ronin`,
            })
            const { workId } = await prisma.movie.findUniqueOrThrow({
                where: { id: movie.id },
                select: { workId: true },
            })
            await expect(
                prisma.work.update({
                    where: { id: workId },
                    data: { seriesPosition: 1 },
                }),
            ).rejects.toThrow()
        })
    })
}
