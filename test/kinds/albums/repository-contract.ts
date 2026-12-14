import { randomUUID } from 'node:crypto'
import { beforeEach, describe, expect, it } from 'vitest'
import { normalizeBarcode } from '../../../src/domain/barcode'
import {
    ConflictError,
    NotFoundError,
    ValidationError,
} from '../../../src/domain/errors'
import type { Rating } from '../../../src/domain/rating'
import {
    ALBUM_ID_TAKEN,
    type AlbumDraft,
    type AlbumRepository,
    type AlbumTrack,
} from '../../../src/kinds/albums/domain'

/**
 * What every AlbumRepository must do (#279). Run against the in-memory adapter
 * in the unit suite and against Postgres in the db-integration job, so the
 * adapter the tests use can't quietly behave differently from production.
 */
export interface AlbumContractFixture {
    repo: AlbumRepository
    /** Create an artist the repository can credit. */
    addArtist(name: string): Promise<number>
    /** A string unique to this test, put in every title. */
    tag: string
    /** An id that no album has. */
    missingId: number
}

const rating = (n: number) => n as Rating

/** A valid album with every optional field empty. */
const blankAlbum = (tag: string): AlbumDraft => ({
    title: `${tag} Blue Lines`,
    description: null,
    albumType: 'ALBUM',
    spotifyId: null,
    upc: null,
    musicbrainzId: null,
    coverUrl: null,
    releasedAt: null,
    status: 'NOT_STARTED',
    rating: null,
    ratedAt: null,
    review: null,
    artistIds: [],
    tracks: [],
})

/** A valid 12-digit UPC, different every call (the database outlives a run). */
const upcFor = () => {
    const body = String(Date.now() * 10 + (spotifySeq++ % 10)).slice(-11)
    for (let check = 0; check <= 9; check++) {
        const upc = normalizeBarcode(`${body}${check}`)
        if (upc) return upc
    }
    throw new Error('unreachable: one check digit fits')
}

const track = (disc: number, position: number, title: string): AlbumTrack => ({
    disc,
    position,
    number: String(position),
    title,
    lengthMs: 200_000 + position,
    isrc: null,
})

/** A Spotify-shaped id (22 base-62 characters) unique to the test. */
let spotifySeq = 0
const spotifyIdFor = (tag: string) => {
    const seed = `${tag}${++spotifySeq}`.replace(/[^0-9A-Za-z]/g, '')
    return seed.padEnd(22, 'x').slice(-22)
}

