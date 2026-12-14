import { createMemoryTokenRepository } from '../../src/integrations/token-memory-repository'
import { tokenRepositoryContract } from './token-repository-contract'

tokenRepositoryContract('memory', async () => ({
    repo: createMemoryTokenRepository(),
    provider: 'instagram',
}))
