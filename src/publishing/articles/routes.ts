// The article routes, Zod-first (ADR 0010, #219). They replace the TSOA
// `ArticlesController` with its contract unchanged. Reads take the gateway
// key and see published articles only, unless an admin JWT comes too and asks
// for drafts (#120). Writes take an admin.

import type { Request } from 'express'
import { z } from 'zod'
import { requestIsAdmin } from '../../auth/optional-admin'
import type { ArticleReadStatus } from '../../domain/publishing/article'
import { servicesOf } from '../../http/services'
import { defineRoute, type ZodRoute } from '../../http/zod-route'
import {
    ArticleSchema,
    ArticleSlugParamsSchema,
    CreateArticleRequestSchema,
    GetArticleQuerySchema,
    ListArticlesQuerySchema,
    ListArticlesResponseSchema,
    UpdateArticleRequestSchema,
} from './definition'

const tags = ['Articles']
const read = [{ api_key: [] }]
const write = [{ jwt: ['admin'] }]
const params = ArticleSlugParamsSchema
const notFound = { 404: 'Article not found' }

/**
 * What a read may see. Anyone gets published articles; drafts (`draft` or
 * `all`) only when a valid admin JWT comes with the request. The admin check
 * runs only when drafts are asked for.
 */
export async function readStatusFor(
    req: Request,
    requested?: ArticleReadStatus,
): Promise<ArticleReadStatus> {
    if (requested !== 'draft' && requested !== 'all') return 'published'
    return (await requestIsAdmin(req)) ? requested : 'published'
}

export const articleRoutes: ZodRoute[] = [
    defineRoute({
        method: 'get',
        path: '/api/articles',
        operationId: 'ListArticles',
        description:
            'List articles (published-only unless an admin requests drafts).',
        tags,
        security: read,
        query: ListArticlesQuerySchema,
        success: {
            status: 200,
            description: 'Articles retrieved successfully',
            schema: ListArticlesResponseSchema,
        },
        handler: async ({ req, query }) =>
            servicesOf(req).articles.list({
                ...query,
                status: await readStatusFor(req, query.status),
            }),
    }),
    defineRoute({
        method: 'post',
        path: '/api/articles',
        operationId: 'CreateArticle',
        description: 'Create a new article (admin only).',
        tags,
        security: write,
        body: { schema: CreateArticleRequestSchema },
        success: {
            status: 201,
            description: 'Article created successfully',
            schema: ArticleSchema,
        },
        errors: { 400: 'Invalid request', 401: 'Unauthorized' },
        handler: ({ req, body }) => servicesOf(req).articles.create(body),
    }),
    defineRoute({
        method: 'get',
        path: '/api/articles/{slug}',
        operationId: 'GetArticle',
        description:
            'Get an article by slug (published-only unless an admin requests drafts).',
        tags,
        security: read,
        params,
        query: GetArticleQuerySchema,
        success: {
            status: 200,
            description: 'Article retrieved successfully',
            schema: ArticleSchema,
        },
        errors: notFound,
        handler: async ({ req, params, query }) =>
            servicesOf(req).articles.get(
                params.slug,
                await readStatusFor(req, query.status),
            ),
    }),
    defineRoute({
        method: 'put',
        path: '/api/articles/{slug}',
        operationId: 'UpdateArticle',
        description: 'Update an article by slug (admin only).',
        tags,
        security: write,
        params,
        body: { schema: UpdateArticleRequestSchema },
        success: {
            status: 200,
            description: 'Article updated successfully',
            schema: ArticleSchema,
        },
        errors: { 400: 'Invalid request', ...notFound },
        handler: ({ req, params, body }) =>
            servicesOf(req).articles.update(params.slug, body),
    }),
    defineRoute({
        method: 'delete',
        path: '/api/articles/{slug}',
        operationId: 'DeleteArticle',
        description: 'Delete an article by slug (admin only).',
        tags,
        security: write,
        params,
        success: {
            status: 200,
            description: 'Article deleted successfully',
            schema: z.object({ success: z.boolean() }),
        },
        errors: notFound,
        handler: async ({ req, params }) => {
            await servicesOf(req).articles.remove(params.slug)
            return { success: true }
        },
    }),
]
