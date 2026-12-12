import { createMemoryBookRepository } from '../../../src/kinds/books/memory-repository'
import { bookRepositoryContract } from './repository-contract'

// One repository for the whole file, as Postgres is one database for the
// whole integration run: earlier tests' books stay put, so the contract has
// to isolate by tag here too, and a test that leaks shows up locally.
const repo = createMemoryBookRepository()
let testSeq = 0

bookRepositoryContract('in-memory', async () => ({
    repo,
    addAuthor: async (name) => repo.addAuthor(name),
    tag: `mem-t${++testSeq}-`,
    missingId: 999_999,
}))
