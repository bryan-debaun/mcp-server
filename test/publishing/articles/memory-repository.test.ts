import { createMemoryArticleRepository } from '../../../src/publishing/articles/memory-repository'
import { articleRepositoryContract } from './article-repository-contract'

articleRepositoryContract('memory', async () => ({
    repo: createMemoryArticleRepository(),
    run: 'test',
}))
