// What the work kinds' Prisma adapters share (ADR 0011, #232).
//
// A book, movie or game is stored twice while the expand/contract migration
// is in flight:
//
//   - the old shape: one row in the kind's table, with every field on it;
//   - the new shape: a `Work` (title, description, release date), the kind's
//     detail row pointing at it, a `LibraryEntry` (status) and `Review`s
//     (rating and text).
//
// Writes go to both, in one transaction. Reads come from the new shape only,
// so anything the dual write gets wrong shows up in the API at once rather
// than at the contract migration (#233), which drops the old columns.

import { registerPrismaModel } from '../db/index'
import type { Page } from '../domain/catalog-repository'
import { ConflictError, NotFoundError, ValidationError } from '../domain/errors'
import type { ItemStatus } from '../domain/item-status'
import type { Rating } from '../domain/rating'
import { shownReview } from '../domain/review'
import {
    placementAfter,
    SERIES_POSITION_TAKEN,
    type SeriesPlacement,
} from '../domain/series'
import type { ReviewTargets } from '../reviews/prisma-repository'
import {
    type PrismaClientSource,
    type PrismaErrorMessages,
    prismaRunner,
    searchClause,
    sharedPrismaClient,
} from './prisma-support'

/**
 * The models every work and creator kind reads and writes, whichever kind
 * owns the request. No single kind owns them, so they are registered here.
 */
export const CATALOG_MODELS = [
    'work',
    'libraryEntry',
    'review',
    'creator',
    'creatorRole',
    'contribution',
    'series',
] as const

/** `client`, with the catalog's models and `models` registered on first use. */
export function catalogClient(
    client: PrismaClientSource,
    models: readonly string[],
): PrismaClientSource {
    return async () => {
        for (const model of [...CATALOG_MODELS, ...models]) {
            registerPrismaModel(model)
        }
        return client()
    }
}

/**
 * Run `fn` as one transaction. The shared client's `$writeTransaction` also
 * sets the request's claims for RLS; a plain client (the seed, a test) only
 * has `$transaction`.
 */
export function inTransaction<T>(
    db: any,
    fn: (tx: any) => Promise<T>,
): Promise<T> {
    return typeof db.$writeTransaction === 'function'
        ? db.$writeTransaction(fn)
        : db.$transaction(fn)
}

/** The `WorkKind` database enum's values. */
export type WorkKindValue = 'BOOK' | 'MOVIE' | 'VIDEO_GAME' | 'ALBUM'

/** The registered kind names of the work kinds, by database enum value. */
export const WORK_KIND_NAMES: Record<WorkKindValue, string> = {
    BOOK: 'book',
    MOVIE: 'movie',
    VIDEO_GAME: 'videogame',
    ALBUM: 'album',
}

/** Newest review first; `id` breaks ties between reviews dated alike. */
export const LATEST_REVIEW_FIRST = [{ reviewedAt: 'desc' }, { id: 'desc' }]

/**
 * What to read with a work, for `workFields`. All its reviews, newest first:
 * the rating and the text can come from different ones, and Prisma can't
 * include one relation twice. A work has a handful.
 */
export const WORK_INCLUDE = {
    libraryEntry: true,
    reviews: {
        orderBy: LATEST_REVIEW_FIRST,
        select: { rating: true, body: true, reviewedAt: true },
    },
} as const

/** The fields every work kind shows, as read from the new shape. */
export interface WorkFields extends SeriesPlacement {
    title: string
    description: string | null
    released: Date | null
    status: ItemStatus
    rating: Rating | null
    review: string | null
    ratedAt: Date | null
    createdAt: Date
    updatedAt: Date
}

/**
 * A `Work` row, read with `WORK_INCLUDE`, as the fields the API shows. The
 * rating, review and `ratedAt` come from its reviews (`shownReview`).
 */
