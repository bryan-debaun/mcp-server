import { createMemoryAuthorRepository } from '../../../src/kinds/authors/memory-repository'
import { authorRepositoryContract } from './repository-contract'

// One repository for the whole file, as Postgres is one database for the
// whole integration run, so the contract's tag isolation is exercised here too.
const repo = createMemoryAuthorRepository()
let testSeq = 0
let nextBookId = 1

authorRepositoryContract('in-memory', async () => ({
    repo,
    tag: `mem-t${++testSeq}-`,
    missingId: 999_999,
    async link(authorId, title) {
        const book = { id: nextBookId++, title }
        repo.linkBook(authorId, book)
        return book
    },
}))
