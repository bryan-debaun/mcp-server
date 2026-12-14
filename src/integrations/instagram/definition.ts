// The Instagram REST contract (#286).

import { z } from 'zod'
import '../../openapi/extend'
import { MAX_POSTS } from './operations'

const closed = { additionalProperties: false } as any

export const InstagramPostSchema = z
    .object({
        id: z.string(),
        permalink: z.string().openapi({ description: 'The post on Instagram' }),
        mediaType: z.string().openapi({
            description: "Instagram's: IMAGE, VIDEO, REELS or CAROUSEL_ALBUM",
        }),
        imageUrl: z.string().openapi({
            description:
                "The post's first still image (a video's poster frame). A signed CDN link that expires: don't store it.",
        }),
        alt: z.string().openapi({
            description:
                "Instagram's alt text for the post, or empty. Never derived from the caption.",
        }),
        caption: z.string().openapi({
            description:
                'The caption without a trailing block of hashtags, or empty',
        }),
        takenAt: z.string().openapi({ format: 'date-time' }),
    })
    .openapi('InstagramPost', closed)

export const InstagramRecentResponseSchema = z
    .object({ posts: z.array(InstagramPostSchema) })
    .openapi('InstagramRecentResponse', closed)

export const InstagramRecentQuerySchema = z.object({
    limit: z
        .number()
        .int()
        .min(1)
        .max(MAX_POSTS)
        .optional()
        .openapi({ description: `How many posts, 1-${MAX_POSTS} (default 6)` }),
})

export const InstagramTokenStatusSchema = z
    .object({
        refreshed: z.boolean().openapi({
            description: 'Whether this call refreshed the token',
        }),
        obtainedAt: z.string().openapi({ format: 'date-time' }),
        expiresAt: z.string().openapi({ format: 'date-time' }),
        daysLeft: z.number().int(),
    })
    .openapi('InstagramTokenStatus', closed)
