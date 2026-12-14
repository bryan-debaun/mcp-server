/**
 * Unit tests for the Spotify adapter using mocked global fetch.
 *
 * Covers:
 * - fetchCurrentlyPlaying: 204 (nothing playing), 200 with full track payload,
 *   200 with null item, non-ok API error (no crash)
 * - refreshAccessToken: failure path (throws correctly)
 * - getLikedTracks: happy path and API error
 * - getPlaylists: happy path
 * - startSpotifyAdapter: disabled when config.spotify.enabled = false
 * - getRecentlyPlayed: mapping, newest-first order, the one-minute cache,
 *   unconfigured and failed calls
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
    clearRecentlyPlayedCache,
    getLikedTracks,
    getPlaylists,
    getRecentlyPlayed,
    SpotifyNotConfiguredError,
    SpotifyRequestError,
    startSpotifyAdapter,
    stopSpotifyAdapter,
} from '../../src/adapters/spotify/spotify-adapter'
import { config } from '../../src/config'
import { getPlayback, setPlayback } from '../../src/http/playback-store'
import { logger } from '../../src/logger'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Build a mock fetch that routes by URL substring. Token endpoint always resolves
 *  unless `tokenOk` is false, allowing separation of token vs API failures. */
function makeFetch(
    apiRoute: string,
    apiResponse: { ok: boolean; status: number; body?: any },
    tokenOk = true,
) {
    return vi.fn().mockImplementation(async (url: string) => {
        const u = url.toString()
        if (u.includes('accounts.spotify.com')) {
            if (!tokenOk) {
                return {
                    ok: false,
                    status: 401,
                    text: async () => 'Unauthorized',
                    json: async () => ({}),
                }
            }
            return {
                ok: true,
                status: 200,
                text: async () => '',
                json: async () => ({
                    access_token: 'tok-test',
                    expires_in: 3600,
                }),
            }
        }
        if (u.includes(apiRoute)) {
            const { ok, status, body } = apiResponse
            return {
                ok,
                status,
                text: async () => '',
                json: async () => body ?? {},
            }
        }
        return {
            ok: false,
            status: 404,
            text: async () => 'not found',
            json: async () => ({}),
        }
    })
}

const TRACK_PAYLOAD = {
    is_playing: true,
    progress_ms: 12345,
    repeat_state: 'off',
    shuffle_state: false,
    item: {
        id: 'track-1',
        name: 'Test Track',
        artists: [{ name: 'Artist A' }, { name: 'Artist B' }],
        album: { id: '1DFixLWuPkv3KT3TnV35m3', name: 'Test Album' },
        duration_ms: 200000,
    },
    device: { id: 'dev-1', name: 'My Speaker', volume_percent: 80 },
}

// ---------------------------------------------------------------------------
// Setup / teardown
// ---------------------------------------------------------------------------

const origEnabled = config.spotify.enabled
const origClientId = config.spotify.clientId
const origClientSecret = config.spotify.clientSecret
const origRefreshToken = config.spotify.refreshToken

beforeEach(() => {
    config.spotify.enabled = true
    config.spotify.clientId = 'test-cid'
    config.spotify.clientSecret = 'test-csecret'
    config.spotify.refreshToken = 'test-rtoken'
    // Reset playback to a known baseline
    setPlayback({
        is_playing: false,
        track: null,
        progress_ms: null,
        device: null,
        repeat_state: null,
        shuffle_state: null,
    })
})

afterEach(() => {
    config.spotify.enabled = origEnabled
    config.spotify.clientId = origClientId
    config.spotify.clientSecret = origClientSecret
    config.spotify.refreshToken = origRefreshToken
    vi.unstubAllGlobals()
    vi.useRealTimers()
    stopSpotifyAdapter()
    clearRecentlyPlayedCache()
})

// ---------------------------------------------------------------------------
// fetchCurrentlyPlaying (exercised via startSpotifyAdapter)
// ---------------------------------------------------------------------------

