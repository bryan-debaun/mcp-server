// The `ReviewRepository` over Postgres (ADR 0011, #238).
//
// A review row names a work, a creator or a series (the exclusive arc:
// exactly one of `workId`, `creatorId`, `seriesId`). The API names a subject by kind and public id
// instead, so each kind says how its ids map onto those (`ReviewTargets`);
// the registry hands them over, and nothing here knows a kind by name.

import type { Page } from '../domain/catalog-repository'
import { NotFoundError, ValidationError } from '../domain/errors'
import type { Rating } from '../domain/rating'
import {
    type Review,
    type ReviewChanges,
    type ReviewContent,
    type ReviewRepository,
    type ReviewSubject,
    reviseReview,
} from '../domain/review'
import { workKind } from '../domain/work-kind'
import {
    type PrismaClientSource,
    prismaRunner,
    sharedPrismaClient,
} from '../kinds/prisma-support'
import {
    catalogClient,
    inTransaction,
    LATEST_REVIEW_FIRST,
} from '../kinds/prisma-works'

/** What a review row is filed under: one side of the exclusive arc. */
export type ReviewTarget =
    | { workId: number; creatorId?: undefined; seriesId?: undefined }
    | { creatorId: number; workId?: undefined; seriesId?: undefined }
    | { seriesId: number; workId?: undefined; creatorId?: undefined }

/** How one kind's public ids map onto review targets. */
export interface ReviewTargets {
    /** The kind's id → its target. `NotFoundError` if there's no such row. */
    resolve(db: any, id: number): Promise<ReviewTarget>
    /** The reverse: the kind's id for `target`, or null if it isn't one of its. */
    idOf(db: any, target: ReviewTarget): Promise<number | null>
    /** Called in the same transaction after the target's reviews change. */
    reviewsChanged?(tx: any, target: ReviewTarget): Promise<void>
}

function targetOf(row: any): ReviewTarget {
    if (row.workId != null) return { workId: row.workId }
    if (row.creatorId != null) return { creatorId: row.creatorId }
    return { seriesId: row.seriesId }
}

function contentOf(row: any): ReviewContent {
    return {
        rating: row.rating as Rating | null,
        body: row.body,
        reviewedAt: row.reviewedAt,
    }
}

function toReview(row: any, subject: ReviewSubject): Review {
    return {
        id: row.id,
        subject,
        ...contentOf(row),
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
    }
}

/** `targets`: each reviewable kind's mapping, by kind name. */
export function createPrismaReviewRepository(
    targets: ReadonlyMap<string, ReviewTargets>,
    client: PrismaClientSource = sharedPrismaClient,
): ReviewRepository {
    const run = prismaRunner(catalogClient(client, []), {
        entity: 'Review',
        // The table has no unique columns besides the id.
        conflict: 'Review already exists',
        // The subject was deleted between resolving it and writing.
        missingReference: 'Invalid review: its subject no longer exists',
    })

    function targetsFor(kind: string): ReviewTargets {
        const found = targets.get(kind)
        if (!found) {
            throw new ValidationError(`Invalid subject "${kind}"`)
        }
        return found
    }

    /** The subject of a stored review, in the API's terms. */
    async function subjectOf(
        db: any,
        target: ReviewTarget,
    ): Promise<[ReviewSubject, ReviewTargets]> {
        for (const [kind, mapping] of targets) {
            const id = await mapping.idOf(db, target)
            if (id !== null) return [{ kind: workKind(kind), id }, mapping]
        }
        throw new Error(
            `review target ${JSON.stringify(target)} belongs to no registered kind`,
        )
    }

    async function find(db: any, id: number): Promise<any> {
        const row = await db.review.findUnique({ where: { id } })
        if (!row) throw new NotFoundError('Review', id)
        return row
    }

    return {
        list: (subject: ReviewSubject, page: Page) =>
            run(async (db) => {
                const target = await targetsFor(subject.kind).resolve(
                    db,
                    subject.id,
                )
                const rows = await db.review.findMany({
                    where: target,
                    orderBy: LATEST_REVIEW_FIRST,
                    take: page.limit,
                    skip: page.offset,
                })
                return rows.map((row: any) => toReview(row, subject))
            }),

        add: (subject: ReviewSubject, content: ReviewContent) =>
            run((db) =>
                inTransaction(db, async (tx) => {
                    const mapping = targetsFor(subject.kind)
                    const target = await mapping.resolve(tx, subject.id)
                    const row = await tx.review.create({
                        data: { ...target, ...content },
                    })
                    await mapping.reviewsChanged?.(tx, target)
                    return toReview(row, subject)
                }),
            ),

        update: (id: number, changes: ReviewChanges) =>
            run(
                (db) =>
                    inTransaction(db, async (tx) => {
                        const current = await find(tx, id)
                        const target = targetOf(current)
                        const [subject, mapping] = await subjectOf(tx, target)
                        const row = await tx.review.update({
                            where: { id },
                            data: reviseReview(contentOf(current), changes),
                        })
                        await mapping.reviewsChanged?.(tx, target)
                        return toReview(row, subject)
                    }),
                id,
            ),

        delete: (id: number) =>
            run(
                (db) =>
                    inTransaction(db, async (tx) => {
                        const current = await find(tx, id)
                        const target = targetOf(current)
                        const [subject, mapping] = await subjectOf(tx, target)
                        await tx.review.delete({ where: { id } })
                        await mapping.reviewsChanged?.(tx, target)
                        return toReview(current, subject)
                    }),
                id,
            ),
    }
}
