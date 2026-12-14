// The Album kind, as the registry receives it (#279). A music release, rated
// and reviewed like a book; its tools, routes, audit entries and reviews
// (`/api/albums/{id}/reviews`) come from the factory.
//
// An album names its artists (`artistIds`), so the link is written here and
// read from both sides; see `src/kinds/artists/`.
//
// `get` publishes the track list (#284); lists leave it out. The tracks are
// fetched from MusicBrainz when an album's MusicBrainz id is set: see
// `./details.ts`, wired in `src/composition.ts`.

import { parseItemStatus } from '../../domain/item-status'
import { parseDate } from '../input'
import { defineResourceKind, type KindInput } from '../resource-kind'
import {
    AlbumFilterInput,
    AlbumSchema,
    AlbumWithTracksSchema,
    CreateAlbumInput,
    UpdateAlbumInput,
} from './definition'
import {
    type Album,
    type AlbumChanges,
    type AlbumFilter,
    albumType,
    draftAlbum,
    type NewAlbum,
    patchAlbum,
} from './domain'
import { createMemoryAlbumRepository } from './memory-repository'
import {
    ALBUM_MODEL,
    ALBUM_TRACK_MODEL,
    albumReviewTargets,
    createPrismaAlbumRepository,
} from './prisma-repository'

/** As published: dates as ISO strings, absent optional fields omitted. */
export function toAlbumResource(album: Album) {
    return {
        id: album.id,
        title: album.title,
        ...(album.description !== null && { description: album.description }),
        albumType: album.albumType,
        ...(album.spotifyId !== null && { spotifyId: album.spotifyId }),
        ...(album.upc !== null && { upc: album.upc }),
        ...(album.musicbrainzId !== null && {
            musicbrainzId: album.musicbrainzId,
        }),
        ...(album.coverUrl !== null && { coverUrl: album.coverUrl }),
        ...(album.releasedAt !== null && {
            releasedAt: album.releasedAt.toISOString(),
        }),
        status: album.status,
        rating: album.rating,
        review: album.review,
        ratedAt: album.ratedAt?.toISOString() ?? null,
        artists: album.artists.map(({ id, name }) => ({ id, name })),
        createdAt: album.createdAt.toISOString(),
        updatedAt: album.updatedAt.toISOString(),
    }
}

/** The resource plus its track list, for `get`. */
function toAlbumWithTracks(album: Album) {
    return {
        ...toAlbumResource(album),
        tracks: album.tracks.map((t) => ({
            disc: t.disc,
            position: t.position,
            number: t.number,
            title: t.title,
            lengthMs: t.lengthMs,
            isrc: t.isrc,
        })),
    }
}

/** Turn loose input into the domain's terms. Only present fields are copied. */
function changesFrom(input: KindInput): AlbumChanges {
    const changes: AlbumChanges = {}
    for (const field of [
        'title',
        'description',
        'albumType',
        'spotifyId',
        'upc',
        'musicbrainzId',
        'coverUrl',
        'review',
    ] as const) {
        if (input[field] !== undefined) {
            changes[field] = input[field] as string
        }
    }
    const releasedAt = parseDate(
        'releasedAt',
        input.releasedAt as string | null | undefined,
    )
    if (releasedAt !== undefined) changes.releasedAt = releasedAt
    const status = parseItemStatus(input.status as string | undefined)
    if (status !== undefined) changes.status = status
    if (input.rating !== undefined) {
        changes.rating = input.rating as number | null
    }
    if (input.artistIds !== undefined) {
        changes.artistIds = input.artistIds as number[]
    }
    return changes
}

export const albums = defineResourceKind({
    name: 'album',
    plural: 'albums',
    label: 'Album',
    labelPlural: 'Albums',
    schemas: {
        resource: AlbumSchema,
        detail: AlbumWithTracksSchema,
        create: CreateAlbumInput,
        update: UpdateAlbumInput,
        filter: AlbumFilterInput,
    },
    http: { idDescription: 'Album ID' },
    toolDescriptions: {
        create: 'Create an album, EP or single, crediting artists by id (artistIds) (admin only)',
        get: 'Get an album by ID with its artists, track list, rating and review (public)',
        list: 'List albums, optionally by artist, type, status, rating or search (public)',
        update: "Update an album's details or its artists (admin only)",
        delete: 'Delete an album. Its artists stay; its reviews go (admin only)',
    },
    draft: (input, now) => {
        const changes = changesFrom(input)
        return draftAlbum(
            { ...changes, title: changes.title ?? '' } as NewAlbum,
            now,
        )
    },
    patch: (input, now) => patchAlbum(changesFrom(input), now),
    filter: (input): AlbumFilter => ({
        artistId: input.artistId as number | undefined,
        albumType:
            input.albumType === undefined
                ? undefined
                : albumType(input.albumType as string),
        minRating: input.minRating as number | undefined,
        search: (input.search as string | undefined) || undefined,
        status: parseItemStatus(input.status as string | undefined),
    }),
    toResource: toAlbumResource,
    toDetail: toAlbumWithTracks,
    detailInLists: false,
    repositories: {
        production: () => createPrismaAlbumRepository(),
        memory: (clock) => createMemoryAlbumRepository(clock),
        reviewTargets: albumReviewTargets,
    },
    prismaModels: [ALBUM_MODEL, ALBUM_TRACK_MODEL],
})
