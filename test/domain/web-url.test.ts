import { describe, expect, it } from 'vitest'
import { ValidationError } from '../../src/domain/errors'
import { webUrl } from '../../src/domain/web-url'

describe('webUrl', () => {
    it('keeps an http(s) URL as written, trimmed', () => {
        expect(webUrl('coverUrl', ' https://example.com ')).toBe(
            'https://example.com',
        )
        expect(webUrl('coverUrl', 'http://example.com/a.jpg')).toBe(
            'http://example.com/a.jpg',
        )
    })

    it.each([
        'javascript:alert(1)',
        'data:image/png;base64,AAAA',
        'ftp://example.com/a.jpg',
        '/relative/path.jpg',
        'not a url',
    ])('refuses %s', (value) => {
        expect(() => webUrl('coverUrl', value)).toThrow(ValidationError)
        expect(() => webUrl('coverUrl', value)).toThrow(/coverUrl/)
    })
})
