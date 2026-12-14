import { describe, expect, it } from 'vitest'
import {
    isbnOf,
    isoDate,
    normalizeIsbn,
    yearOf,
} from '../../src/catalog-lookup/domain'
import { ValidationError } from '../../src/domain/errors'

describe('normalizeIsbn (#285)', () => {
    it('keeps a valid ISBN-13, hyphens and spaces removed', () => {
        expect(normalizeIsbn('978-0-441-17271-9')).toBe('9780441172719')
        expect(normalizeIsbn(' 978 0441172719 ')).toBe('9780441172719')
    })

    it('turns a valid ISBN-10 into its ISBN-13', () => {
        expect(normalizeIsbn('0441172717')).toBe('9780441172719')
        // A check digit of 10 is written X.
        expect(normalizeIsbn('080442957x')).toBe('9780804429573')
    })

    it('refuses a wrong check digit, a wrong length or letters', () => {
        expect(normalizeIsbn('9780441172718')).toBeNull()
        expect(normalizeIsbn('0441172718')).toBeNull()
        expect(normalizeIsbn('978044117271')).toBeNull()
        expect(normalizeIsbn('dune')).toBeNull()
        // 979 is a prefix too, but not 977.
        expect(normalizeIsbn('9771234567003')).toBeNull()
    })

    it('isbnOf throws a ValidationError naming the value', () => {
        expect(() => isbnOf('123')).toThrow(ValidationError)
        expect(() => isbnOf('123')).toThrow('Invalid ISBN: 123')
    })
})

describe('isoDate (#285)', () => {
    it('keeps ISO dates and fills a missing month or day with the first', () => {
        expect(isoDate('2016-11-10')).toBe('2016-11-10')
        expect(isoDate('2016-11')).toBe('2016-11-01')
        expect(isoDate('2008')).toBe('2008-01-01')
    })

    it("reads Open Library's free text", () => {
        expect(isoDate('October 1, 2019')).toBe('2019-10-01')
        expect(isoDate('Oct 2019')).toBe('2019-10-01')
        expect(isoDate('June 23, 1965')).toBe('1965-06-23')
        expect(isoDate('c1965')).toBeNull()
        expect(isoDate('[1965?]')).toBe('1965-01-01')
    })

    it('is null for nothing, or no year', () => {
        expect(isoDate(undefined)).toBeNull()
        expect(isoDate('')).toBeNull()
        expect(isoDate('unknown')).toBeNull()
    })

    it('yearOf reads the year of an ISO date', () => {
        expect(yearOf('2016-11-10')).toBe(2016)
        expect(yearOf(null)).toBeNull()
    })
})
