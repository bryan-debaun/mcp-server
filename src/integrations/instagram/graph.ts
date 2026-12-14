// The Instagram Graph API, as far as #286 uses it: who a token belongs to,
// the account's recent media, and refreshing a long-lived token.
//
// The token travels in the query string, as Meta documents it, so nothing
// here logs a request URL: the catalogs' upstream helper does, which is why
// this doesn't use it. Meta's error bodies carry no token, and their code
// says what went wrong (190: the token was rejected), so they are logged.

import { SourceUnavailableError } from '../../domain/errors'
import type { IgMedia } from '../../domain/integrations/instagram'
import { logger } from '../../logger'

export const GRAPH_BASE = 'https://graph.instagram.com'
export const GRAPH_VERSION = 'v26.0'

/** What a post is read with. Children have no permalink: asking fails. */
export const MEDIA_FIELDS = [
    'id',
    'caption',
    'media_type',
    'media_url',
    'permalink',
    'thumbnail_url',
    'timestamp',
    'alt_text',
    'children{media_url,media_type}',
].join(',')

export interface InstagramGraph {
    /** The account the token belongs to. */
    me(token: string): Promise<{ userId: string; username: string }>
    /** The account's newest media, newest first. */
    recentMedia(token: string, limit: number): Promise<IgMedia[]>
    /** A new long-lived token, and how many seconds it lasts. */
    refresh(
        token: string,
    ): Promise<{ accessToken: string; expiresInSeconds: number }>
}

/** Instagram is down, refusing us, or answering something unexpected. */
export class InstagramUnavailableError extends SourceUnavailableError {
    constructor(
        readonly status?: number,
        readonly graphCode?: number,
    ) {
        super('Instagram is unavailable')
    }
}

/**
 * Instagram rejected the token (Graph error 190): expired, revoked, or the
 * app removed. Only a token issued again by hand fixes it.
 */
export class InstagramTokenRejectedError extends SourceUnavailableError {
    constructor() {
        super('Instagram rejected the access token')
    }
}

export interface GraphOptions {
    fetch?: typeof fetch
    baseUrl?: string
    timeoutMs?: number
}

export function createInstagramGraph(
    options: GraphOptions = {},
): InstagramGraph {
    const {
        fetch: doFetch = fetch,
        baseUrl = GRAPH_BASE,
        timeoutMs = 8000,
    } = options

    async function get<T>(
        path: string,
        token: string,
        params: Record<string, string> = {},
    ): Promise<T> {
        const url = new URL(`${baseUrl}/${path}`)
        for (const [k, v] of Object.entries(params)) {
            url.searchParams.set(k, v)
        }
        url.searchParams.set('access_token', token)

        let res: Response
        try {
            res = await doFetch(url, {
                headers: { Accept: 'application/json' },
                signal: AbortSignal.timeout(timeoutMs),
            })
        } catch (err) {
            logger.warn('instagram: graph API unreachable', {
                path,
                error: err instanceof Error ? err.name : String(err),
            })
            throw new InstagramUnavailableError()
        }

        const body: any = await res.json().catch(() => null)
        if (!res.ok) {
            const error = body?.error ?? {}
            logger.warn('instagram: graph API refused', {
                path,
                status: res.status,
                code: error.code,
                type: error.type,
                message: error.message,
            })
            if (error.code === 190) throw new InstagramTokenRejectedError()
            throw new InstagramUnavailableError(res.status, error.code)
        }
        if (body === null) throw new InstagramUnavailableError(res.status)
        return body as T
    }

    return {
        async me(token) {
            const me = await get<{ user_id?: string; username?: string }>(
                `${GRAPH_VERSION}/me`,
                token,
                { fields: 'user_id,username' },
            )
            return {
                userId: String(me.user_id ?? ''),
                username: me.username ?? '',
            }
        },

        async recentMedia(token, limit) {
            const page = await get<{ data?: IgMedia[] }>(
                `${GRAPH_VERSION}/me/media`,
                token,
                { fields: MEDIA_FIELDS, limit: String(limit) },
            )
            return page.data ?? []
        },

        async refresh(token) {
            const fresh = await get<{
                access_token?: string
                expires_in?: number
            }>('refresh_access_token', token, {
                grant_type: 'ig_refresh_token',
            })
            if (!fresh.access_token || !fresh.expires_in) {
                throw new InstagramUnavailableError()
            }
            return {
                accessToken: fresh.access_token,
                expiresInSeconds: fresh.expires_in,
            }
        },
    }
}