export function workFields(work: any): WorkFields {
    return {
        title: work.title,
        description: work.description ?? null,
        released: work.releasedOn ?? null,
        status: (work.libraryEntry?.status ?? 'NOT_STARTED') as ItemStatus,
        ...shownReview(work.reviews ?? []),
        seriesId: work.seriesId ?? null,
        seriesPosition: work.seriesPosition ?? null,
        createdAt: work.createdAt,
        updatedAt: work.updatedAt,
    }
}

/** The filters every work kind may offer. */
export interface WorkFilter {
    status?: ItemStatus
    minRating?: number
    search?: string
    seriesId?: number
}

/** A `where` on `Work` for the shared filters. */
export function workWhere(filter: WorkFilter): Record<string, unknown> {
    return {
        ...(filter.status !== undefined && {
            libraryEntry: { status: filter.status },
        }),
        // `minRating` compares the latest review only, which Prisma's
        // relation filters can't say; the repository's `list` applies it.
        ...searchClause(filter.search),
        ...(filter.seriesId !== undefined && { seriesId: filter.seriesId }),
    }
}

/** A change to the fields a work shares. Undefined means "leave it". */
export interface WorkChange extends Partial<SeriesPlacement> {
    title?: string
    description?: string | null
    released?: Date | null
    status?: ItemStatus
    rating?: Rating | null
    ratedAt?: Date | null
    review?: string | null
}

const SHARED_KEYS = [
    'seriesId',
    'seriesPosition',
    'title',
    'description',
    'status',
    'rating',
    'ratedAt',
    'review',
] as const

/** The shared fields of a kind's draft or patch, its release date included. */
export function workChange(change: any, releasedField: string): WorkChange {
    const picked: WorkChange = {}
    for (const key of SHARED_KEYS) {
        if (change[key] !== undefined) (picked as any)[key] = change[key]
    }
    if (change[releasedField] !== undefined) {
        picked.released = change[releasedField]
    }
    return picked
}

/** The placement's columns. `seriesKind` repeats the work's kind (see the migration). */
function placementData(kind: WorkKindValue, placement: SeriesPlacement) {
    return {
        seriesId: placement.seriesId,
        seriesKind: placement.seriesId === null ? null : kind,
        seriesPosition: placement.seriesPosition,
    }
}

/**
 * Refuse a placement the constraints would, with a message that says why:
 * a series that doesn't exist or is of another kind, or a position taken.
 * The database enforces all three regardless.
 */
async function checkPlacement(
    tx: any,
    kind: WorkKindValue,
    placement: SeriesPlacement,
    selfWorkId?: number,
): Promise<void> {
    if (placement.seriesId === null) return
    const series = await tx.series.findUnique({
        where: { id: placement.seriesId },
        select: { kind: true },
    })
    if (!series) {
        throw new ValidationError(
            `Invalid seriesId: series ${placement.seriesId} does not exist`,
        )
    }
    if (series.kind !== kind) {
        throw new ValidationError(
            `Invalid seriesId: series ${placement.seriesId} is a ${WORK_KIND_NAMES[series.kind as WorkKindValue]} series, not a ${WORK_KIND_NAMES[kind]} series`,
        )
    }
    if (placement.seriesPosition === null) return
    const taken = await tx.work.findFirst({
        where: {
            seriesId: placement.seriesId,
            seriesPosition: placement.seriesPosition,
            ...(selfWorkId !== undefined && { id: { not: selfWorkId } }),
        },
        select: { id: true },
    })
    if (taken) throw new ConflictError(SERIES_POSITION_TAKEN)
}

/** A draft or patch without the placement, which only the new shape stores. */
function withoutPlacement(change: any): any {
    const { seriesId: _id, seriesPosition: _position, ...rest } = change
    return rest
}

/** Create the work, its library entry and, if there is one, its review. */
export async function createWork(
    tx: any,
    kind: WorkKindValue,
    change: WorkChange,
): Promise<number> {
    const rating = change.rating ?? null
    const body = change.review ?? null
    const placement = {
        seriesId: change.seriesId ?? null,
        seriesPosition: change.seriesPosition ?? null,
    }
    await checkPlacement(tx, kind, placement)
    const work = await tx.work.create({
        data: {
            kind,
            ...placementData(kind, placement),
            title: change.title,
            description: change.description ?? null,
            releasedOn: change.released ?? null,
            libraryEntry: {
                create: { status: change.status ?? 'NOT_STARTED' },
            },
            ...((rating !== null || body !== null) && {
                reviews: {
                    create: {
                        rating,
                        body,
                        ...(change.ratedAt && { reviewedAt: change.ratedAt }),
                    },
                },
            }),
        },
        select: { id: true },
    })
    return work.id
}

