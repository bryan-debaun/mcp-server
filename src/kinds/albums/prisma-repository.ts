// AlbumRepository backed by Prisma (#279). Prisma's types and error codes stay
// in this file: callers see domain types and domain errors only.
//
// An album is a Work of kind ALBUM with an `Album` detail row. The row was
// born after the expand migration, so it holds only the album's own fields
// (`oldShape: false`); the title, status and reviews live in the new shape
// only. Its artists are ARTIST contributions.

import { ValidationError } from '../../domain/errors'
import type { PrismaClientSource } from '../prisma-support'
import { sharedPrismaClient } from '../prisma-support'
import {
    createPrismaWorkRepository,
    workReviewTargets,
    workWhere,
} from '../prisma-works'
import {
    ALBUM_SPOTIFY_ID_TAKEN,
    type Album,
    type AlbumDraft,
    type AlbumFilter,
    type AlbumPatch,
    type AlbumRepository,
} from './domain'

/** The Prisma model this kind owns. */
export const ALBUM_MODEL = 'album'

/** Where the review adapter files an album's reviews. */
export const albumReviewTargets = () =>
    workReviewTargets(ALBUM_MODEL, 'Album', false)

const ARTIST = 'ARTIST'

/** The album's own columns, as far as `change` sets them. */
function albumColumns(change: Partial<AlbumDraft>): object {
    return {
        ...(change.albumType !== undefined && { albumType: change.albumType }),
        ...(change.spotifyId !== undefined && { spotifyId: change.spotifyId }),
        ...(change.coverUrl !== undefined && { coverUrl: change.coverUrl }),
    }
}

/**
 * Refuse ids that aren't artists. The contribution's key only says a creator
 * exists, so without this an author's id would pass as an artist.
 */
async function checkArtists(tx: any, ids: number[]): Promise<void> {
    const unique = [...new Set(ids)]
    if (unique.length === 0) return
    const found = await tx.creator.findMany({
        where: { id: { in: unique }, roles: { some: { role: ARTIST } } },
        select: { id: true },
    })
    const known = new Set(found.map((c: { id: number }) => c.id))
    const missing = unique.filter((id) => !known.has(id))
    if (missing.length > 0) {
        throw new ValidationError(
            `Invalid artistIds: no artist with id ${missing.join(', ')}`,
        )
    }
}

export function createPrismaAlbumRepository(
    client: PrismaClientSource = sharedPrismaClient,
): AlbumRepository {
    return createPrismaWorkRepository<
        Album,
        AlbumDraft,
        AlbumPatch,
        AlbumFilter
    >(
        {
            model: ALBUM_MODEL,
            kind: 'ALBUM',
            oldShape: false,
            releasedField: 'releasedAt',
            entity: 'Album',
            conflict: ALBUM_SPOTIFY_ID_TAKEN,
            missingReference: 'Invalid artistIds: an artist does not exist',
            workInclude: {
                contributions: {
                    where: { role: ARTIST },
                    orderBy: { creatorId: 'asc' },
                    include: { creator: { select: { id: true, name: true } } },
                },
            },
            toView: (row, work): Album => ({
                id: row.id,
                title: work.title,
                description: work.description,
                albumType: row.albumType,
                spotifyId: row.spotifyId ?? null,
                coverUrl: row.coverUrl ?? null,
                releasedAt: work.released,
                status: work.status,
                rating: work.rating,
                review: work.review,
                ratedAt: work.ratedAt,
                createdAt: work.createdAt,
                updatedAt: work.updatedAt,
                artists: row.work.contributions.map((c: any) => ({
                    id: c.creator.id,
                    name: c.creator.name,
                })),
            }),
            where: (filter: AlbumFilter) => ({
                ...(filter.albumType !== undefined && {
                    albumType: filter.albumType,
                }),
                work: {
                    ...workWhere(filter),
                    ...(filter.artistId !== undefined && {
                        contributions: {
                            some: { creatorId: filter.artistId, role: ARTIST },
                        },
                    }),
                },
            }),
            detailData: (change) => albumColumns(change),
            async writeRelations(tx, workId, { artistIds }, creating) {
                if (artistIds === undefined) return
                await checkArtists(tx, artistIds)
                if (!creating) {
                    await tx.contribution.deleteMany({
                        where: { workId, role: ARTIST },
                    })
                }
                await tx.contribution.createMany({
                    data: [...new Set<number>(artistIds)].map((creatorId) => ({
                        workId,
                        creatorId,
                        role: ARTIST,
                    })),
                })
            },
        },
        client,
    )
}
