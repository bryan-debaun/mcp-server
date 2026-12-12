import { createMemoryBookRepository } from '../../../src/kinds/books/memory-repository'
import { bookRepositoryContract } from './repository-contract'

bookRepositoryContract('in-memory', async () => {
    const repo = createMemoryBookRepository()
    return {
        repo,
        addAuthor: async (name) => repo.addAuthor(name),
        tag: 'mem',
        missingId: 999_999,
    }
})
