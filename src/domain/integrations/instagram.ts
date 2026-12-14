// Instagram, as the website shows it (#286): which images a post contributes,
// its caption without a trailing wall of hashtags, and its alt text, never
// guessed. Ported from varsityclub-web's `src/lib/instagram.ts`, where each of
// these rules was learned on a real account.
//
// This layer imports nothing outside `src/domain/` (enforced by Biome).

/** One item inside a carousel. Instagram exposes no permalink or alt on these. */
export interface IgChild {
    media_url?: string
    media_type: string
}

/** A media object from the `/me/media` edge, narrowed to the fields asked for. */
export interface IgMedia {
    id: string
    caption?: string
    media_type: string
    media_url?: string
    permalink: string
    thumbnail_url?: string
    timestamp: string
    alt_text?: string
    children?: { data: IgChild[] }
}

/** A post as the API publishes it. */
export interface InstagramPost {
    id: string
    permalink: string
    /** Instagram's own: IMAGE, VIDEO, REELS or CAROUSEL_ALBUM. */
    mediaType: string
    /** The post's first still image (a video's poster frame). */
    imageUrl: string
    /** Instagram's alt text for the post, or empty. Never made up. */
    alt: string
    /** The caption without a trailing block of hashtags, or empty. */
    caption: string
    /** When it was posted, ISO 8601 in UTC. */
    takenAt: string
}

/**
 * Every still image a post contributes, in order.
 *
 * - A VIDEO or REELS post uses `thumbnail_url`: its `media_url` is an MP4.
 * - A carousel's own `media_url` is only its first child, so the children are
 *   read one by one.
 * - Video children of a carousel are skipped, so a carousel of nothing but
 *   video yields nothing.
 */
export function imageUrlsFor(post: IgMedia): string[] {
    if (post.media_type === 'CAROUSEL_ALBUM' && post.children?.data?.length) {
        return post.children.data
            .filter((child) => child.media_type === 'IMAGE' && child.media_url)
            .map((child) => child.media_url as string)
    }

    const single =
        post.media_type === 'VIDEO' || post.media_type === 'REELS'
            ? (post.thumbnail_url ?? post.media_url)
            : post.media_url

    return single ? [single] : []
}

/**
 * The caption without a trailing block of two or more hashtags. A single
 * trailing hashtag is usually part of the sentence, and hashtags anywhere
 * else are left alone. Emoji and line breaks are kept exactly.
 */
export function tidyCaption(caption: string | null | undefined): string {
    if (!caption) return ''
    return caption.replace(/(\s*#[\wÀ-ɏ]+){2,}\s*$/u, '').trim()
}

/**
 * Instagram's own alt text, or empty. Empty is deliberate: alt text guessed
 * from the caption is confidently wrong, which is worse than none, and the
 * caption is shown as text beside the image anyway.
 */
export function altFor(alt: string | null | undefined): string {
    return alt?.trim() ?? ''
}

/**
 * The published post, or null for one with no still image (a carousel of
 * only video). Instagram writes timestamps as `2026-08-04T16:50:08+0000`;
 * they are published in UTC.
 */
export function toPost(media: IgMedia): InstagramPost | null {
    const [imageUrl] = imageUrlsFor(media)
    if (!imageUrl) return null
    const takenAt = new Date(
        media.timestamp.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'),
    )
    return {
        id: media.id,
        permalink: media.permalink,
        mediaType: media.media_type,
        imageUrl,
        alt: altFor(media.alt_text),
        caption: tidyCaption(media.caption),
        takenAt: Number.isNaN(takenAt.getTime())
            ? media.timestamp
            : takenAt.toISOString(),
    }
}

// ---------------------------------------------------------------------------
// The access token's life. A long-lived Instagram token lasts 60 days and
// can be refreshed once it is a day old; each refresh starts a new 60 days.
// An expired token can't be refreshed: it has to be issued again by hand.
// ---------------------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000

/** How long a token is assumed to last when Instagram hasn't said. */
export const TOKEN_LIFETIME_MS = 60 * DAY_MS
/** Instagram refuses to refresh a token younger than this. */
export const REFRESH_MIN_AGE_MS = DAY_MS
/** How often a token is refreshed once it has been refreshed before. */
export const REFRESH_INTERVAL_MS = 7 * DAY_MS
/** Below this much time left, every use logs a warning. */
export const EXPIRY_WARNING_MS = 7 * DAY_MS

/** A stored credential for an outside account. */
export interface StoredToken {
    /** Whose token: `instagram`. */
    provider: string
    accessToken: string
    /**
     * A hash of the token configured in the environment when this one was
     * adopted. When the configured token changes (re-issued by hand), the
     * server adopts the new one.
     */
    seedHash: string
    /** When this token was adopted or last refreshed. */
    obtainedAt: Date
    expiresAt: Date
    /** When it was last refreshed, or null if never. */
    refreshedAt: Date | null
}

/**
 * Whether to refresh now. The first refresh comes as soon as Instagram allows
 * (a day after adoption), because a token set by hand may be older than the
 * server knows, and a refresh says when it really expires. After that, weekly,
 * so a token never gets within 50 days of expiring.
 */
export function refreshDue(token: StoredToken, now: Date): boolean {
    const age = now.getTime() - token.obtainedAt.getTime()
    if (age < REFRESH_MIN_AGE_MS) return false
    return token.refreshedAt === null || age >= REFRESH_INTERVAL_MS
}

/** Whole days left before the token expires; negative once it has. */
export function daysLeft(token: StoredToken, now: Date): number {
    return Math.floor((token.expiresAt.getTime() - now.getTime()) / DAY_MS)
}

/** Whether it's close enough to expiry to warn about. */
export function expiresSoon(token: StoredToken, now: Date): boolean {
    return token.expiresAt.getTime() - now.getTime() < EXPIRY_WARNING_MS
}
