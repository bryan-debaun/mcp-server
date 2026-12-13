import { createMemoryResumeRepository } from '../../../src/publishing/resume/memory-repository'
import { resumeRepositoryContract } from './resume-repository-contract'

resumeRepositoryContract('memory', async () => ({
    repo: createMemoryResumeRepository(),
    empty: true,
}))
