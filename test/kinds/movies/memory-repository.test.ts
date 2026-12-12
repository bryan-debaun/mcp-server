import { createMemoryMovieRepository } from '../../../src/kinds/movies/memory-repository'
import { movieRepositoryContract } from './repository-contract'

// One repository for the whole file, as Postgres is one database for the
// whole integration run, so the contract's tag isolation is exercised here too.
const repo = createMemoryMovieRepository()
let testSeq = 0

movieRepositoryContract('in-memory', async () => ({
    repo,
    tag: `mem-t${++testSeq}-`,
    missingId: 999_999,
}))
