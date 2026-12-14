import { config } from '../../config'
import { bareSpotifyId } from '../../domain/spotify'
import { setPlayback } from '../../http/playback-store'
import { logger } from '../../logger'

const TOKEN_ENDPOINT = 'https://accounts.spotify.com/api/token'
const API_BASE = 'https://api.spotify.com/v1'

let cachedAccessToken: string | null = null
let tokenExpiresAt = 0 // epoch ms
let pollHandle: NodeJS.Timeout | null = null

// Runtime override for the refresh token (e.g. seeded via the admin OAuth
// callback after startup). When set it takes precedence over the startup
// config value, so a freshly-seeded token is used without a restart.
let refreshTokenOverride: string | null = null

/** Spotify is missing a client id, client secret or refresh token. */
export class SpotifyNotConfiguredError extends Error {
    constructor() {
        super('Spotify credentials not configured')
        this.name = 'SpotifyNotConfiguredError'
    }
}

/**
 * Spotify answered with an error, from its token endpoint or its Web API.
 * The status is Spotify's, so it is deliberately not called `status`: the
 * route layer would answer with it, and Spotify's 400 is our 502.
 */
export class SpotifyRequestError extends Error {
    constructor(
        message: string,
        readonly spotifyStatus: number,
    ) {
        super(message)
        this.name = 'SpotifyRequestError'
    }
}

function nowMs() {
    return Date.now()
}

/** The active refresh token: a runtime override wins over the startup config. */
function currentRefreshToken(): string | undefined {
    return refreshTokenOverride ?? config.spotify.refreshToken
}

/** Whether the adapter has all credentials it needs to run (override-aware). */
export function isSpotifyConfigured(): boolean {
    return Boolean(
        config.spotify.clientId &&
            config.spotify.clientSecret &&
            currentRefreshToken(),
    )
}

/**
 * Seed/replace the refresh token at runtime and invalidate the cached access
 * token so the next call re-authenticates with the new token. Used by the admin
 * OAuth-callback endpoint instead of mutating process.env (which the adapter
 * never reads).
 */
export function setSpotifyRefreshToken(token: string): void {
    refreshTokenOverride = token
    cachedAccessToken = null
    tokenExpiresAt = 0
    clearRecentlyPlayedCache()
}

async function refreshAccessToken(): Promise<string> {
    const clientId = config.spotify.clientId
    const clientSecret = config.spotify.clientSecret
    const refreshToken = currentRefreshToken()

    if (!clientId || !clientSecret || !refreshToken)
        throw new SpotifyNotConfiguredError()

    const auth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64')
    const body = new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
    })

    const res = await fetch(TOKEN_ENDPOINT, {
        method: 'POST',
        headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: body.toString(),
    })

    if (!res.ok) {
        const txt = await res.text()
        throw new SpotifyRequestError(
            `Spotify token refresh failed: ${res.status} ${txt}`,
            res.status,
        )
    }

    const json: any = await res.json()
    cachedAccessToken = json.access_token
    const expiresIn = Number(json.expires_in || 3600)
    tokenExpiresAt = nowMs() + (expiresIn - 30) * 1000 // refresh a bit early
    return cachedAccessToken as string
}

async function getAccessToken(): Promise<string> {
    if (cachedAccessToken && nowMs() < tokenExpiresAt) return cachedAccessToken
    return await refreshAccessToken()
}

async function fetchSpotifyApi(path: string, opts: RequestInit = {}) {
    const token = await getAccessToken()
    const res = await fetch(`${API_BASE}${path}`, {
        ...opts,
        headers: {
            ...(opts.headers || {}),
            Authorization: `Bearer ${token}`,
        },
    })
    return res
}

async function fetchCurrentlyPlaying(): Promise<void> {
    try {
        const res = await fetchSpotifyApi('/me/player/currently-playing')
        if (res.status === 204) {
            // no content — not playing
            setPlayback({ is_playing: false, track: null })
            return
        }
        if (!res.ok) {
            throw new Error(`spotify currently-playing ${res.status}`)
        }
        const j: any = await res.json()
        // Map Spotify response to PlaybackState partial
        const item = j.item
        const track = item
            ? {
                  id: item.id,
                  title: item.name,
                  artists: item.artists.map((a: any) => a.name),
                  album: item.album?.name ?? null,
                  albumId: bareSpotifyId(item.album?.id),
                  duration_ms: item.duration_ms,
              }
            : null

        const device = j.device
            ? {
                  id: j.device.id,
                  name: j.device.name,
                  volume_percent: j.device.volume_percent,
              }
            : null

        setPlayback({
            is_playing: j.is_playing,
            progress_ms: j.progress_ms ?? null,
            track,
            device,
            repeat_state: j.repeat_state ?? null,
            shuffle_state: j.shuffle_state ?? null,
        })
    } catch (err) {
        logger.error('spotify-adapter: failed to fetch currently-playing', err)
    }
}

