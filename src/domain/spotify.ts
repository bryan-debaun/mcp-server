// A Spotify id, from whatever a person pastes (#279): the bare id, a
// `spotify:album:…` URI, or an open.spotify.com link (with or without a
// locale segment and a `?si=` share token). Stored as the bare id.

import { ValidationError } from './errors'

/** What a Spotify id names. */
export type SpotifyType = 'album' | 'artist'

const ID = '[0-9A-Za-z]{22}'
const BARE = new RegExp(`^${ID}$`)

/**
 * A Spotify id exactly as Spotify sends it, or `null`: for ids read from
 * Spotify's own responses (#219 on the website), where a missing or odd value
 * means "none" rather than an error.
 */
export function bareSpotifyId(value: unknown): string | null {
    return typeof value === 'string' && BARE.test(value) ? value : null
}

/** The bare id in `value`, or a `ValidationError`. */
export function spotifyId(value: string, type: SpotifyType): string {
    const text = value.trim()
    if (BARE.test(text)) return text

    const uri = new RegExp(`^spotify:${type}:(${ID})$`).exec(text)
    if (uri) return uri[1]

    let url: URL | undefined
    try {
        url = new URL(text)
    } catch {
        url = undefined
    }
    if (url?.protocol === 'https:' && url.hostname === 'open.spotify.com') {
        const path = new RegExp(
            `^(?:/intl-[A-Za-z]{2}(?:-[A-Za-z]{2})?)?/${type}/(${ID})/?$`,
        ).exec(url.pathname)
        if (path) return path[1]
    }
    throw new ValidationError(
        `Invalid spotifyId: expected a Spotify ${type} id, URI or open.spotify.com link`,
    )
}