describe('fetchCurrentlyPlaying', () => {
    it('sets is_playing:false and clears track on 204 (nothing playing)', async () => {
        setPlayback({
            is_playing: true,
            track: {
                id: 'x',
                title: 'X',
                artists: ['A'],
                album: null,
                duration_ms: 1000,
            },
        })

        vi.stubGlobal(
            'fetch',
            makeFetch('me/player/currently-playing', { ok: true, status: 204 }),
        )

        await startSpotifyAdapter()

        const state = getPlayback()
        expect(state.is_playing).toBe(false)
        expect(state.track).toBeNull()
    })

    it('maps a full Spotify currently-playing payload to PlaybackState', async () => {
        vi.stubGlobal(
            'fetch',
            makeFetch('me/player/currently-playing', {
                ok: true,
                status: 200,
                body: TRACK_PAYLOAD,
            }),
        )

        await startSpotifyAdapter()

        const state = getPlayback()
        expect(state.is_playing).toBe(true)
        expect(state.progress_ms).toBe(12345)
        expect(state.repeat_state).toBe('off')
        expect(state.shuffle_state).toBe(false)
        expect(state.track).toEqual({
            id: 'track-1',
            title: 'Test Track',
            artists: ['Artist A', 'Artist B'],
            album: 'Test Album',
            albumId: '1DFixLWuPkv3KT3TnV35m3',
            duration_ms: 200000,
        })
        expect(state.device).toEqual({
            id: 'dev-1',
            name: 'My Speaker',
            volume_percent: 80,
        })
    })

    it('sets track:null when item is null in the response', async () => {
        const payload = { ...TRACK_PAYLOAD, item: null, is_playing: true }
        vi.stubGlobal(
            'fetch',
            makeFetch('me/player/currently-playing', {
                ok: true,
                status: 200,
                body: payload,
            }),
        )

        await startSpotifyAdapter()

        const state = getPlayback()
        expect(state.track).toBeNull()
        expect(state.is_playing).toBe(true)
    })

    it('logs error and does not crash on non-ok API response', async () => {
        vi.stubGlobal(
            'fetch',
            makeFetch('me/player/currently-playing', {
                ok: false,
                status: 503,
            }),
        )
        const spy = vi.spyOn(logger, 'error').mockImplementation(() => {})

        await expect(startSpotifyAdapter()).resolves.not.toThrow()

        expect(spy).toHaveBeenCalledWith(
            expect.stringContaining('spotify-adapter'),
            expect.any(Error),
        )
        spy.mockRestore()
    })
})

// ---------------------------------------------------------------------------
// refreshAccessToken failure
// ---------------------------------------------------------------------------

describe('refreshAccessToken', () => {
    it('getLikedTracks throws when token refresh returns non-ok', async () => {
        // Advance time past token expiry to force a refresh attempt
        vi.useFakeTimers()
        vi.setSystemTime(Date.now() + 2 * 60 * 60 * 1000) // +2h

        vi.stubGlobal(
            'fetch',
            makeFetch(
                'me/tracks',
                { ok: true, status: 200, body: { items: [] } },
                false,
            ),
        )

        await expect(getLikedTracks()).rejects.toThrow(
            'Spotify token refresh failed: 401',
        )
    })
})

// ---------------------------------------------------------------------------
// getLikedTracks
// ---------------------------------------------------------------------------

describe('getLikedTracks', () => {
    it('returns items from Spotify liked tracks endpoint', async () => {
        const body = {
            items: [{ track: { id: '1', name: 'A' } }],
            total: 1,
            limit: 20,
            offset: 0,
        }
        vi.stubGlobal(
            'fetch',
            makeFetch('me/tracks', { ok: true, status: 200, body }),
        )

        const result = await getLikedTracks(20, 0)
        expect(result.items).toHaveLength(1)
        expect(result.total).toBe(1)
    })

    it('throws on non-ok liked tracks response', async () => {
        vi.stubGlobal(
            'fetch',
            makeFetch('me/tracks', { ok: false, status: 500 }),
        )

        await expect(getLikedTracks()).rejects.toThrow(
            'spotify liked tracks failed: 500',
        )
    })
})

// ---------------------------------------------------------------------------
// getPlaylists
// ---------------------------------------------------------------------------

describe('getPlaylists', () => {
    it('returns items from Spotify playlists endpoint', async () => {
        const body = {
            items: [{ id: 'pl1', name: 'My Playlist', tracks: { total: 10 } }],
            total: 1,
            limit: 20,
            offset: 0,
        }
        vi.stubGlobal(
            'fetch',
            makeFetch('me/playlists', { ok: true, status: 200, body }),
        )

        const result = await getPlaylists(20, 0)
        expect(result.items[0].name).toBe('My Playlist')
    })

    it('throws on non-ok playlists response', async () => {
        vi.stubGlobal(
            'fetch',
            makeFetch('me/playlists', { ok: false, status: 403 }),
        )

        await expect(getPlaylists()).rejects.toThrow(
            'spotify playlists failed: 403',
        )
    })
})

// ---------------------------------------------------------------------------
// startSpotifyAdapter guard
// ---------------------------------------------------------------------------

describe('startSpotifyAdapter', () => {
    it('does nothing when spotify is not configured (no refresh token)', async () => {
        // The adapter now derives "configured" from the live credentials
        // (override-aware) rather than a frozen startup `enabled` flag.
        config.spotify.refreshToken = undefined
        const spy = vi.fn()
        vi.stubGlobal('fetch', spy)

        await startSpotifyAdapter()

        expect(spy).not.toHaveBeenCalled()
    })
})

// ---------------------------------------------------------------------------
// getRecentlyPlayed (#258)
// ---------------------------------------------------------------------------