export async function getLikedTracks(limit = 20, offset = 0): Promise<any> {
    const res = await fetchSpotifyApi(
        `/me/tracks?limit=${limit}&offset=${offset}`,
    )
    if (!res.ok) {
        throw new SpotifyRequestError(
            `spotify liked tracks failed: ${res.status}`,
            res.status,
        )
    }
    return res.json()
}

export async function getPlaylists(limit = 20, offset = 0): Promise<any> {
    const res = await fetchSpotifyApi(
        `/me/playlists?limit=${limit}&offset=${offset}`,
    )
    if (!res.ok) {
        throw new SpotifyRequestError(
            `spotify playlists failed: ${res.status}`,
            res.status,
        )
    }
    return res.json()
}

/** A track as the site shows it, plus when it was played. */
export interface RecentlyPlayedTrack {
    /** Spotify's track id (for an `open.spotify.com/track/` link); `null` for a local file. */
    id: string | null
    title: string
    artists: string[]
    album: string | null
    /** Spotify's id for the album, to match one in the library; null when it has none. */
    albumId: string | null
    playedAt: string
}

/** Spotify's maximum page size for recently played tracks. */
export const RECENTLY_PLAYED_MAX = 50

/** History changes slowly, and the website polls it through one edge cache. */
const RECENTLY_PLAYED_TTL_MS = 60_000

let recentlyPlayedCache: { at: number; tracks: RecentlyPlayedTrack[] } | null =
    null

/**
 * The tracks played most recently, newest first (#258). Only the id, title,
 * artists, album (name and id) and play time leave this function: no
 * context, no device.
 *
 * One fetch of Spotify's full page is cached for a minute and sliced per
 * request, so every `limit` shares it. Throws {@link SpotifyNotConfiguredError}
 * or {@link SpotifyRequestError}; a network failure surfaces as fetch's
 * `TypeError`.
 */
export async function getRecentlyPlayed(
    limit: number,
): Promise<RecentlyPlayedTrack[]> {
    if (
        !recentlyPlayedCache ||
        nowMs() - recentlyPlayedCache.at >= RECENTLY_PLAYED_TTL_MS
    ) {
        const res = await fetchSpotifyApi(
            `/me/player/recently-played?limit=${RECENTLY_PLAYED_MAX}`,
        )
        if (!res.ok) {
            throw new SpotifyRequestError(
                `spotify recently-played failed: ${res.status}`,
                res.status,
            )
        }
        const json: any = await res.json()
        const tracks = (Array.isArray(json?.items) ? json.items : [])
            .filter((i: any) => i?.track?.name && i?.played_at)
            .map(
                (i: any): RecentlyPlayedTrack => ({
                    id: typeof i.track.id === 'string' ? i.track.id : null,
                    title: i.track.name,
                    artists: (i.track.artists ?? []).map((a: any) => a.name),
                    album: i.track.album?.name ?? null,
                    albumId: bareSpotifyId(i.track.album?.id),
                    playedAt: i.played_at,
                }),
            )
            .sort(
                (a: RecentlyPlayedTrack, b: RecentlyPlayedTrack) =>
                    Date.parse(b.playedAt) - Date.parse(a.playedAt),
            )
        recentlyPlayedCache = { at: nowMs(), tracks }
    }
    return recentlyPlayedCache.tracks.slice(0, limit)
}

/** Forget the cached history (tests, and a newly seeded token). */
export function clearRecentlyPlayedCache(): void {
    recentlyPlayedCache = null
}

export async function startSpotifyAdapter() {
    if (!isSpotifyConfigured()) return

    // Prime a token so errors are visible on startup
    try {
        await getAccessToken()
    } catch (err) {
        logger.error('spotify-adapter: failed to refresh token on startup', err)
    }

    const intervalMs = config.spotify.pollIntervalMs
    if (pollHandle) clearInterval(pollHandle)
    // Immediately fetch once, then poll
    await fetchCurrentlyPlaying()
    pollHandle = setInterval(fetchCurrentlyPlaying, intervalMs)
    logger.info('spotify-adapter: started polling (interval ms)', intervalMs)
}

export async function stopSpotifyAdapter() {
    if (pollHandle) {
        clearInterval(pollHandle)
        pollHandle = null
    }
}
