// An article and its rules (#243, ADR 0011): what a new one starts as, how a
// patch is shaped, and who may see a draft.
//
// This layer imports nothing outside `src/domain/` (enforced by Biome).

import { ValidationError } from '../../domain/errors'

export const ARTICLE_STATUSES = ['draft', 'published'] as const
export type ArticleStatus = (typeof ARTICLE_STATUSES)[number]

/** What a read may return. `all` means both statuses. */
export const ARTICLE_READ_STATUSES = ['draft', 'published', 'all'] as const
export type ArticleReadStatus = (typeof ARTICLE_READ_STATUSES)[number]

export interface Article {
    id: number
    slug: string
    title: string
    summary: string | null
    body: string
    status: ArticleStatus
    tags: string[]
    publishedAt: Date | null
    createdAt: Date
    updatedAt: Date
}

/** A new article, ready to store. */
export type ArticleDraft = Pick<
    Article,
    'slug' | 'title' | 'summary' | 'body' | 'status' | 'tags' | 'publishedAt'
>

/** The fields an edit may change. Absent fields stay as they are. */
export type ArticlePatch = Partial<ArticleDraft>

export interface ArticleInput {
    slug?: string
    title?: string
    summary?: string
    body?: string
    status?: ArticleStatus
    tags?: string[]
    publishedAt?: Date | null
}

function required(field: string, value: string | undefined): string {
    if (!value)
        throw new ValidationError(`Invalid article: ${field} is required`)
    return value
}

/**
 * A new article. It starts as a draft unless told otherwise, and one
 * published without a date is stamped with `now`.
 */
export function draftArticle(input: ArticleInput, now: Date): ArticleDraft {
    const status = input.status ?? 'draft'
    return {
        slug: required('slug', input.slug),
        title: required('title', input.title),
        summary: input.summary ?? null,
        body: required('body', input.body),
        status,
        tags: input.tags ?? [],
        publishedAt: input.publishedAt ?? (status === 'published' ? now : null),
    }
}

/**
 * An edit. Only the fields given change; `newSlug` renames. A null
 * `publishedAt` clears the date. An edit never stamps a date by itself.
 */
export function reviseArticle(
    input: Omit<ArticleInput, 'slug'> & { newSlug?: string },
): ArticlePatch {
    const patch: ArticlePatch = {}
    if (input.title !== undefined) patch.title = input.title
    if (input.summary !== undefined) patch.summary = input.summary
    if (input.body !== undefined) patch.body = input.body
    if (input.tags !== undefined) patch.tags = input.tags
    if (input.status !== undefined) patch.status = input.status
    if (input.newSlug !== undefined) patch.slug = input.newSlug
    if (input.publishedAt !== undefined) patch.publishedAt = input.publishedAt
    return patch
}

/**
 * The status a read is limited to: `published` when none is asked for,
 * nothing (either status) for `all`. Whether the caller may ask for drafts is
 * the adapter's decision, made before it gets here.
 */
export function readableStatus(
    requested: ArticleReadStatus = 'published',
): ArticleStatus | undefined {
    return requested === 'all' ? undefined : requested
}