/**
 * Apply a change to a work. Through a kind's fields, a new rating or text
 * goes on the newest review (creating one if there is none), and clearing
 * one clears it where it is shown from; a review left with neither is
 * deleted (ADR 0011, #238).
 */
export async function updateWork(
    tx: any,
    workId: number,
    change: WorkChange,
): Promise<void> {
    let placement = {}
    if (change.seriesId !== undefined || change.seriesPosition !== undefined) {
        const current = await tx.work.findUnique({
            where: { id: workId },
            select: { kind: true, seriesId: true, seriesPosition: true },
        })
        const next = placementAfter(current, {
            ...(change.seriesId !== undefined && { seriesId: change.seriesId }),
            ...(change.seriesPosition !== undefined && {
                seriesPosition: change.seriesPosition,
            }),
        })
        await checkPlacement(tx, current.kind, next, workId)
        placement = placementData(current.kind, next)
    }
    await tx.work.update({
        where: { id: workId },
        data: {
            ...placement,
            ...(change.title !== undefined && { title: change.title }),
            ...(change.description !== undefined && {
                description: change.description,
            }),
            ...(change.released !== undefined && {
                releasedOn: change.released,
            }),
            // Any change to the work's resource is a change to the work.
            updatedAt: new Date(),
        },
    })

    if (change.status !== undefined) {
        await tx.libraryEntry.upsert({
            where: { workId },
            create: { workId, status: change.status },
            update: { status: change.status },
        })
    }

    if (change.rating === undefined && change.review === undefined) return

    const reviews = await tx.review.findMany({
        where: { workId },
        orderBy: LATEST_REVIEW_FIRST,
    })
    // The reviews this change touches: id → their rating and text after it.
    const edits = new Map<
        number,
        { rating: number | null; body: string | null; reviewedAt?: Date }
    >()
    const edit = (review: any) => {
        if (!edits.has(review.id)) {
            edits.set(review.id, { rating: review.rating, body: review.body })
        }
        return edits.get(review.id)!
    }

    // A clear acts on the review the value is shown from (`shownReview`), so
    // it changes what the work shows; an older rating or text may then show.
    if (change.rating === null) {
        const rated = reviews.find((r: any) => r.rating !== null)
        if (rated) edit(rated).rating = null
    }
    if (change.review === null) {
        const written = reviews.find((r: any) => r.body !== null)
        if (written) edit(written).body = null
    }

    // A new value goes on the newest review, which then shows it.
    const rating = change.rating ?? undefined
    const body = change.review ?? undefined
    if (rating !== undefined || body !== undefined) {
        const reviewedAt =
            rating !== undefined && change.ratedAt
                ? { reviewedAt: change.ratedAt }
                : {}
        const latest = reviews[0]
        if (latest) {
            Object.assign(edit(latest), {
                ...(rating !== undefined && { rating }),
                ...(body !== undefined && { body }),
                ...reviewedAt,
            })
        } else {
            await tx.review.create({
                data: {
                    workId,
                    rating: rating ?? null,
                    body: body ?? null,
                    ...reviewedAt,
                },
            })
        }
    }

    for (const [id, data] of edits) {
        // A review needs a rating or text; one left with neither goes.
        if (data.rating === null && data.body === null) {
            await tx.review.delete({ where: { id } })
        } else {
            await tx.review.update({ where: { id }, data })
        }
    }
}

/**
 * The ids of the works whose shown rating, the newest rating given, is at
 * least `min`: the `minRating` filter. Prisma's relation filters can only ask
 * whether *some* review qualifies, and with history (#238) an older rating
 * must not.
 */
