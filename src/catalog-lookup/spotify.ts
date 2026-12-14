// A Spotify album's barcode (#284), so an album found by its Spotify link can
// be matched to MusicBrainz. Catalog reads need only an app token (the client
// credentials grant), not the user's refresh token the player uses, so a
// lookup can never disturb the now-playing adapter's session.
//   https://developer.spotify.com/documentation/web-api/tutorials/client-credentials-flow
//   https://developer.spotify.com/documentation/web-api/reference/get-an-album

import { normalizeBarcode } from '../domain/barcode'
import { SourceUnavailableError } from '../domain/errors'
import { type Fetch, type Upstream, UpstreamStatusError } from './upstream'

const TOKEN = 'https://accounts.spotify.com/api/token'
const ALBUMS = 'https://api.spotify.com/v1/albums'

export interface SpotifyCredentials {
    clientId?: string
    clientSecret?: string
}

/** The barcode of the Spotify album with this id, or null when it has none. */
export type SpotifyBarcodes = (albumId: string) => Promise<string | null>

/**
 * The app token, fetched when first needed and again a minute before it
 * expires (they last an hour) or when Spotify refuses it.
 */
export function createSpotifyAppToken(
    credentials: SpotifyCredentials,
    doFetch: Fetch = fetch,
    now: () => number = Date.now,
) {
    let current: { token: string; expires: number } | null = null
    return {
        async get(): Promise<string> {
            const { clientId, clientSecret } = credentials
            if (!clientId || !clientSecret) {
                throw new SourceUnavailableError(
                    'Spotify is not configured (SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET)',
                )
            }
            if (current && current.expires > now()) return current.token
            const basic = Buffer.from(`${clientId}:${clientSecret}`).toString(
                'base64',
            )
            let res: Response
            try {
                res = await doFetch(TOKEN, {
                    method: 'POST',
                    headers: {
                        Authorization: `Basic ${basic}`,
                        'Content-Type': 'application/x-www-form-urlencoded',
                    },
                    body: 'grant_type=client_credentials',
                    signal: AbortSignal.timeout(8000),
                })
            } catch {
                throw new SourceUnavailableError('Spotify is unavailable')
            }
            if (!res.ok) {
                throw new SourceUnavailableError(
                    `Spotify is unavailable (token ${res.status})`,
                )
            }
            const body = (await res.json()) as {
                access_token: string
                expires_in: number
            }
            current = {
                token: body.access_token,
                expires: now() + Math.max(body.expires_in - 60, 30) * 1000,
            }
            return current.token
        },
        forget() {
            current = null
        },
    }
}

export function createSpotifyBarcodes(
    upstream: Upstream,
    token: ReturnType<typeof createSpotifyAppToken>,
): SpotifyBarcodes {
    return async (albumId) => {
        const send = async () =>
            upstream.json<{ external_ids?: { upc?: string } }>(
                `${ALBUMS}/${encodeURIComponent(albumId)}`,
                { headers: { Authorization: `Bearer ${await token.get()}` } },
                { entity: 'Album', id: albumId },
            )
        let album: Awaited<ReturnType<typeof send>>
        try {
            album = await send()
        } catch (err) {
            // A revoked or expired token: buy another, once.
            if (!(err instanceof UpstreamStatusError && err.status === 401)) {
                throw err
            }
            token.forget()
            album = await send()
        }
        const upc = album.external_ids?.upc
        return upc ? normalizeBarcode(upc) : null
    }
}
