// In-memory AlbumRepository (#279): what the tool and route tests run
// against, so they need no database. `test/kinds/albums/repository-contract.ts`
// holds it and the Prisma adapter to the same contract.

import type { Clock, Page } from '../../domain/catalog-repository'
import {
    ConflictError,
    NotFoundError,
    ValidationError,
} from '../../domain/errors'
import {
    ALBUM_ID_TAKEN,
    type Album,
    type AlbumDraft,
    type AlbumFilter,
    type AlbumPatch,
    type AlbumRepository,
    type ArtistSummary,
} from './domain'

type StoredAlbum = Omit<Album, 'artists'> & { artistIds: number[] }

export interface MemoryAlbumRepository extends AlbumRepository {
    /** Make an artist known, so albums can credit it. Returns its id. */
    addArtist(name: string): number
}

export function createMemoryAlbumRepository(
    clock: Clock = () => new Date(),
): MemoryAlbumRepository {
    const albums = new Map<number, StoredAlbum>()
    const artists = new Map<number, ArtistSummary>()
    let nextAlbumId = 1
    let nextArtistId = 1

    const view = ({ artistIds, tracks, ...rest }: StoredAlbum): Album => ({
        ...rest,
        tracks: tracks.map((t) => ({ ...t })),
        artists: artistIds
            .map((id) => artists.get(id))
            .filter((a): a is ArtistSummary => a !== undefined)
            .sort((a, b) => a.id - b.id)
            .map((a) => ({ ...a })),
    })

    const find = (id: number): StoredAlbum => {
        const album = albums.get(id)
        if (!album) throw new NotFoundError('Album', id)
        return album
    }

    const checkArtists = (ids: number[]) => {
        const missing = [...new Set(ids)].filter((id) => !artists.has(id))
        if (missing.length > 0) {
            throw new ValidationError(
                `Invalid artistIds: no artist with id ${missing.join(', ')}`,
            )
        }
    }

    /** Spotify id, UPC and MusicBrainz id are each unique. */
    const checkUnique = (
        change: Partial<Pick<Album, 'spotifyId' | 'upc' | 'musicbrainzId'>>,
        selfId?: number,
    ) => {
        for (const field of ['spotifyId', 'upc', 'musicbrainzId'] as const) {
            const value = change[field]
            if (value === null || value === undefined) continue
            for (const other of albums.values()) {
                if (other[field] === value && other.id !== selfId) {
                    throw new ConflictError(ALBUM_ID_TAKEN)
                }
            }
        }
    }

    const matches = (album: StoredAlbum, filter: AlbumFilter): boolean => {
        if (
            filter.artistId !== undefined &&
            !album.artistIds.includes(filter.artistId)
        )
            return false
        if (
            filter.albumType !== undefined &&
            album.albumType !== filter.albumType
        )
            return false
        if (filter.status !== undefined && album.status !== filter.status)
            return false
        if (
            filter.minRating !== undefined &&
            (album.rating === null || album.rating < filter.minRating)
        )
            return false
        if (filter.search) {
            const needle = filter.search.toLowerCase()
            const hay = [album.title, album.description ?? '']
            if (!hay.some((text) => text.toLowerCase().includes(needle)))
                return false
        }
        return true
    }

    const unique = (ids: number[]) => [...new Set(ids)]
    const sortTracks = (tracks: Album['tracks']) =>
        [...tracks]
            .sort((a, b) => a.disc - b.disc || a.position - b.position)
            .map((t) => ({ ...t }))

    return {
        addArtist(name) {
            const id = nextArtistId++
            artists.set(id, { id, name })
            return id
        },

        async list(filter: AlbumFilter, page: Page) {
            return [...albums.values()]
                .filter((a) => matches(a, filter))
                .sort(
                    (a, b) =>
                        b.createdAt.getTime() - a.createdAt.getTime() ||
                        b.id - a.id,
                )
                .slice(page.offset, page.offset + page.limit)
                .map(view)
        },

        async count(filter: AlbumFilter) {
            return [...albums.values()].filter((a) => matches(a, filter)).length
        },

        async get(id) {
            return view(find(id))
        },

        async create(draft: AlbumDraft) {
            checkArtists(draft.artistIds)
            checkUnique(draft)
            const now = clock()
            const id = nextAlbumId++
            const { artistIds, ...fields } = draft
            const stored: StoredAlbum = {
                id,
                ...fields,
                tracks: sortTracks(fields.tracks),
                createdAt: now,
                updatedAt: now,
                artistIds: unique(artistIds),
            }
            albums.set(id, stored)
            return view(stored)
        },

        async update(id, patch: AlbumPatch) {
            const current = find(id)
            if (patch.artistIds) checkArtists(patch.artistIds)
            checkUnique(patch, id)
            const { artistIds, ...fields } = patch
            const next: StoredAlbum = {
                ...current,
                ...fields,
                tracks: sortTracks(fields.tracks ?? current.tracks),
                artistIds: artistIds ? unique(artistIds) : current.artistIds,
                updatedAt: clock(),
            }
            albums.set(id, next)
            return view(next)
        },

        async delete(id) {
            const current = find(id)
            albums.delete(id)
            return view(current)
        },
    }
}
