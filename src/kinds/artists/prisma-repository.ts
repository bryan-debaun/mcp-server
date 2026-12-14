// ArtistRepository backed by Prisma (#279). Prisma's types and error codes
// stay in the adapter: callers see domain types and domain errors only.
//
// An artist is a `Creator` with the ARTIST role, and nothing else: it was
// born after the expand migration, so there is no old-shape table to keep in
// step. Its albums are its ARTIST contributions; its rating shows its newest
// review, as a series' does.

import type { Page } from '../../domain/catalog-repository'
import { NotFoundError } from '../../domain/errors'
import { shownReview } from '../../domain/review'
import type { ReviewTargets } from '../../reviews/prisma-repository'
import {
    type PrismaClientSource,
    prismaRunner,
    searchClause,
    sharedPrismaClient,
} from '../prisma-support'
import {
    catalogClient,
    inTransaction,
    LATEST_REVIEW_FIRST,
} from '../prisma-works'
import {
    ARTIST_SPOTIFY_ID_TAKEN,
    type Artist,
    type ArtistDraft,
    type ArtistFilter,
    type ArtistPatch,
    type ArtistRepository,
    byTitle,
} from './domain'

const ARTIST = 'ARTIST'
const IS_ARTIST = { roles: { some: { role: ARTIST } } }

const INCLUDE = {
    contributions: {
        where: { role: ARTIST },
        include: {
            work: { select: { title: true, album: { select: { id: true } } } },
        },
    },
    reviews: {
        orderBy: LATEST_REVIEW_FIRST,
        select: { rating: true, body: true, reviewedAt: true },
    },
}

function toArtist(creator: any): Artist {
    return {
        id: creator.id,
        name: creator.name,
        bio: creator.bio ?? null,
        website: creator.website ?? null,
        imageUrl: creator.imageUrl ?? null,
        spotifyId: creator.spotifyId ?? null,
        ...shownReview(creator.reviews ?? []),
        albums: creator.contributions
            .filter((c: any) => c.work.album)
            .map((c: any) => ({ id: c.work.album.id, title: c.work.title }))
            .sort(byTitle),
        createdAt: creator.createdAt,
        updatedAt: creator.updatedAt,
    }
}

const findArtist = (db: any, id: number) =>
    db.creator.findFirst({ where: { id, ...IS_ARTIST }, select: { id: true } })

/** Where the review adapter files an artist's reviews: their creator. */
export function artistReviewTargets(): ReviewTargets {
    return {
        async resolve(db, id) {
            if (!(await findArtist(db, id))) {
                throw new NotFoundError('Artist', id)
            }
            return { creatorId: id }
        },
        async idOf(db, target) {
            if (target.creatorId === undefined) return null
            return (await findArtist(db, target.creatorId))
                ? target.creatorId
                : null
        },
        async reviewsChanged(tx, target) {
            // The artist's resource shows its reviews, so this changes it.
            if (target.creatorId !== undefined) {
                await tx.creator.update({
                    where: { id: target.creatorId },
                    data: { updatedAt: new Date() },
                })
            }
        },
    }
}

const artistWhere = (filter: ArtistFilter) => ({
    ...IS_ARTIST,
    ...searchClause(filter.search, ['name', 'bio']),
})

export function createPrismaArtistRepository(
    client: PrismaClientSource = sharedPrismaClient,
): ArtistRepository {
    const run = prismaRunner(catalogClient(client, []), {
        entity: 'Artist',
        conflict: ARTIST_SPOTIFY_ID_TAKEN,
    })

    async function read(db: any, id: number): Promise<Artist> {
        const creator = await db.creator.findFirst({
            where: { id, ...IS_ARTIST },
            include: INCLUDE,
        })
        if (!creator) throw new NotFoundError('Artist', id)
        return toArtist(creator)
    }

    return {
        list: (filter: ArtistFilter, page: Page) =>
            run(async (db) => {
                const rows = await db.creator.findMany({
                    where: artistWhere(filter),
                    take: page.limit,
                    skip: page.offset,
                    include: INCLUDE,
                    // Postgres compares names by its collation, so names
                    // differing only in case or accents may order differently
                    // from the in-memory adapter.
                    orderBy: [{ name: 'asc' }, { id: 'asc' }],
                })
                return rows.map(toArtist)
            }),

        count: (filter: ArtistFilter) =>
            run((db) => db.creator.count({ where: artistWhere(filter) })),

        get: (id: number) => run((db) => read(db, id), id),

        create: (draft: ArtistDraft) =>
            run((db) =>
                inTransaction(db, async (tx) => {
                    const creator = await tx.creator.create({
                        data: { ...draft, roles: { create: { role: ARTIST } } },
                        select: { id: true },
                    })
                    return read(tx, creator.id)
                }),
            ),

        update: (id: number, patch: ArtistPatch) =>
            run(
                (db) =>
                    inTransaction(db, async (tx) => {
                        await read(tx, id)
                        await tx.creator.update({ where: { id }, data: patch })
                        return read(tx, id)
                    }),
                id,
            ),

        delete: (id: number) =>
            run(
                (db) =>
                    inTransaction(db, async (tx) => {
                        const artist = await read(tx, id)
                        // Cascades: its role, its contributions (the albums
                        // stay, without this artist) and its reviews.
                        await tx.creator.delete({ where: { id } })
                        return artist
                    }),
                id,
            ),
    }
}
