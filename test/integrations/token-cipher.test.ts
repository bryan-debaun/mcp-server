import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
    createTokenCipher,
    parseEncryptionKey,
} from '../../src/integrations/token-cipher'

const key = randomBytes(32).toString('base64')

describe('the token cipher (#286)', () => {
    it('decrypts what it encrypted', () => {
        const cipher = createTokenCipher(key)
        expect(cipher.decrypt(cipher.encrypt('IGAA-secret'))).toBe(
            'IGAA-secret',
        )
    })

    it('never stores the token, and never encrypts it the same way twice', () => {
        const cipher = createTokenCipher(key)
        const a = cipher.encrypt('IGAA-secret')
        const b = cipher.encrypt('IGAA-secret')
        expect(a).not.toContain('IGAA-secret')
        expect(a).toMatch(/^v1:/)
        expect(a).not.toBe(b)
    })

    it('refuses a tampered value and the wrong key', () => {
        const cipher = createTokenCipher(key)
        const stored = cipher.encrypt('IGAA-secret')
        const [v, iv, tag, ct] = stored.split(':')
        const flipped = Buffer.from(ct, 'base64')
        flipped[0] ^= 1
        expect(() =>
            cipher.decrypt([v, iv, tag, flipped.toString('base64')].join(':')),
        ).toThrow()
        const other = createTokenCipher(randomBytes(32).toString('base64'))
        expect(() => other.decrypt(stored)).toThrow()
        expect(() => cipher.decrypt('plain-token')).toThrow(/known format/)
    })

    it('needs a 32-byte key, and says how to make one', () => {
        expect(() => parseEncryptionKey('c2hvcnQ=')).toThrow(
            /openssl rand -base64 32/,
        )
    })
})
