// The `ArticleRepository` over Postgres (#243). RLS shows the public only
// published rows; the shared client carries the request's claims, so an admin
// sees drafts too.

import type { Page } from '../../domain/catalog-repository'
import { NotFoundError } from '../../domain/errors'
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
import {
    type PrismaClientSource,
    prismaRunner,
    searchClause,
    sharedPrismaClient,
} from '../../kinds/prisma-support'

/** Postgres puts nulls (undated drafts) first in a descending order. */
const NEWEST_FIRST = [{ publishedAt: 'desc' }, { createdAt: 'desc' }]

function whereOf(filter: ArticleFilter) {
    return {
        ...(filter.status && { status: filter.status }),
        ...(filter.tag && { tags: { has: filter.tag } }),
        ...searchClause(filter.search, ['title', 'summary']),
    }
}

export function createPrismaArticleRepository(
    client: PrismaClientSource = sharedPrismaClient,
): ArticleRepository {
    const run = prismaRunner(client, {
        entity: 'Article',
        conflict: SLUG_TAKEN,
    })

    return {
        list: (filter: ArticleFilter, page: Page) =>
            run(
                async (db): Promise<Article[]> =>
                    db.article.findMany({
                        where: whereOf(filter),
                        orderBy: NEWEST_FIRST,
                        take: page.limit,
                        skip: page.offset,
                    }),
            ),

        getBySlug: (slug: string) =>
            run(async (db): Promise<Article> => {
                const row = await db.article.findUnique({ where: { slug } })
                if (!row) throw new NotFoundError('Article', slug)
                return row
            }),

        create: (draft: ArticleDraft) =>
            run(
                async (db): Promise<Article> =>
                    db.article.create({ data: draft }),
            ),

        update: (slug: string, patch: ArticlePatch) =>
            run(
                async (db): Promise<Article> =>
                    db.article.update({ where: { slug }, data: patch }),
                slug,
            ),

        delete: (slug: string) =>
            run(
                async (db): Promise<Article> =>
                    db.article.delete({ where: { slug } }),
                slug,
            ),
    }
}
