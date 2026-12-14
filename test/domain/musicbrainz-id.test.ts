import { describe, expect, it } from 'vitest'
import { ValidationError } from '../../src/domain/errors'
import { isMusicBrainzId, musicBrainzId } from '../../src/domain/musicbrainz-id'

const IN_RAINBOWS = '6e335887-60ba-38f0-95af-fae7774336bf'

describe('MusicBrainz ids (#284)', () => {
    it('takes a UUID in any case and stores it in lower case', () => {
        expect(musicBrainzId('musicbrainzId', IN_RAINBOWS.toUpperCase())).toBe(
            IN_RAINBOWS,
        )
        expect(musicBrainzId('musicbrainzId', ` ${IN_RAINBOWS} `)).toBe(
            IN_RAINBOWS,
        )
        expect(isMusicBrainzId(IN_RAINBOWS.toUpperCase())).toBe(true)
    })

    it('refuses anything else, naming the field', () => {
        expect(isMusicBrainzId('in-rainbows')).toBe(false)
        expect(() => musicBrainzId('musicbrainzId', 'in-rainbows')).toThrow(
            ValidationError,
        )
        expect(() => musicBrainzId('musicbrainzId', 'x')).toThrow(
            'Invalid musicbrainzId: expected a MusicBrainz id (a UUID)',
        )
    })
})
