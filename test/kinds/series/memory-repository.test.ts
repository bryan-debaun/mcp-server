import { createMemorySeriesRepository } from '../../../src/kinds/series/memory-repository'
import { seriesRepositoryContract } from './repository-contract'

// One repository for the whole file, as Postgres is one database for the
// whole integration run, so the contract's tag isolation is exercised here too.
const repo = createMemorySeriesRepository()
let testSeq = 0

seriesRepositoryContract('in-memory', async () => ({
    repo,
    tag: `mem-t${++testSeq}-`,
    missingId: 999_999,
}))
