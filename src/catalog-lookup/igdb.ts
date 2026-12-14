// Games from IGDB (#285). IGDB authenticates with a Twitch app: the client id
// and secret buy an app token (client credentials, about 60 days), which
// this keeps and renews. IGDB allows 4 requests a second.
//   https://api-docs.igdb.com/#getting-started

import {
    NotFoundError,
    SourceUnavailableError,
    ValidationError,
} from '../domain/errors'
import {
    type CatalogSource,
    type DraftPlatform,
    SUGGESTION_LIMIT,
    type Suggestion,
    type VideoGameDraft,
} from './domain'
import { type Fetch, type Upstream, UpstreamStatusError } from './upstream'

const GAMES = 'https://api.igdb.com/v4/games'
const TOKEN = 'https://id.twitch.tv/oauth2/token'
const IMAGES = 'https://images.igdb.com/igdb/image/upload'
const PAGE = 'https://www.igdb.com/games'

export interface IgdbGame {
    id: number
    name: string
    slug?: string
    summary?: string
    /** Unix seconds. */
    first_release_date?: number
    cover?: { image_id: string }
    platforms?: { name: string }[]
    involved_companies?: { company: { name: string }; developer: boolean }[]
}

const imageUrl = (size: string, game: IgdbGame) =>
    game.cover ? `${IMAGES}/t_${size}/${game.cover.image_id}.jpg` : null

const isoFromUnix = (seconds: number | undefined) =>
    seconds === undefined
        ? null
        : new Date(seconds * 1000).toISOString().slice(0, 10)

const developersOf = (game: IgdbGame) =>
    (game.involved_companies ?? [])
        .filter((c) => c.developer)
        .map((c) => c.company.name)

const pageOf = (game: IgdbGame) =>
    game.slug ? `${PAGE}/${game.slug}` : `${PAGE}/${game.id}`

/** IGDB's platforms as the library records them; the rest are dropped. */
export function platformOf(name: string): DraftPlatform | null {
    if (/playstation/i.test(name)) return 'PlayStation'
    if (/xbox/i.test(name)) return 'Xbox'
    if (/^(PC \(Microsoft Windows\)|Mac|Linux)$/i.test(name)) return 'PC'
    return null
}

export function toGameSuggestions(games: IgdbGame[]): Suggestion[] {
    return games.slice(0, SUGGESTION_LIMIT).map((g) => {
        const released = isoFromUnix(g.first_release_date)
        return {
            lookupId: String(g.id),
            title: g.name,
            year: released ? Number(released.slice(0, 4)) : null,
            credit: developersOf(g).join(', ') || null,
            imageUrl: imageUrl('thumb', g),
            source: { name: 'IGDB', id: String(g.id), url: pageOf(g) },
        }
    })
}

export function toGameDraft(game: IgdbGame): VideoGameDraft {
    const platforms = new Set<DraftPlatform>()
    for (const p of game.platforms ?? []) {
        const platform = platformOf(p.name)
        if (platform) platforms.add(platform)
    }
    return {
        title: game.name,
        description: game.summary?.trim() || null,
        releasedAt: isoFromUnix(game.first_release_date),
        igdbId: String(game.id),
        platforms: [...platforms],
        developers: developersOf(game),
        coverUrl: imageUrl('cover_big', game),
        source: { name: 'IGDB', id: String(game.id), url: pageOf(game) },
    }
}

/** A search term inside IGDB's query language's double quotes. */
export function quoted(text: string): string {
    return `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

const FIELDS =
    'name,slug,first_release_date,cover.image_id,involved_companies.company.name,involved_companies.developer'

export interface TwitchCredentials {
    clientId?: string
    clientSecret?: string
}

/**
 * The Twitch app token, fetched when first needed and again when it is a
 * day from expiring or IGDB refuses it.
 */
export function createTwitchToken(
    credentials: TwitchCredentials,
    doFetch: Fetch = fetch,
    now: () => number = Date.now,
) {
    let current: { token: string; expires: number } | null = null
    return {
        async get(): Promise<string> {
            const { clientId, clientSecret } = credentials
            if (!clientId || !clientSecret) {
                throw new SourceUnavailableError(
                    'IGDB is not configured (TWITCH_CLIENT_ID, TWITCH_CLIENT_SECRET)',
                )
            }
            if (current && current.expires > now()) return current.token
            const params = new URLSearchParams({
                client_id: clientId,
                client_secret: clientSecret,
                grant_type: 'client_credentials',
            })
            let res: Response
            try {
                res = await doFetch(`${TOKEN}?${params}`, {
                    method: 'POST',
                    signal: AbortSignal.timeout(8000),
                })
            } catch {
                throw new SourceUnavailableError('IGDB is unavailable')
            }
            if (!res.ok) {
                throw new SourceUnavailableError(
                    `IGDB is unavailable (Twitch token ${res.status})`,
                )
            }
            const body = (await res.json()) as {
                access_token: string
                expires_in: number
            }
            const day = 24 * 3600
            current = {
                token: body.access_token,
                expires: now() + Math.max(body.expires_in - day, 60) * 1000,
            }
            return current.token
        },
        forget() {
            current = null
        },
    }
}

export function createIgdbSource(
    upstream: Upstream,
    credentials: TwitchCredentials,
    token = createTwitchToken(credentials),
): CatalogSource<VideoGameDraft> {
    async function query(body: string): Promise<IgdbGame[]> {
        const send = async () =>
            upstream.json<IgdbGame[]>(GAMES, {
                method: 'POST',
                headers: {
                    'Client-ID': credentials.clientId ?? '',
                    Authorization: `Bearer ${await token.get()}`,
                    'Content-Type': 'text/plain',
                },
                body,
            })
        try {
            return await send()
        } catch (err) {
            // A revoked or expired token: buy another, once.
            if (!(err instanceof UpstreamStatusError && err.status === 401)) {
                throw err
            }
            token.forget()
            return send()
        }
    }
    return {
        async suggest(text) {
            return toGameSuggestions(
                await query(
                    `search ${quoted(text)}; fields ${FIELDS}; where version_parent = null; limit ${SUGGESTION_LIMIT};`,
                ),
            )
        },
        async lookup(id) {
            if (!/^\d+$/.test(id)) {
                throw new ValidationError(`Invalid IGDB id: ${id}`)
            }
            const [game] = await query(
                `fields ${FIELDS},summary,platforms.name; where id = ${id};`,
            )
            if (!game) throw new NotFoundError('Video game', id)
            return toGameDraft(game)
        },
    }
}
