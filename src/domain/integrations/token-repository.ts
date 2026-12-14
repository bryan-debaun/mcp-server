// The port outside-account credentials are stored through (#286). Prisma and
// in-memory adapters implement it; `test/integrations/` holds both to one
// contract. The Prisma adapter encrypts the token: the tables' read policy
// is open (docs/rls.md).
//
// This layer imports nothing outside `src/domain/` (enforced by Biome).

import type { StoredToken } from './instagram'

export interface IntegrationTokenRepository {
    /** The provider's token, or null if none is stored. */
    get(provider: string): Promise<StoredToken | null>
    /** Stores it, replacing the provider's token if there is one. */
    save(token: StoredToken): Promise<StoredToken>
}
