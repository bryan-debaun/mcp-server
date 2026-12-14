import { createMemoryAlbumRepository } from '../../../src/kinds/albums/memory-repository'
import { albumRepositoryContract } from './repository-contract'

// One repository for the whole file, as Postgres is one database for the
// whole integration run, so the contract isolates by tag here too.
const repo = createMemoryAlbumRepository()
let testSeq = 0

albumRepositoryContract('in-memory', async () => ({
    repo,
    addArtist: async (name) => repo.addArtist(name),
    tag: `mem-t${++testSeq}-`,
    missingId: 999_999,
}))
