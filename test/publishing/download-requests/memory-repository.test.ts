import { createMemoryDownloadRequestRepository } from '../../../src/publishing/download-requests/memory-repository'
import { downloadRequestRepositoryContract } from './download-request-repository-contract'

downloadRequestRepositoryContract('memory', async () => ({
    repo: createMemoryDownloadRequestRepository(),
    userId: 'user-1',
}))
