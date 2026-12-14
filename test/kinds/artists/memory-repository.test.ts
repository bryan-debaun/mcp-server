import { createMemoryArtistRepository } from '../../../src/kinds/artists/memory-repository'
import { artistRepositoryContract } from './repository-contract'

const repo = createMemoryArtistRepository()
let testSeq = 0
let albumSeq = 0

artistRepositoryContract('in-memory', async () => ({
    repo,
    async creditOnAlbum(artistId, title) {
        const id = ++albumSeq
        repo.linkAlbum(artistId, { id, title })
        return id
    },
    tag: `mem-t${++testSeq}-`,
    missingId: 999_999,
}))
