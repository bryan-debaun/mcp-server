import { createMemoryBetRepository } from '../../src/betting/memory-repository'
import { betRepositoryContract } from './bet-repository-contract'

betRepositoryContract('memory', async () => ({
    repo: createMemoryBetRepository(),
    sport: 'NBA',
    missingId: 999,
}))
