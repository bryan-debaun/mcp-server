// The Instagram routes (#286), Zod-first (ADR 0010):
//   - `GET /api/instagram/recent` (gateway key): the newest posts, for the
//     website's Now grid;
//   - `POST /api/admin/instagram/refresh` (gateway key or admin JWT):
//     refresh the token if it's due. A scheduled workflow calls it weekly
//     (.github/workflows/instagram-token.yml) and goes red when it fails.
// Unconfigured, both answer 503.

import { servicesOf } from '../../http/services'
import { defineRoute, type ZodRoute } from '../../http/zod-route'
import {
    InstagramRecentQuerySchema,
    InstagramRecentResponseSchema,
    InstagramTokenStatusSchema,
} from './definition'

const tags = ['Instagram']
const unavailable = {
    503: 'Instagram is not configured, rejected the token, or is unavailable',
}

export const instagramRoutes: ZodRoute[] = [
    defineRoute({
        method: 'get',
        path: '/api/instagram/recent',
        operationId: 'ListRecentInstagramPosts',
        description:
            'The newest posts with a still image, newest first. Cached for 15 minutes.',
        tags,
        security: [{ api_key: [] }],
        query: InstagramRecentQuerySchema,
        success: {
            status: 200,
            description: 'Recent posts',
            schema: InstagramRecentResponseSchema,
        },
        errors: unavailable,
        handler: ({ req, query }) =>
            servicesOf(req).instagram.recent(query.limit ?? 6),
    }),
    defineRoute({
        method: 'post',
        path: '/api/admin/instagram/refresh',
        operationId: 'RefreshInstagramToken',
        description:
            'Refresh the Instagram access token if it is due (a day after it was set, then weekly). Fails if the refresh does.',
        tags,
        security: [{ api_key: [] }, { jwt: ['admin'] }],
        success: {
            status: 200,
            description: "The token's state",
            schema: InstagramTokenStatusSchema,
        },
        errors: unavailable,
        handler: ({ req }) => servicesOf(req).instagram.refresh(),
    }),
]
