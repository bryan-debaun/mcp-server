// An in-memory `ArticleRepository`, for tests that need no database. It holds
// to the same contract as the Prisma adapter (test/publishing/articles/ runs both).

import type { Clock, Page } from '../../domain/catalog-repository'
import { ConflictError, NotFoundError } from '../../domain/errors'
import type {
    Article,
    ArticleDraft,
    ArticlePatch,
} from '../../domain/publishing/article'
import {
    type ArticleFilter,
    type ArticleRepository,
    SLUG_TAKEN,
} from '../../domain/publishing/article-repository'

function matches(article: Article, filter: ArticleFilter): boolean {
    if (filter.status && article.status !== filter.status) return false
    if (filter.tag && !article.tags.includes(filter.tag)) return false
    if (filter.search) {
        const needle = filter.search.toLowerCase()
        const inTitle = article.title.toLowerCase().includes(needle)
        const inSummary = article.summary?.toLowerCase().includes(needle)
        if (!inTitle && !inSummary) return false
    }
    return true
}

/** As Postgres orders `publishedAt desc, createdAt desc`: nulls first. */
function newestFirst(a: Article, b: Article): number {
    const published = (article: Article) =>
        article.publishedAt?.getTime() ?? Number.POSITIVE_INFINITY
    return (
        published(b) - published(a) ||
        b.createdAt.getTime() - a.createdAt.getTime()
    )
}

const copy = (article: Article): Article => ({
    ...article,
    tags: [...article.tags],
})

export function createMemoryArticleRepository(
    clock: Clock = () => new Date(),
): ArticleRepository {
    const rows = new Map<string, Article>()
    let nextId = 1

    const find = (slug: string): Article => {
        const row = rows.get(slug)
        if (!row) throw new NotFoundError('Article', slug)
        return row
    }

    return {
        async list(filter: ArticleFilter, page: Page) {
            return [...rows.values()]
                .filter((article) => matches(article, filter))
                .sort(newestFirst)
                .slice(page.offset, page.offset + page.limit)
                .map(copy)
        },

        getBySlug: async (slug: string) => copy(find(slug)),

        async create(draft: ArticleDraft) {
            if (rows.has(draft.slug)) throw new ConflictError(SLUG_TAKEN)
            const now = clock()
            const article: Article = {
                ...draft,
                tags: [...draft.tags],
                id: nextId++,
                createdAt: now,
                updatedAt: now,
            }
            rows.set(article.slug, article)
            return copy(article)
        },

        async update(slug: string, patch: ArticlePatch) {
            const current = find(slug)
            const renamed = patch.slug !== undefined && patch.slug !== slug
            if (renamed && rows.has(patch.slug as string)) {
                throw new ConflictError(SLUG_TAKEN)
            }
            const revised: Article = {
                ...current,
                ...patch,
                tags: [...(patch.tags ?? current.tags)],
                updatedAt: clock(),
            }
            rows.delete(slug)
            rows.set(revised.slug, revised)
            return copy(revised)
        },

        async delete(slug: string) {
            const article = find(slug)
            rows.delete(slug)
            return copy(article)
        },
    }
}
