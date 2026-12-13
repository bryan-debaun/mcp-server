// The article REST contract (#243, #219), as the TSOA `ArticlesController`
// published it.
//
// TSOA published every response as closed (`additionalProperties: false`).
// `closed` keeps that in the spec without making the runtime check strict:
// the list route has always sent `limit` and `offset` besides.

import { z } from 'zod'
import '../../openapi/extend'
import {
    ARTICLE_READ_STATUSES,
    ARTICLE_STATUSES,
} from '../../domain/publishing/article'

const closed = { additionalProperties: false } as any

export const ArticleStatusSchema = z
    .enum(ARTICLE_STATUSES)
    .openapi('ArticleStatus')

export const ArticleReadStatusSchema = z
    .enum(ARTICLE_READ_STATUSES)
    .openapi('ArticleReadStatus', {
        description:
            'Read visibility filter. `all` returns both; `draft`/`all` require admin.',
    })

export const ArticleSchema = z
    .object({
        id: z.number(),
        slug: z.string(),
        title: z.string(),
        summary: z.string().nullable().optional(),
        body: z.string(),
        status: ArticleStatusSchema,
        tags: z.array(z.string()),
        publishedAt: z.string().nullable().optional(),
        createdAt: z.string(),
        updatedAt: z.string(),
    })
    .openapi('Article', closed)

/** The route also sends `limit` and `offset`, as it always has. */
export const ListArticlesResponseSchema = z
    .object({ articles: z.array(ArticleSchema), total: z.number() })
    .openapi('ListArticlesResponse', closed)

export const CreateArticleRequestSchema = z
    .object({
        slug: z.string(),
        title: z.string(),
        body: z.string(),
        summary: z.string().optional(),
        status: ArticleStatusSchema.optional(),
        tags: z.array(z.string()).optional(),
        publishedAt: z.string().optional(),
    })
    .strict()
    .openapi('CreateArticleRequest')

export const UpdateArticleRequestSchema = z
    .object({
        title: z.string().optional(),
        body: z.string().optional(),
        summary: z.string().optional(),
        status: ArticleStatusSchema.optional(),
        tags: z.array(z.string()).optional(),
        publishedAt: z.string().optional(),
        newSlug: z.string().optional(),
    })
    .strict()
    .openapi('UpdateArticleRequest')

/** A parameter's description, kept off its schema so a `$ref` stays bare. */
const described = (description: string) => ({ param: { description } }) as any

const readStatus = ArticleReadStatusSchema.optional().openapi(
    described('Visibility filter; `draft`/`all` require an admin JWT.'),
)

export const ListArticlesQuerySchema = z.object({
    status: readStatus,
    tag: z.string().optional().openapi(described('Filter by a single tag')),
    search: z
        .string()
        .optional()
        .openapi(described('Search in title and summary')),
    limit: z
        .number()
        .optional()
        .openapi(described('Maximum number of results (default 50)')),
    offset: z
        .number()
        .optional()
        .openapi(described('Number of results to skip (default 0)')),
})

export const GetArticleQuerySchema = z.object({ status: readStatus })

export const ArticleSlugParamsSchema = z.object({
    slug: z.string().openapi(described('Article slug')),
})