export async function worksRatedAtLeast(
    db: any,
    min: number,
): Promise<number[]> {
    const rows: { workId: number }[] = await db.$queryRaw`
        SELECT "workId" FROM (
            SELECT DISTINCT ON ("workId") "workId", rating
            FROM "Review"
            WHERE "workId" IS NOT NULL AND rating IS NOT NULL
            ORDER BY "workId", "reviewedAt" DESC, id DESC
        ) latest
        WHERE rating >= ${min}`
    return rows.map((row) => row.workId)
}

/**
 * Copy what a work shows of its reviews onto its old-shape row, and mark the
 * work changed. Until #233 drops those columns they must agree with the new shape
 * (the catalog-integrity test checks), whichever way a review changed: through
 * a kind's fields or the review tools. #233 deletes the copy.
 *
 * `model` is null for a kind with no old shape (albums, #279): there is
 * nothing to copy onto, but the work still changed.
 */
export async function syncShownReview(
    tx: any,
    model: string | null,
    workId: number,
): Promise<void> {
    if (model !== null) {
        const reviews = await tx.review.findMany({
            where: { workId },
            orderBy: LATEST_REVIEW_FIRST,
            select: { rating: true, body: true, reviewedAt: true },
        })
        await tx[model].updateMany({
            where: { workId },
            data: shownReview(reviews),
        })
    }
    // The kind's resource shows its reviews, so this changes it.
    await tx.work.update({
        where: { id: workId },
        data: { updatedAt: new Date() },
    })
}

/**
 * How a work kind's ids map onto reviews: through its detail row's work.
 * `oldShape` is false for a kind whose detail row has no review columns.
 */
export function workReviewTargets(
    model: string,
    entity: string,
    oldShape = true,
): ReviewTargets {
    return {
        async resolve(db, id) {
            const row = await db[model].findUnique({
                where: { id },
                select: { workId: true },
            })
            if (!row) throw new NotFoundError(entity, id)
            return { workId: row.workId }
        },
        async idOf(db, target) {
            if (target.workId === undefined) return null
            const row = await db[model].findFirst({
                where: { workId: target.workId },
                select: { id: true },
            })
            return row?.id ?? null
        },
        async reviewsChanged(tx, target) {
            if (target.workId !== undefined) {
                await syncShownReview(
                    tx,
                    oldShape ? model : null,
                    target.workId,
                )
            }
        },
    }
}

/** How a work kind maps onto its detail table. */
export interface PrismaWorkMapping<View, Filter> extends PrismaErrorMessages {
    /** The detail model's accessor: "book". */
    model: string
    /** Other models the kind owns, registered with it: "bookAuthor". */
    models?: readonly string[]
    kind: WorkKindValue
    /** The kind's name for the release date: "publishedAt". */
    releasedField: string
    /** Relations of the `Work` to read besides `WORK_INCLUDE`. */
    workInclude?: Record<string, unknown>
    /** Relations of the detail row to read. */
    include?: Record<string, unknown>
    /** A detail row, read with its `work`, → the view. */
    toView(row: any, work: WorkFields): View
    /** The filter → a `where` on the detail model. */
    where(filter: Filter): object
    /**
     * The old-shape write: the draft or patch → the detail row's `data`,
     * relations included. `creating` tells a create from an update.
     */
    detailData(change: any, creating: boolean): object
    /**
     * False for a kind born after the expand migration (albums, #279): its
     * detail row has no title, status or review columns, so `detailData`
     * writes only the kind's own fields and nothing is copied back onto it.
     * Defaults to true.
     */
    oldShape?: boolean
    /** New-shape writes beyond the work's own, e.g. contributions. */
    writeRelations?(
        tx: any,
        workId: number,
        change: any,
        creating: boolean,
    ): Promise<void>
}

/**
 * A `CatalogRepository` for a work kind, over the old and new shapes (see the
 * top of this file). Lists are newest first, `id` breaking ties.
 */
