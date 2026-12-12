import { describe, expect, it } from 'vitest'
import { toReleaseDate } from '../../src/domain/release-date'

describe('toReleaseDate (ADR 0011, #232)', () => {
    it('keeps the UTC calendar day and drops the time of day', () => {
        expect(
            toReleaseDate(new Date('1965-08-01T15:30:00.000Z'))?.toISOString(),
        ).toBe('1965-08-01T00:00:00.000Z')
    })

    it('reads an offset time by its UTC day', () => {
        // 23:00 at -05:00 is already the next day in UTC.
        expect(
            toReleaseDate(new Date('1965-07-31T23:00:00-05:00'))?.toISOString(),
        ).toBe('1965-08-01T00:00:00.000Z')
    })

    it('leaves midnight alone, and null or absent as null', () => {
        const midnight = new Date('2016-11-11T00:00:00.000Z')
        expect(toReleaseDate(midnight)).toEqual(midnight)
        expect(toReleaseDate(null)).toBeNull()
        expect(toReleaseDate(undefined)).toBeNull()
    })
})
