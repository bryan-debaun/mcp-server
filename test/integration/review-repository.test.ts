import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { initPrisma, prisma } from '../../src/db'
import { systemClock } from '../../src/domain/catalog-repository'
import { kinds } from '../../src/kinds/index'
import { createReviewOperations } from '../../src/reviews/operations'
import { createPrismaReviewRepository } from '../../src/reviews/prisma-repository'
import {
    asSubject,
    reviewRepositoryContract,
} from '../reviews/review-repository-contract'
import { removeTaggedCatalogRows } from './helpers/catalog-cleanup'

// Reviews against real Postgres (#238), in the db-integration job: the
// repository contract, the exclusive-arc CHECK, and the latest review showing
// through each kind's own fields, old shape included.
const RUN_DB_TESTS = process.env.RUN_DB_INTEGRATION === 'true'
const MISSING = 2_000_000_000

if (!RUN_DB_TESTS) {
    describe('ReviewRepository: Prisma', () => {
        it.skip('skipped - requires RUN_DB_INTEGRATION=true', () => {})
    })
} else {
    const runTag = `reviews-${randomUUID().slice(0, 8)}`
    let seq = 0
    const tag = () => `${runTag}-${++seq}`

    const targets = new Map(
        kinds.map((kind) => [kind.name, kind.reviewTargets()]),
    )
    const repo = () => createPrismaReviewRepository(targets)
    const kind = (name: string) => kinds.find((k) => k.name === name)!
    const ops = (name: string) =>
        kind(name).createOperations(
            kind(name).productionRepository(),
            systemClock,
        )
    const reviews = () =>
        createReviewOperations(
            repo(),
            systemClock,
            kinds.map((k) => k.name),
        )
    const create = async (
        name: string,
        input: Record<string, unknown>,
    ): Promise<any> => ops(name).create(input)

    beforeAll(() => initPrisma())
    afterAll(() => removeTaggedCatalogRows(runTag))

    reviewRepositoryContract('Prisma', async () => {
        const book = await create('book', { title: `${tag()} Dune` })
        const author = await create('author', { name: `${tag()} Le Guin` })
        return {
            repo: repo(),
            subjects: [
                asSubject('book', book.id),
                asSubject('author', author.id),
            ],
            missing: asSubject('book', MISSING),
            missingReviewId: MISSING,
        }
    })

    /** The book's old-shape row, which must agree until #233. */
    const oldBook = (id: number) =>
        prisma.book.findUnique({
            where: { id },
            select: { rating: true, review: true, ratedAt: true },
        })

    describe('reviews and the kinds (#238)', () => {
        it("shows the newest rating and text through the kind's fields, both shapes", async () => {
            const book = await create('book', {
                title: `${tag()} Hyperion`,
                rating: 6,
            })
            const r = reviews()

            const reread = await r.add('book', book.id, {
                rating: 9,
                body: 'Better twice',
            })
            let shown: any = await ops('book').get(book.id)
            expect(shown).toMatchObject({
                rating: 9,
                review: 'Better twice',
                ratedAt: reread.reviewedAt,
            })
            expect(await oldBook(book.id)).toEqual({
                rating: 9,
                review: 'Better twice',
                ratedAt: new Date(reread.reviewedAt),
            })

            // A newer note with no rating keeps the last rating showing, with
            // the note as the text (#238).
            const note = await r.add('book', book.id, { body: 'Third pass' })
            shown = await ops('book').get(book.id)
            expect(shown).toMatchObject({
                rating: 9,
                review: 'Third pass',
                ratedAt: reread.reviewedAt,
            })
            expect(await oldBook(book.id)).toEqual({
                rating: 9,
                review: 'Third pass',
                ratedAt: new Date(reread.reviewedAt),
            })

            // Clearing the rating through the book clears it where it shows
            // from; the first read's rating then shows.
            shown = await ops('book').update(book.id, { rating: null })
            expect(shown).toMatchObject({ rating: 6, review: 'Third pass' })
            expect((await oldBook(book.id))?.rating).toBe(6)

            // Deleting the note uncovers the earlier text.
            await r.remove(note.id)
            shown = await ops('book').get(book.id)
            expect(shown).toMatchObject({ rating: 6, review: 'Better twice' })
            expect(await oldBook(book.id)).toMatchObject({
                rating: 6,
                review: 'Better twice',
            })

            // A backdated review doesn't displace the latest.
            await r.add('book', book.id, {
                rating: 2,
                reviewedAt: '2001-01-01T00:00:00Z',
            })
            expect((await ops('book').get(book.id)) as any).toMatchObject({
                rating: 6,
            })
            const listed = await r.list('book', book.id)
            // The re-read's rating was cleared above; its text remains.
            expect(listed.reviews.map((x) => [x.rating, x.body])).toEqual([
                [null, 'Better twice'],
                [6, null],
                [2, null],
            ])
        })

        it('clearing through the kind clears what shows, uncovering older ratings', async () => {
            const book = await create('book', {
                title: `${tag()} Solaris`,
                rating: 6,
                review: 'First read',
            })
            const later = await reviews().add('book', book.id, { rating: 8 })
            // Shown: the later rating, the first read's text.
            const cleared: any = await ops('book').update(book.id, {
                rating: null,
                review: null,
            })
            // The later review, left with nothing, is gone; the first read
            // keeps its rating, which shows again, and loses its text.
            expect(cleared).toMatchObject({ rating: 6, review: null })
            expect(await oldBook(book.id)).toMatchObject({
                rating: 6,
                review: null,
            })
            const left = await reviews().list('book', book.id)
            expect(left.reviews.map((x) => x.id)).not.toContain(later.id)
        })

        it("filters minRating on each work's newest rating only", async () => {
            const t = tag()
            const risen = await create('movie', {
                title: `${t} risen`,
                rating: 3,
            })
            const fallen = await create('movie', {
                title: `${t} fallen`,
                rating: 9,
            })
            await reviews().add('movie', risen.id, { rating: 9 })
            await reviews().add('movie', fallen.id, { rating: 3 })
            const page: any = await ops('movie').list({
                minRating: 8,
                search: t,
            })
            expect(page.movies.map((m: any) => m.id)).toEqual([risen.id])
        })

        it('reviews creators: authors by id, content creators by their old id', async () => {
            const creator = await create('content-creator', {
                name: `${tag()} channel`,
            })
            const added = await reviews().add('content-creator', creator.id, {
                rating: 7,
            })
            expect(added).toMatchObject({
                subject: 'content-creator',
                subjectId: creator.id,
            })
            const row = await prisma.review.findUnique({
                where: { id: added.id },
            })
            expect(row.workId).toBeNull()
            const filedUnder = await prisma.creator.findUnique({
                where: { id: row.creatorId },
                select: { legacyContentCreatorId: true },
            })
            expect(filedUnder.legacyContentCreatorId).toBe(creator.id)
            // Edited by review id, it still names the content creator.
            const edited = await reviews().update(added.id, {
                body: 'Prolific',
            })
            expect(edited).toMatchObject({
                subject: 'content-creator',
                subjectId: creator.id,
                rating: 7,
                body: 'Prolific',
            })
        })

        it('deleting the subject deletes its reviews', async () => {
            const game = await create('videogame', {
                title: `${tag()} Hades`,
                platform: 'PC',
            })
            const added = await reviews().add('videogame', game.id, {
                rating: 10,
            })
            await ops('videogame').remove(game.id)
            expect(
                await prisma.review.findUnique({ where: { id: added.id } }),
            ).toBeNull()
        })
    })

    describe('the Review table enforces its exclusive arc (ADR 0011)', () => {
        const insert = (workId: number | null, creatorId: number | null) =>
            prisma.$executeRaw`INSERT INTO "Review" ("workId", "creatorId", "rating", "updatedAt") VALUES (${workId}::int, ${creatorId}::int, 5, now())`

        it('refuses a review of both a work and a creator', async () => {
            const book = await create('book', { title: `${tag()} Arc` })
            const author = await create('author', { name: `${tag()} Arc` })
            const { workId } = await prisma.book.findUnique({
                where: { id: book.id },
                select: { workId: true },
            })
            await expect(insert(workId, author.id)).rejects.toThrow(
                /Review_one_subject_check/,
            )
        })

        it('refuses a review of nothing', async () => {
            await expect(insert(null, null)).rejects.toThrow(
                /Review_one_subject_check/,
            )
        })
    })
}