export function createPrismaWorkRepository<View, Draft, Patch, Filter>(
    mapping: PrismaWorkMapping<View, Filter>,
    client: PrismaClientSource = sharedPrismaClient,
) {
    const { model } = mapping
    const run = prismaRunner(
        catalogClient(client, [model, ...(mapping.models ?? [])]),
        mapping,
    )
    const include = {
        ...mapping.include,
        work: { include: { ...WORK_INCLUDE, ...mapping.workInclude } },
    }
    const toView = (row: any) => mapping.toView(row, workFields(row.work))

    // `minRating` needs the newest ratings, so it's applied here rather
    // than in the kind's `where` (see `worksRatedAtLeast`).
    async function whereOf(db: any, filter: Filter): Promise<object> {
        const { minRating, ...rest } = filter as WorkFilter
        const where = mapping.where(rest as Filter)
        if (minRating === undefined) return where
        return {
            AND: [
                where,
                { workId: { in: await worksRatedAtLeast(db, minRating) } },
            ],
        }
    }

    async function read(db: any, id: number): Promise<any> {
        const row = await db[model].findUnique({ where: { id }, include })
        if (!row) throw new NotFoundError(mapping.entity, id)
        return row
    }

    return {
        list: (filter: Filter, page: Page): Promise<View[]> =>
            run(async (db) => {
                const rows = await db[model].findMany({
                    where: await whereOf(db, filter),
                    take: page.limit,
                    skip: page.offset,
                    include,
                    orderBy:
                        (filter as WorkFilter).seriesId === undefined
                            ? [{ work: { createdAt: 'desc' } }, { id: 'desc' }]
                            : // A series' entries in series order (`seriesOrder`).
                              [
                                  {
                                      work: {
                                          seriesPosition: {
                                              sort: 'asc',
                                              nulls: 'last',
                                          },
                                      },
                                  },
                                  { work: { createdAt: 'asc' } },
                                  { id: 'asc' },
                              ],
                })
                return rows.map(toView)
            }),

        count: (filter: Filter): Promise<number> =>
            run(async (db) =>
                db[model].count({ where: await whereOf(db, filter) }),
            ),

        get: (id: number): Promise<View> =>
            run(async (db) => toView(await read(db, id)), id),

        create: (draft: Draft): Promise<View> =>
            run((db) =>
                inTransaction(db, async (tx) => {
                    const workId = await createWork(
                        tx,
                        mapping.kind,
                        workChange(draft, mapping.releasedField),
                    )
                    const row = await tx[model].create({
                        data: {
                            ...mapping.detailData(
                                withoutPlacement(draft),
                                true,
                            ),
                            workId,
                        },
                        select: { id: true },
                    })
                    await mapping.writeRelations?.(tx, workId, draft, true)
                    return toView(await read(tx, row.id))
                }),
            ),

        update: (id: number, patch: Patch): Promise<View> =>
            run(
                (db) =>
                    inTransaction(db, async (tx) => {
                        // The old shape first: a missing id fails here (P2025).
                        const { workId } = await tx[model].update({
                            where: { id },
                            data: mapping.detailData(
                                withoutPlacement(patch),
                                false,
                            ),
                            select: { workId: true },
                        })
                        const change = workChange(patch, mapping.releasedField)
                        await updateWork(tx, workId, change)
                        // A clear can uncover an older rating or text, which
                        // the old shape must then show too.
                        if (
                            mapping.oldShape !== false &&
                            (change.rating !== undefined ||
                                change.review !== undefined)
                        ) {
                            await syncShownReview(tx, model, workId)
                        }
                        await mapping.writeRelations?.(tx, workId, patch, false)
                        return toView(await read(tx, id))
                    }),
                id,
            ),

        delete: (id: number): Promise<View> =>
            run(
                (db) =>
                    inTransaction(db, async (tx) => {
                        const row = await read(tx, id)
                        // Deleting the work deletes the detail row, its
                        // entry, reviews and contributions (all cascade).
                        await tx.work.delete({ where: { id: row.workId } })
                        return toView(row)
                    }),
                id,
            ),
    }
}
