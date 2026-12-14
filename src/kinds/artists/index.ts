// The Artist kind, as the registry receives it (#279). An artist is reviewed
// through the review tools (`/api/artists/{id}/reviews`), as a series is; its
// tools, routes, audit entries and reviews come from the factory.

import { defineResourceKind, type KindInput } from '../resource-kind'
import {
    ArtistFilterInput,
    ArtistSchema,
    CreateArtistInput,
    UpdateArtistInput,
} from './definition'
import {
    type Artist,
    type ArtistChanges,
    draftArtist,
    patchArtist,
} from './domain'
import { createMemoryArtistRepository } from './memory-repository'
import {
    artistReviewTargets,
    createPrismaArtistRepository,
} from './prisma-repository'

/** Turn loose input into the domain's terms. Only present fields are copied. */
function changesFrom(input: KindInput): ArtistChanges {
    const changes: ArtistChanges = {}
    for (const field of [
        'name',
        'bio',
        'website',
        'imageUrl',
        'spotifyId',
    ] as const) {
        if (input[field] !== undefined) {
            changes[field] = input[field] as string
        }
    }
    return changes
}

/** As published: dates as ISO strings, absent optional fields omitted. */
function toArtistResource(artist: Artist) {
    return {
        id: artist.id,
        name: artist.name,
        ...(artist.bio !== null && { bio: artist.bio }),
        ...(artist.website !== null && { website: artist.website }),
        ...(artist.imageUrl !== null && { imageUrl: artist.imageUrl }),
        ...(artist.spotifyId !== null && { spotifyId: artist.spotifyId }),
        rating: artist.rating,
        review: artist.review,
        ratedAt: artist.ratedAt?.toISOString() ?? null,
        albums: artist.albums.map(({ id, title }) => ({ id, title })),
        createdAt: artist.createdAt.toISOString(),
        updatedAt: artist.updatedAt.toISOString(),
    }
}

export const artists = defineResourceKind({
    name: 'artist',
    plural: 'artists',
    label: 'Artist',
    labelPlural: 'Artists',
    schemas: {
        resource: ArtistSchema,
        create: CreateArtistInput,
        update: UpdateArtistInput,
        filter: ArtistFilterInput,
    },
    http: { idDescription: 'Artist ID' },
    toolDescriptions: {
        create: 'Create an artist or band. Credit them on albums with the album tools (artistIds) (admin only)',
        get: 'Get an artist by ID with their albums, rating and review (public)',
        list: 'List artists by name, optionally searching (public)',
        update: "Update an artist's details (admin only)",
        delete: 'Delete an artist. Their albums stay, without them; their reviews go (admin only)',
    },
    draft: (input) => draftArtist(changesFrom(input)),
    patch: (input) => patchArtist(changesFrom(input)),
    filter: (input) => ({
        search: (input.search as string | undefined) || undefined,
    }),
    toResource: toArtistResource,
    repositories: {
        production: () => createPrismaArtistRepository(),
        memory: (clock) => createMemoryArtistRepository(clock),
        reviewTargets: artistReviewTargets,
    },
    prismaModels: [],
})
