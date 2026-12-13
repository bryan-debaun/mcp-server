// The port the article use cases store articles through (#243, ADR 0011).
// Prisma and in-memory adapters implement it; `test/publishing/articles/` holds both to
// one contract.
//
// Implementations throw domain errors: `NotFoundError('Article', slug)` from
// getBySlug, update and delete when no article has the slug; `ConflictError`
// when a create or rename would reuse a slug; `UnavailableError` when the
// store can't be reached.
//
// This layer imports nothing outside `src/domain/` (enforced by Biome).

import type { Page } from '../../domain/catalog-repository'
import type {
    Article,
    ArticleDraft,
    ArticlePatch,
    ArticleStatus,
} from './article'

export interface ArticleFilter {
    /** Unset: either status. */
    status?: ArticleStatus
    /** Has this tag. */
    tag?: string
    /** In the title or summary, case ignored. */
    search?: string
}

/** The message a reused slug fails with. */
export const SLUG_TAKEN = 'slug already exists'

export interface ArticleRepository {
    /**
     * Newest published first, then newest created. Articles with no
     * publication date (drafts) come before dated ones, as Postgres sorts
     * nulls first in a descending order.
     */
    list(filter: ArticleFilter, page: Page): Promise<Article[]>
    getBySlug(slug: string): Promise<Article>
    create(draft: ArticleDraft): Promise<Article>
    update(slug: string, patch: ArticlePatch): Promise<Article>
    delete(slug: string): Promise<Article>
}
