// The article use cases (#243), shared by the MCP tools and the REST routes.
// Time comes from the injected clock; the rules from `src/domain/publishing/`.

import type { Clock } from '../../domain/catalog-repository'
import { NotFoundError } from '../../domain/errors'
import {
    type Article,
    type ArticleReadStatus,
    type ArticleStatus,
    draftArticle,
    readableStatus,
    reviseArticle,
} from '../../domain/publishing/article'
import type { ArticleRepository } from '../../domain/publishing/article-repository'
import { parseDate } from '../../kinds/input'

type Input = Record<string, unknown>

/** An article as the API publishes it: dates as ISO strings. */
export interface ArticleResource {
    id: number
    slug: string
    title: string
    summary: string | null
    body: string
    status: ArticleStatus
    tags: string[]
    publishedAt: string | null
    createdAt: string
    updatedAt: string
}

export interface ArticlePage {
    articles: ArticleResource[]
    /** The number of articles on this page, as it has always been. */
    total: number
    limit: number
    offset: number
}

export interface ArticleOperations {
    /** `status` limits what is read; the caller decides who may ask for drafts. */
    list(input?: Input): Promise<ArticlePage>
    /** A draft outside `status` is not found, so its existence never leaks. */
    get(slug: string, status?: ArticleReadStatus): Promise<ArticleResource>
    create(input: Input): Promise<ArticleResource>
    update(slug: string, input: Input): Promise<ArticleResource>
    remove(slug: string): Promise<ArticleResource>
}

const DEFAULT_LIMIT = 50

export function toArticleResource(article: Article): ArticleResource {
    return {
        ...article,
        publishedAt: article.publishedAt?.toISOString() ?? null,
        createdAt: article.createdAt.toISOString(),
        updatedAt: article.updatedAt.toISOString(),
    }
}

export function createArticleOperations(
    repository: ArticleRepository,
    clock: Clock,
): ArticleOperations {
    return {
        async list(input = {}) {
            const limit = (input.limit as number | undefined) ?? DEFAULT_LIMIT
            const offset = (input.offset as number | undefined) ?? 0
            const articles = await repository.list(
                {
                    status: readableStatus(
                        input.status as ArticleReadStatus | undefined,
                    ),
                    ...(input.tag ? { tag: input.tag as string } : {}),
                    ...(input.search ? { search: input.search as string } : {}),
                },
                { limit, offset },
            )
            return {
                articles: articles.map(toArticleResource),
                total: articles.length,
                limit,
                offset,
            }
        },

        async get(slug, status) {
            const article = await repository.getBySlug(slug)
            const readable = readableStatus(status)
            if (readable && article.status !== readable) {
                throw new NotFoundError('Article', slug)
            }
            return toArticleResource(article)
        },

        create: async (input) =>
            toArticleResource(
                await repository.create(
                    draftArticle(
                        {
                            ...input,
                            publishedAt:
                                parseDate('publishedAt', input.publishedAt) ??
                                undefined,
                        },
                        clock(),
                    ),
                ),
            ),

        update: async (slug, input) =>
            toArticleResource(
                await repository.update(
                    slug,
                    reviseArticle({
                        ...input,
                        publishedAt: parseDate(
                            'publishedAt',
                            input.publishedAt,
                        ),
                    }),
                ),
            ),

        remove: async (slug) =>
            toArticleResource(await repository.delete(slug)),
    }
}
