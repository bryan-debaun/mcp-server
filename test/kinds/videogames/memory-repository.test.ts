import { createMemoryVideoGameRepository } from '../../../src/kinds/videogames/memory-repository'
import { videoGameRepositoryContract } from './repository-contract'

// One repository for the whole file, as Postgres is one database for the
// whole integration run, so the contract's tag isolation is exercised here too.
const repo = createMemoryVideoGameRepository()
let testSeq = 0

videoGameRepositoryContract('in-memory', async () => ({
    repo,
    tag: `mem-t${++testSeq}-`,
    missingId: 999_999,
}))
