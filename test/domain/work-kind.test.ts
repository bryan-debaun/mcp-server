import { describe, expect, it } from 'vitest'
import { ValidationError } from '../../src/domain/errors'
import { workKind } from '../../src/domain/work-kind'

describe('WorkKind', () => {
    it.each(['movie', 'book', 'sports-game', 'tv2'])('accepts %s', (name) => {
        expect(workKind(name)).toBe(name)
    })

    it.each(['', 'Movie', 'sports game', '2games', 'game_'])(
        'rejects %j',
        (name) => {
            expect(() => workKind(name)).toThrow(ValidationError)
        },
    )
})
