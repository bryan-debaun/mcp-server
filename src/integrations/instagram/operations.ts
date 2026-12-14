// Recent Instagram posts and the token behind them (#286). The use cases for
// both the read route and the refresh route.
//
// The token's life: the one configured in the environment is adopted on
// first use (after checking it belongs to INSTAGRAM_USER_ID), stored
// encrypted, and refreshed as `refreshDue` says, on a read or through the
// refresh route. A configured token that changes (re-issued by hand) is
// adopted in place of the stored one.
//
// Failures are loud where someone will see them: a failed refresh is a
// logged error (so Sentry), the refresh route answers 503 (so the scheduled
// workflow goes red), and less than a week left is an error once a day. A
// read keeps serving with the old token while it's still valid.

import { createHash } from 'node:crypto'
import type { Clock } from '../../domain/catalog-repository'
import { SourceUnavailableError } from '../../domain/errors'
import {
    daysLeft,
    expiresSoon,
    type InstagramPost,
    refreshDue,
    type StoredToken,
    TOKEN_LIFETIME_MS,
    toPost,
} from '../../domain/integrations/instagram'
import type { IntegrationTokenRepository } from '../../domain/integrations/token-repository'
import { logger } from '../../logger'
import { type InstagramGraph, InstagramTokenRejectedError } from './graph'

export const PROVIDER = 'instagram'
/** Posts fetched per read; a request asks for up to this many. */
export const MAX_POSTS = 12
/** How long a read is served from memory. */
export const CACHE_MS = 15 * 60 * 1000

/** The configured token and the account it must belong to. */
export interface InstagramSettings {
    seedToken: string
    userId: string
}

export interface TokenStatus {
    /** Whether this call refreshed the token. */
    refreshed: boolean
    obtainedAt: string
    expiresAt: string
    daysLeft: number
}

export interface InstagramOperations {
    /** The newest posts with a still image, newest first. */
    recent(limit: number): Promise<{ posts: InstagramPost[] }>
    /** Refresh the token if it's due; fails if the refresh does. */
    refresh(): Promise<TokenStatus>
}

export interface InstagramDependencies {
    /** Null when Instagram isn't configured: every call is a 503. */
    settings: InstagramSettings | null
    tokens: IntegrationTokenRepository
    graph: InstagramGraph
    clock: Clock
}

const hash = (token: string) => createHash('sha256').update(token).digest('hex')

export function createInstagramOperations(
    deps: InstagramDependencies,
): InstagramOperations {
    const { settings, tokens, graph, clock } = deps

    function configured(): InstagramSettings {
        if (!settings) {
            throw new SourceUnavailableError('Instagram is not configured')
        }
        return settings
    }

    /** Store the configured token, once Instagram confirms whose it is. */
    async function adopt(s: InstagramSettings): Promise<StoredToken> {
        const me = await graph.me(s.seedToken)
        if (me.userId !== s.userId) {
            logger.error(
                'instagram: INSTAGRAM_ACCESS_TOKEN belongs to another account; swap the token and INSTAGRAM_USER_ID together',
                { expectedUserId: s.userId, tokenUserId: me.userId },
            )
            throw new SourceUnavailableError(
                'The Instagram token belongs to another account',
            )
        }
        const now = clock()
        const token = await tokens.save({
            provider: PROVIDER,
            accessToken: s.seedToken,
            seedHash: hash(s.seedToken),
            obtainedAt: now,
            expiresAt: new Date(now.getTime() + TOKEN_LIFETIME_MS),
            refreshedAt: null,
        })
        logger.info('instagram: adopted the configured token', {
            username: me.username,
        })
        return token
    }

    async function current(): Promise<StoredToken> {
        const s = configured()
        const stored = await tokens.get(PROVIDER)
        if (stored && stored.seedHash === hash(s.seedToken)) return stored
        return adopt(s)
    }

    async function refreshNow(token: StoredToken): Promise<StoredToken> {
        const fresh = await graph.refresh(token.accessToken)
        const now = clock()
        const saved = await tokens.save({
            ...token,
            accessToken: fresh.accessToken,
            obtainedAt: now,
            expiresAt: new Date(now.getTime() + fresh.expiresInSeconds * 1000),
            refreshedAt: now,
        })
        logger.info('instagram: access token refreshed', {
            expiresAt: saved.expiresAt.toISOString(),
        })
        return saved
    }

    type Prepared = {
        token: StoredToken
        refreshed: boolean
        failure?: unknown
    }

    /** The token to use, refreshed first when due. Never throws for a refresh. */
    async function prepare(): Promise<Prepared> {
        const token = await current()
        if (!refreshDue(token, clock())) return { token, refreshed: false }
        try {
            return { token: await refreshNow(token), refreshed: true }
        } catch (failure) {
            logger.error(
                'instagram: token refresh failed',
                failure instanceof Error ? failure : { failure },
            )
            return { token, refreshed: false, failure }
        }
    }

    // Reads arrive together; one of them refreshes.
    let inflight: Promise<Prepared> | null = null
    let warnedOn: string | null = null

    async function ready(): Promise<Prepared> {
        inflight ??= prepare().finally(() => {
            inflight = null
        })
        const prepared = await inflight
        const now = clock()
        if (expiresSoon(prepared.token, now)) {
            const today = now.toISOString().slice(0, 10)
            if (warnedOn !== today) {
                warnedOn = today
                logger.error(
                    'instagram: the access token expires soon; if refreshing keeps failing, issue a new one (docs/runbooks/instagram.md)',
                    {
                        daysLeft: daysLeft(prepared.token, now),
                        expiresAt: prepared.token.expiresAt.toISOString(),
                    },
                )
            }
        }
        return prepared
    }

    let cache: { posts: InstagramPost[]; until: number } | null = null

    return {
        async recent(limit) {
            const count = Math.max(1, Math.min(MAX_POSTS, Math.floor(limit)))
            const now = clock().getTime()
            if (cache && cache.until > now) {
                return { posts: cache.posts.slice(0, count) }
            }
            const { token } = await ready()
            let media: Awaited<ReturnType<InstagramGraph['recentMedia']>>
            try {
                media = await graph.recentMedia(token.accessToken, MAX_POSTS)
            } catch (err) {
                if (err instanceof InstagramTokenRejectedError) {
                    logger.error(
                        'instagram: the access token was rejected; issue a new one (docs/runbooks/instagram.md)',
                        err,
                    )
                }
                throw err
            }
            const posts = media
                .map(toPost)
                .filter((post): post is InstagramPost => post !== null)
            cache = { posts, until: now + CACHE_MS }
            return { posts: posts.slice(0, count) }
        },

        async refresh() {
            const { token, refreshed, failure } = await ready()
            if (failure) throw failure
            const now = clock()
            return {
                refreshed,
                obtainedAt: token.obtainedAt.toISOString(),
                expiresAt: token.expiresAt.toISOString(),
                daysLeft: daysLeft(token, now),
            }
        },
    }
}
