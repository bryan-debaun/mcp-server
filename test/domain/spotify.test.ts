import { describe, expect, it } from 'vitest'
import { ValidationError } from '../../src/domain/errors'
import { bareSpotifyId, spotifyId } from '../../src/domain/spotify'

const ID = '1fhAXPDvXHfjXJsMoWD4Wn'

describe('spotifyId', () => {
    it.each([
        ['a bare id', ID],
        ['a bare id with spaces around it', `  ${ID} `],
        ['a URI', `spotify:album:${ID}`],
        ['a link', `https://open.spotify.com/album/${ID}`],
        [
            'a link with a share token',
            `https://open.spotify.com/album/${ID}?si=abc123`,
        ],
        ['a localised link', `https://open.spotify.com/intl-pt/album/${ID}`],
        [
            'a link with a trailing slash',
            `https://open.spotify.com/album/${ID}/`,
        ],
    ])('takes the id from %s', (_, value) => {
        expect(spotifyId(value, 'album')).toBe(ID)
    })

    it.each([
        [
            'an artist link given for an album',
            `https://open.spotify.com/artist/${ID}`,
        ],
        ['a URI of another type', `spotify:track:${ID}`],
        ['a short id', 'abc'],
        ['an id with a bad character', `${ID.slice(0, 21)}-`],
        ['another host', `https://example.com/album/${ID}`],
        ['plain http', `http://open.spotify.com/album/${ID}`],
        ['an empty string', ''],
    ])('refuses %s', (_, value) => {
        expect(() => spotifyId(value, 'album')).toThrow(ValidationError)
    })

    it('reads an artist link for an artist', () => {
        expect(
            spotifyId(`https://open.spotify.com/artist/${ID}`, 'artist'),
        ).toBe(ID)
    })
})

describe('bareSpotifyId', () => {
    it('keeps an id exactly as Spotify sends it', () => {
        expect(bareSpotifyId('1DFixLWuPkv3KT3TnV35m3')).toBe(
            '1DFixLWuPkv3KT3TnV35m3',
        )
    })

    it('is null for anything else, rather than an error', () => {
        for (const value of [
            undefined,
            null,
            42,
            '',
            'spotify:album:1DFixLWuPkv3KT3TnV35m3',
            'short',
            '1DFixLWuPkv3KT3TnV35m3/../x',
        ]) {
            expect(bareSpotifyId(value)).toBeNull()
        }
    })
})