const played = (
    name: string,
    playedAt: string,
    album: any = { id: '1DFixLWuPkv3KT3TnV35m3', name: 'LP' },
) => ({
    played_at: playedAt,
    context: { type: 'playlist', uri: 'spotify:playlist:secret' },
    track: {
        id: name,
        name,
        artists: [{ name: 'Artist A' }, { name: 'Artist B' }],
        album,
        duration_ms: 1,
    },
})

describe('getRecentlyPlayed', () => {
    it('keeps only title, artists, album and play time, newest first', async () => {
        const fetch = makeFetch('me/player/recently-played', {
            ok: true,
            status: 200,
            body: {
                items: [
                    played('Older', '2026-12-13T10:00:00.000Z', null),
                    played('Newest', '2026-12-13T12:00:00.000Z'),
                    { played_at: '2026-12-13T11:00:00.000Z', track: null },
                ],
            },
        })
        vi.stubGlobal('fetch', fetch)

        expect(await getRecentlyPlayed(5)).toEqual([
            {
                id: 'Newest',
                title: 'Newest',
                artists: ['Artist A', 'Artist B'],
                album: 'LP',
                albumId: '1DFixLWuPkv3KT3TnV35m3',
                playedAt: '2026-12-13T12:00:00.000Z',
            },
            {
                id: 'Older',
                title: 'Older',
                artists: ['Artist A', 'Artist B'],
                album: null,
                albumId: null,
                playedAt: '2026-12-13T10:00:00.000Z',
            },
        ])
        expect(fetch).toHaveBeenCalledWith(
            expect.stringContaining('/me/player/recently-played?limit=50'),
            expect.anything(),
        )
    })

    it('gives a local file, which has no Spotify id, a null id', async () => {
        const local = played('Demo', '2026-12-13T12:00:00.000Z')
        local.track.id = null as unknown as string
        vi.stubGlobal(
            'fetch',
            makeFetch('me/player/recently-played', {
                ok: true,
                status: 200,
                body: { items: [local] },
            }),
        )
        expect((await getRecentlyPlayed(1))[0]).toMatchObject({
            id: null,
            title: 'Demo',
        })
    })

    it('asks Spotify once a minute, slicing the cached page per limit', async () => {
        vi.useFakeTimers()
        const fetch = makeFetch('me/player/recently-played', {
            ok: true,
            status: 200,
            body: {
                items: [
                    played('C', '2026-12-13T10:00:00.000Z'),
                    played('B', '2026-12-13T11:00:00.000Z'),
                    played('A', '2026-12-13T12:00:00.000Z'),
                ],
            },
        })
        vi.stubGlobal('fetch', fetch)
        const spotifyCalls = () =>
            fetch.mock.calls.filter(([u]) => String(u).includes('recently'))
                .length

        expect((await getRecentlyPlayed(2)).map((t) => t.title)).toEqual([
            'A',
            'B',
        ])
        expect((await getRecentlyPlayed(1)).map((t) => t.title)).toEqual(['A'])
        expect(spotifyCalls()).toBe(1)

        vi.advanceTimersByTime(60_000)
        await getRecentlyPlayed(1)
        expect(spotifyCalls()).toBe(2)
    })

    it('throws a SpotifyRequestError with the status when Spotify refuses', async () => {
        vi.stubGlobal(
            'fetch',
            makeFetch('me/player/recently-played', { ok: false, status: 403 }),
        )
        const err = await getRecentlyPlayed(5).catch((e) => e)
        expect(err).toBeInstanceOf(SpotifyRequestError)
        expect(err.spotifyStatus).toBe(403)
        // Not `status`: the route layer would answer with Spotify's code.
        expect(err.status).toBeUndefined()
    })

    it('throws a SpotifyNotConfiguredError without credentials', async () => {
        // Past any access token an earlier test cached.
        vi.useFakeTimers()
        vi.setSystemTime(Date.now() + 2 * 60 * 60 * 1000)
        config.spotify.refreshToken = undefined
        vi.stubGlobal('fetch', vi.fn())

        await expect(getRecentlyPlayed(5)).rejects.toBeInstanceOf(
            SpotifyNotConfiguredError,
        )
    })
})

describe('album ids (#219 on the website)', () => {
    it('leaves out an album id that is not a Spotify id', async () => {
        const fetch = makeFetch('me/player/recently-played', {
            ok: true,
            status: 200,
            body: {
                items: [
                    played('Odd', '2026-12-13T12:00:00.000Z', {
                        id: 'not an id',
                        name: 'LP',
                    }),
                ],
            },
        })
        vi.stubGlobal('fetch', fetch)
        clearRecentlyPlayedCache()
        const [track] = await getRecentlyPlayed(1)
        expect(track.album).toBe('LP')
        expect(track.albumId).toBeNull()
    })
})
