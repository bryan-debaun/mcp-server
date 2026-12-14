// An in-memory `IntegrationTokenRepository`, for tests that need no database.
// It holds to the same contract as the Prisma adapter (test/integrations/).

import type { StoredToken } from '../domain/integrations/instagram'
import type { IntegrationTokenRepository } from '../domain/integrations/token-repository'

export function createMemoryTokenRepository(): IntegrationTokenRepository {
    const tokens = new Map<string, StoredToken>()
    return {
        async get(provider) {
            const token = tokens.get(provider)
            return token ? { ...token } : null
        },
        async save(token) {
            tokens.set(token.provider, { ...token })
            return { ...token }
        },
    }
}
