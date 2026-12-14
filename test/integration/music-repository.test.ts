import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { initPrisma, prisma } from '../../src/db'
import { systemClock } from '../../src/domain/catalog-repository'
import { ValidationError } from '../../src/domain/errors'
import { draftAlbum } from '../../src/kinds/albums/domain'
import { createPrismaAlbumRepository } from '../../src/kinds/albums/prisma-repository'
import { draftArtist } from '../../src/kinds/artists/domain'
import { createPrismaArtistRepository } from '../../src/kinds/artists/prisma-repository'
import { kinds } from '../../src/kinds/index'
import { createReviewOperations } from '../../src/reviews/operations'
import { createPrismaReviewRepository } from '../../src/reviews/prisma-repository'
import { albumRepositoryContract } from '../kinds/albums/repository-contract'
import { artistRepositoryContract } from '../kinds/artists/repository-contract'
import { removeTaggedCatalogRows } from './helpers/catalog-cleanup'

// Albums and artists against real Postgres (#279), in the db-integration
// job: both repository contracts, plus what only Postgres shows: reviews
// through the review tools, an author's id refused as an artist, and what
// deleting one side leaves of the other.
const RUN_DB_TESTS = process.env.RUN_DB_INTEGRATION === 'true'

if (!RUN_DB_TESTS) {
    describe('Album and Artist repositories: Prisma', () => {
        it.skip('skipped - requires RUN_DB_INTEGRATION=true', () => {})
    })
} else {
    const runTag = `music-${randomUUID().slice(0, 8)}`
    let seq = 0
    const tag = () => `${runTag}-t${++seq}-`
    const now = () => new Date()

    const artistRepo = () => createPrismaArtistRepository()
    const albumRepo = () => createPrismaAlbumRepository()
    const addArtist = async (name: string) =>
        (await artistRepo().create(draftArtist({ name }))).id
    const addAlbum = async (title: string, artistIds: number[] = []) =>
        (await albumRepo().create(draftAlbum({ title, artistIds }, now()))).id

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

    albumRepositoryContract('Prisma', async () => ({
        repo: albumRepo(),
        addArtist,
        tag: tag(),
        missingId: 2_000_000_000,
    }))

    artistRepositoryContract('Prisma', async () => ({
        repo: artistRepo(),
        creditOnAlbum: (artistId, title) => addAlbum(title, [artistId]),
        tag: tag(),
        missingId: 2_000_000_000,
    }))

    describe('Music in Postgres', () => {
        it('refuses an author as an album artist', async () => {
            const t = tag()
            const author: any = await ops('author').create({
                name: `${t} Ursula K. Le Guin`,
            })
            await expect(
                albumRepo().create(
                    draftAlbum(
                        { title: `${t} Not music`, artistIds: [author.id] },
                        now(),
                    ),
                ),
            ).rejects.toBeInstanceOf(ValidationError)
        })

        it("shows an album's newest review, given through the review tools", async () => {
            const t = tag()
            const album: any = await ops('album').create({
                title: `${t} Selected Ambient Works`,
            })
            const before = album.updatedAt
            await reviews().add('album', album.id, {
                rating: 9,
                body: 'Headphones, late.',
            })
            const after: any = await ops('album').get(album.id)
            expect(after).toMatchObject({
                rating: 9,
                review: 'Headphones, late.',
            })
            expect(after.updatedAt >= before).toBe(true)
        })

        it("shows an artist's newest review, and its reviews go with it", async () => {
            const t = tag()
            const artist: any = await ops('artist').create({
                name: `${t} Aphex Twin`,
            })
            await reviews().add('artist', artist.id, { rating: 6 })
            await reviews().add('artist', artist.id, {
                rating: 9,
                body: 'Grew on me.',
            })
            expect(await ops('artist').get(artist.id)).toMatchObject({
                rating: 9,
                review: 'Grew on me.',
            })

            await ops('artist').remove(artist.id)
            expect(
                await prisma.review.count({
                    where: { creatorId: artist.id },
                }),
            ).toBe(0)
        })

        it('keeps the album when its artist is deleted, and the artist when the album is', async () => {
            const t = tag()
            const keep = await addArtist(`${t} Portishead`)
            const gone = await addArtist(`${t} Tricky`)
            const album = await addAlbum(`${t} Dummy`, [keep, gone])

            await artistRepo().delete(gone)
            expect(
                (await albumRepo().get(album)).artists.map((a) => a.id),
            ).toEqual([keep])

            await albumRepo().delete(album)
            expect((await artistRepo().get(keep)).albums).toEqual([])
        })

        it('keeps an album out of the old shape and out of series', async () => {
            const t = tag()
            const album = await addAlbum(`${t} Homogenic`)
            const row = await prisma.album.findUniqueOrThrow({
                where: { id: album },
                select: { workId: true, kind: true },
            })
            expect(row.kind).toBe('ALBUM')
            const work = await prisma.work.findUniqueOrThrow({
                where: { id: row.workId },
                select: { kind: true, seriesId: true },
            })
            expect(work).toEqual({ kind: 'ALBUM', seriesId: null })
            // A series can't be of albums.
            await expect(
                ops('series').create({ kind: 'album', title: `${t} Nope` }),
            ).rejects.toBeInstanceOf(ValidationError)
        })
    })
}