export function albumRepositoryContract(
    name: string,
    setup: () => Promise<AlbumContractFixture>,
): void {
    describe(`AlbumRepository contract: ${name}`, () => {
        let f: AlbumContractFixture

        beforeEach(async () => {
            f = await setup()
        })

        it('creates an album and reads it back, with its artists', async () => {
            const massive = await f.addArtist(`${f.tag} Massive Attack`)
            const tricky = await f.addArtist(`${f.tag} Tricky`)
            const spotifyId = spotifyIdFor(f.tag)
            const created = await f.repo.create({
                ...blankAlbum(f.tag),
                description: 'Bristol, 1991',
                albumType: 'ALBUM',
                spotifyId,
                coverUrl: 'https://example.com/blue-lines.jpg',
                releasedAt: new Date('1991-04-08T00:00:00.000Z'),
                status: 'COMPLETED',
                rating: rating(9),
                ratedAt: new Date('2026-12-01T00:00:00.000Z'),
                review: 'Still sounds new.',
                artistIds: [tricky, massive],
            })

            expect(created).toMatchObject({
                title: `${f.tag} Blue Lines`,
                description: 'Bristol, 1991',
                albumType: 'ALBUM',
                spotifyId,
                coverUrl: 'https://example.com/blue-lines.jpg',
                status: 'COMPLETED',
                rating: 9,
                review: 'Still sounds new.',
            })
            expect(created.releasedAt?.toISOString()).toBe(
                '1991-04-08T00:00:00.000Z',
            )
            // Artists in id order, as both adapters list them.
            expect(created.artists).toEqual([
                { id: massive, name: `${f.tag} Massive Attack` },
                { id: tricky, name: `${f.tag} Tricky` },
            ])
            expect(await f.repo.get(created.id)).toEqual(created)
        })

        it('reports a missing album as NotFoundError on get, update and delete', async () => {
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

        it('rejects a second album with the same Spotify id as a ConflictError', async () => {
            const spotifyId = spotifyIdFor(f.tag)
            await f.repo.create({ ...blankAlbum(f.tag), spotifyId })
            const second = f.repo.create({
                ...blankAlbum(f.tag),
                title: `${f.tag} Mezzanine`,
                spotifyId,
            })
            await expect(second).rejects.toBeInstanceOf(ConflictError)
            await expect(second).rejects.toThrow(ALBUM_ID_TAKEN)
        })

        it('rejects a second album with the same UPC or MusicBrainz id as a ConflictError', async () => {
            const upc = upcFor()
            const musicbrainzId = randomUUID()
            const first = await f.repo.create({
                ...blankAlbum(f.tag),
                upc,
                musicbrainzId,
            })
            expect(first).toMatchObject({ upc, musicbrainzId })
            await expect(
                f.repo.create({ ...blankAlbum(f.tag), upc }),
            ).rejects.toThrow(ALBUM_ID_TAKEN)
            await expect(
                f.repo.create({ ...blankAlbum(f.tag), musicbrainzId }),
            ).rejects.toThrow(ALBUM_ID_TAKEN)
            const other = await f.repo.create(blankAlbum(f.tag))
            await expect(
                f.repo.update(other.id, { upc }),
            ).rejects.toBeInstanceOf(ConflictError)
            // An album may keep its own.
            await expect(
                f.repo.update(first.id, { upc, musicbrainzId }),
            ).resolves.toMatchObject({ upc, musicbrainzId })
        })

        it('stores tracks in disc then position order and replaces them whole', async () => {
            const created = await f.repo.create({
                ...blankAlbum(f.tag),
                tracks: [
                    track(2, 1, 'Side two'),
                    track(1, 2, 'Second'),
                    track(1, 1, 'First'),
                ],
            })
            expect(created.tracks.map((t) => t.title)).toEqual([
                'First',
                'Second',
                'Side two',
            ])
            expect(created.tracks[0]).toEqual(track(1, 1, 'First'))

            // A patch without tracks leaves them alone.
            const renamed = await f.repo.update(created.id, {
                title: `${f.tag} Renamed`,
            })
            expect(renamed.tracks).toHaveLength(3)

            const replaced = await f.repo.update(created.id, {
                tracks: [{ ...track(1, 1, 'Only'), isrc: 'GBSTK0700001' }],
            })
            expect(replaced.tracks).toEqual([
                { ...track(1, 1, 'Only'), isrc: 'GBSTK0700001' },
            ])
            const cleared = await f.repo.update(created.id, { tracks: [] })
            expect(cleared.tracks).toEqual([])
            expect(await f.repo.get(created.id)).toEqual(cleared)
        })

        it('rejects an unknown artist as a ValidationError', async () => {
            await expect(
                f.repo.create({
                    ...blankAlbum(f.tag),
                    artistIds: [f.missingId],
                }),
            ).rejects.toBeInstanceOf(ValidationError)
        })

        it('updates only the fields in the patch, and replaces the artist set', async () => {
            const first = await f.addArtist(`${f.tag} Portishead`)
            const second = await f.addArtist(`${f.tag} Beth Gibbons`)
            const created = await f.repo.create({
                ...blankAlbum(f.tag),
                description: 'Kept',
                spotifyId: spotifyIdFor(f.tag),
                coverUrl: 'https://example.com/dummy.jpg',
                artistIds: [first],
            })

            const updated = await f.repo.update(created.id, {
                title: `${f.tag} Dummy`,
                albumType: 'EP',
                spotifyId: null,
                coverUrl: null,
                artistIds: [second],
            })

            expect(updated).toMatchObject({
                title: `${f.tag} Dummy`,
                description: 'Kept',
                albumType: 'EP',
                spotifyId: null,
                coverUrl: null,
                status: 'NOT_STARTED',
            })
            expect(updated.artists.map((a) => a.id)).toEqual([second])
            expect(await f.repo.get(created.id)).toEqual(updated)
        })

        it('keeps the artists when a patch does not name them', async () => {
            const artist = await f.addArtist(`${f.tag} Burial`)
            const created = await f.repo.create({
                ...blankAlbum(f.tag),
                artistIds: [artist],
            })
            const updated = await f.repo.update(created.id, {
                status: 'IN_PROGRESS',
            })
            expect(updated.artists.map((a) => a.id)).toEqual([artist])
            expect(updated.status).toBe('IN_PROGRESS')
        })

        it('rates through its fields, and a cleared rating reads as none', async () => {
            const created = await f.repo.create({
                ...blankAlbum(f.tag),
                rating: rating(7),
                ratedAt: new Date('2026-12-01T00:00:00.000Z'),
            })
            expect(created.rating).toBe(7)
            const cleared = await f.repo.update(created.id, {
                rating: null,
                ratedAt: null,
            })
            expect(cleared.rating).toBeNull()
        })

        it('deletes an album and returns what it was', async () => {
            const created = await f.repo.create(blankAlbum(f.tag))
            const deleted = await f.repo.delete(created.id)
            expect(deleted.id).toBe(created.id)
            await expect(f.repo.get(created.id)).rejects.toBeInstanceOf(
                NotFoundError,
            )
        })

        it('filters by artist, type, status, minimum rating and search, newest first', async () => {
            const artist = await f.addArtist(`${f.tag} Björk`)
            const debut = await f.repo.create({
                ...blankAlbum(f.tag),
                title: `${f.tag} Debut`,
                artistIds: [artist],
                status: 'COMPLETED',
                rating: rating(8),
                ratedAt: new Date(),
            })
            const single = await f.repo.create({
                ...blankAlbum(f.tag),
                title: `${f.tag} Army of Me`,
                albumType: 'SINGLE',
                artistIds: [artist],
            })
            const other = await f.repo.create({
                ...blankAlbum(f.tag),
                title: `${f.tag} Homogenic`,
                description: 'strings and beats',
            })
            const ids = async (filter: object) =>
                (
                    await f.repo.list(
                        { search: f.tag, ...filter },
                        { limit: 50, offset: 0 },
                    )
                ).map((a) => a.id)

            expect(await ids({})).toEqual([other.id, single.id, debut.id])
            expect(await ids({ artistId: artist })).toEqual([
                single.id,
                debut.id,
            ])
            expect(await ids({ albumType: 'SINGLE' })).toEqual([single.id])
            expect(await ids({ status: 'COMPLETED' })).toEqual([debut.id])
            expect(await ids({ minRating: 8 })).toEqual([debut.id])
            const search = await f.repo.list(
                { search: 'strings and' },
                { limit: 50, offset: 0 },
            )
            expect(search.map((a) => a.id)).toContain(other.id)
            expect(await f.repo.count({ search: f.tag })).toBe(3)
            expect(
                await f.repo.count({ search: f.tag, artistId: artist }),
            ).toBe(2)
        })

        it('pages through results', async () => {
            for (const n of [1, 2, 3]) {
                await f.repo.create({
                    ...blankAlbum(f.tag),
                    title: `${f.tag} Volume ${n}`,
                })
            }
            const page = await f.repo.list(
                { search: f.tag },
                { limit: 2, offset: 1 },
            )
            expect(page.map((a) => a.title)).toEqual([
                `${f.tag} Volume 2`,
                `${f.tag} Volume 1`,
            ])
        })
    })
}
