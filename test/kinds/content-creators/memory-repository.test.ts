import { createMemoryContentCreatorRepository } from '../../../src/kinds/content-creators/memory-repository'
import { contentCreatorRepositoryContract } from './repository-contract'

// One repository for the whole file, as Postgres is one database for the
// whole integration run, so the contract's tag isolation is exercised here too.
const repo = createMemoryContentCreatorRepository()
let testSeq = 0

contentCreatorRepositoryContract('in-memory', async () => ({
    repo,
    tag: `mem-t${++testSeq}-`,
    missingId: 999_999,
}))
