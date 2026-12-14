import { beforeEach, describe, expect, it } from 'vitest'
import { ConflictError, NotFoundError } from '../../../src/domain/errors'
import {
    ARTIST_SPOTIFY_ID_TAKEN,
    type ArtistDraft,
    type ArtistRepository,
} from '../../../src/kinds/artists/domain'

/**
 * What every ArtistRepository must do (#279). Run against the in-memory
 * adapter in the unit suite and against Postgres in the db-integration job.
 */
export interface ArtistContractFixture {
    repo: ArtistRepository
    /** Make an album credit the artist, titled `title`. Returns its id. */
    creditOnAlbum(artistId: number, title: string): Promise<number>
    /** A string unique to this test, put in every name. */
    tag: string
    /** An id that no artist has. */
    missingId: number
}

const blankArtist = (tag: string, name = 'Massive Attack'): ArtistDraft => ({
    name: `${tag} ${name}`,
    bio: null,
    website: null,
    imageUrl: null,
    spotifyId: null,
})

let spotifySeq = 0
const spotifyIdFor = (tag: string) => {
    const seed = `${tag}${++spotifySeq}`.replace(/[^0-9A-Za-z]/g, '')
    return seed.padEnd(22, 'y').slice(-22)
}

export function artistRepositoryContract(
    name: string,
    setup: () => Promise<ArtistContractFixture>,
): void {
    describe(`ArtistRepository contract: ${name}`, () => {
        let f: ArtistContractFixture

        beforeEach(async () => {
            f = await setup()
        })

        it('creates an artist and reads it back, unrated and with no albums', async () => {
            const spotifyId = spotifyIdFor(f.tag)
            const created = await f.repo.create({
                ...blankArtist(f.tag),
                bio: 'Bristol',
                website: 'https://massiveattack.co.uk',
                imageUrl: 'https://example.com/massive.jpg',
                spotifyId,
            })
            expect(created).toMatchObject({
                name: `${f.tag} Massive Attack`,
                bio: 'Bristol',
                website: 'https://massiveattack.co.uk',
                imageUrl: 'https://example.com/massive.jpg',
                spotifyId,
                rating: null,
                review: null,
                ratedAt: null,
                albums: [],
            })
            expect(await f.repo.get(created.id)).toEqual(created)
        })

        it('lists the albums crediting the artist, by title', async () => {
            const artist = await f.repo.create(blankArtist(f.tag))
            const later = await f.creditOnAlbum(artist.id, `${f.tag} Mezzanine`)
            const earlier = await f.creditOnAlbum(
                artist.id,
                `${f.tag} Blue Lines`,
            )
            expect((await f.repo.get(artist.id)).albums).toEqual([
                { id: earlier, title: `${f.tag} Blue Lines` },
                { id: later, title: `${f.tag} Mezzanine` },
            ])
        })

        it('reports a missing artist as NotFoundError on get, update and delete', async () => {
            await expect(f.repo.get(f.missingId)).rejects.toBeInstanceOf(
                NotFoundError,
            )
            await expect(
                f.repo.update(f.missingId, { name: 'x' }),
            ).rejects.toBeInstanceOf(NotFoundError)
            await expect(f.repo.delete(f.missingId)).rejects.toBeInstanceOf(
                NotFoundError,
            )
        })

        it('rejects a second artist with the same Spotify id as a ConflictError', async () => {
            const spotifyId = spotifyIdFor(f.tag)
            await f.repo.create({ ...blankArtist(f.tag), spotifyId })
            const second = f.repo.create({
                ...blankArtist(f.tag, 'Tricky'),
                spotifyId,
            })
            await expect(second).rejects.toBeInstanceOf(ConflictError)
            await expect(second).rejects.toThrow(ARTIST_SPOTIFY_ID_TAKEN)
        })

        it('updates only the fields in the patch, and null clears', async () => {
            const created = await f.repo.create({
                ...blankArtist(f.tag),
                bio: 'Kept',
                website: 'https://example.com',
            })
            const updated = await f.repo.update(created.id, {
                name: `${f.tag} Massive Attack (band)`,
                website: null,
            })
            expect(updated).toMatchObject({
                name: `${f.tag} Massive Attack (band)`,
                bio: 'Kept',
                website: null,
            })
            expect(await f.repo.get(created.id)).toEqual(updated)
        })

        it('deletes an artist and returns what it was', async () => {
            const created = await f.repo.create(blankArtist(f.tag))
            expect((await f.repo.delete(created.id)).id).toBe(created.id)
            await expect(f.repo.get(created.id)).rejects.toBeInstanceOf(
                NotFoundError,
            )
        })

        it('lists by name, searches name and bio, counts and pages', async () => {
            const c = await f.repo.create(blankArtist(f.tag, 'Cocteau Twins'))
            const a = await f.repo.create({
                ...blankArtist(f.tag, 'Aphex Twin'),
                bio: 'Cornwall',
            })
            const b = await f.repo.create(blankArtist(f.tag, 'Burial'))
            const page = { limit: 50, offset: 0 }

            const listed = await f.repo.list({ search: f.tag }, page)
            expect(listed.map((x) => x.id)).toEqual([a.id, b.id, c.id])
            expect(await f.repo.count({ search: f.tag })).toBe(3)
            expect(
                (
                    await f.repo.list(
                        { search: f.tag },
                        { limit: 1, offset: 1 },
                    )
                ).map((x) => x.id),
            ).toEqual([b.id])
            const byBio = await f.repo.list({ search: 'cornwall' }, page)
            expect(byBio.map((x) => x.id)).toContain(a.id)
        })
    })
}
