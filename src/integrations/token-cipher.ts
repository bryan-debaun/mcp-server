// Encryption at rest for outside-account tokens (#286): AES-256-GCM with a
// key from `TOKEN_ENCRYPTION_KEY`. The tables' read policy is open
// (docs/rls.md), so a token stored in the clear could be read by anything
// that can read the database. Encrypted, the database alone gives nothing.

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

const VERSION = 'v1'
const IV_BYTES = 12

export interface TokenCipher {
    encrypt(plaintext: string): string
    decrypt(stored: string): string
}

/** The 32-byte key from its base64 form, or an error saying what's wrong. */
export function parseEncryptionKey(base64: string): Buffer {
    const key = Buffer.from(base64, 'base64')
    if (key.length !== 32) {
        throw new Error(
            `TOKEN_ENCRYPTION_KEY must be 32 bytes, base64-encoded (it decodes to ${key.length}); generate one with: openssl rand -base64 32`,
        )
    }
    return key
}

/**
 * Stored as `v1:<iv>:<tag>:<ciphertext>`, each part base64. The version
 * leaves room to change the scheme; a fresh IV per encryption means the same
 * token never encrypts the same way twice.
 */
export function createTokenCipher(base64Key: string): TokenCipher {
    const key = parseEncryptionKey(base64Key)
    return {
        encrypt(plaintext) {
            const iv = randomBytes(IV_BYTES)
            const cipher = createCipheriv('aes-256-gcm', key, iv)
            const ciphertext = Buffer.concat([
                cipher.update(plaintext, 'utf8'),
                cipher.final(),
            ])
            return [
                VERSION,
                iv.toString('base64'),
                cipher.getAuthTag().toString('base64'),
                ciphertext.toString('base64'),
            ].join(':')
        },
        decrypt(stored) {
            const [version, iv, tag, ciphertext] = stored.split(':')
            if (
                version !== VERSION ||
                !iv ||
                !tag ||
                ciphertext === undefined
            ) {
                throw new Error('stored token is not in a known format')
            }
            const decipher = createDecipheriv(
                'aes-256-gcm',
                key,
                Buffer.from(iv, 'base64'),
            )
            decipher.setAuthTag(Buffer.from(tag, 'base64'))
            return Buffer.concat([
                decipher.update(Buffer.from(ciphertext, 'base64')),
                decipher.final(),
            ]).toString('utf8')
        },
    }
}
