import { describe, expect, it } from 'vitest'
import { normalizeIp } from '../../src/auth/requireAdmin.js'

describe('normalizeIp (admin IP allowlist matching)', () => {
    it.each([
        ['::ffff:127.0.0.1', '127.0.0.1'],
        ['::FFFF:10.0.0.7', '10.0.0.7'],
        ['127.0.0.1', '127.0.0.1'],
        [' 203.0.113.5 ', '203.0.113.5'],
    ])('treats %s as %s', (input, expected) => {
        expect(normalizeIp(input)).toBe(expected)
    })

    it.each(['::1', '2001:db8::1', '::ffff:abcd'])(
        'leaves the real IPv6 address %s alone',
        (ip) => {
            expect(normalizeIp(ip)).toBe(ip)
        },
    )
})
