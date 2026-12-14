// In-memory ArtistRepository (#279), for tests. Held to the same contract as
// the Prisma adapter by `test/kinds/artists/repository-contract.ts`.
//
// Like the other kinds' in-memory adapters it keeps no reviews (an artist
// reads as unrated here). Albums are linked from outside (`linkAlbum`), as
// the Prisma adapter's are made by the album; deleting an artist drops its
// links, as the database's cascade does.

import type { Clock } from '../../domain/catalog-repository'
import { createMemoryCatalogRepository, matchesSearch } from '../memory-support'
import {
    ARTIST_SPOTIFY_ID_TAKEN,
    type Artist,
    type ArtistAlbum,
    type ArtistDraft,
    type ArtistFilter,
    type ArtistPatch,
    type ArtistRepository,
    byName,
    byTitle,
} from './domain'

type StoredArtist = Omit<Artist, 'albums' | 'rating' | 'review' | 'ratedAt'>

export interface MemoryArtistRepository extends ArtistRepository {
    /** Record that `album` credits this artist. */
    linkAlbum(artistId: number, album: ArtistAlbum): void
}

export function createMemoryArtistRepository(
    clock: Clock = () => new Date(),
): MemoryArtistRepository {
    const rows = createMemoryCatalogRepository<
        StoredArtist,
        ArtistDraft,
        ArtistPatch,
        ArtistFilter
    >(
        {
            entity: 'Artist',
            unique: ['spotifyId'],
            conflict: ARTIST_SPOTIFY_ID_TAKEN,
            matches: (artist, filter) =>
                matchesSearch(filter.search, artist.name, artist.bio),
            compare: byName,
        },
        clock,
    )
    const links = new Map<number, ArtistAlbum[]>()
    const view = (artist: StoredArtist): Artist => ({
        ...artist,
        rating: null,
        review: null,
        ratedAt: null,
        albums: [...(links.get(artist.id) ?? [])].sort(byTitle),
    })

    return {
        list: async (filter, page) => (await rows.list(filter, page)).map(view),
        count: (filter) => rows.count(filter),
        get: async (id) => view(await rows.get(id)),
        create: async (draft) => view(await rows.create(draft)),
        update: async (id, patch) => view(await rows.update(id, patch)),
        async delete(id) {
            const deleted = view(await rows.delete(id))
            links.delete(id)
            return deleted
        },
        linkAlbum(artistId, album) {
            links.set(artistId, [...(links.get(artistId) ?? []), { ...album }])
        },
    }
}
