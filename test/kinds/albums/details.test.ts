// Filling in an album's track list on save (#284), over the in-memory
// repository and a details source that counts its calls.

import { beforeEach, describe, expect, it } from 'vitest'
import type { AlbumDetails } from '../../../src/catalog-lookup/domain'
import { systemClock } from '../../../src/domain/catalog-repository'
import { SourceUnavailableError } from '../../../src/domain/errors'
import { withAlbumDetails } from '../../../src/kinds/albums/details'
import type {
    AlbumRepository,
    AlbumTrack,
} from '../../../src/kinds/albums/domain'
import { albums } from '../../../src/kinds/albums/index'
import { createMemoryAlbumRepository } from '../../../src/kinds/albums/memory-repository'
import type { KindOperations } from '../../../src/kinds/resource-kind'

const IN_RAINBOWS = '6e335887-60ba-38f0-95af-fae7774336bf'
const AMNESIAC = '2f6d4dea-42f8-3a64-b4ab-e2bc0b2d0f2d'
const COVER = `https://coverartarchive.org/release-group/${IN_RAINBOWS}/front-500`

const track = (position: number, title: string): AlbumTrack => ({
    disc: 1,
    position,
    number: String(position),
    title,
    lengthMs: 200_000,
    isrc: null,
})

const DETAILS: Record<string, AlbumDetails> = {
    [IN_RAINBOWS]: {
        tracks: [track(1, '15 Step'), track(2, 'Bodysnatchers')],
        barcode: '634904032425',
        coverUrl: COVER,
    },
    [AMNESIAC]: {
        tracks: [track(1, 'Packt Like Sardines in a Crushd Tin Box')],
        barcode: null,
        coverUrl: null,
    },
}

describe('album details on save (#284)', () => {
    let repo: AlbumRepository
    let ops: KindOperations
    let asked: string[]
    let failing: boolean

    beforeEach(() => {
        repo = createMemoryAlbumRepository()
        asked = []
        failing = false
        ops = withAlbumDetails(
            albums.createOperations(repo, systemClock),
            repo,
            {
                async albumDetails(id) {
                    asked.push(id)
                    if (failing) {
                        throw new SourceUnavailableError(
                            'MusicBrainz is unavailable',
                        )
                    }
                    return DETAILS[id]
                },
            },
        )
    })

    const create = async (input: Record<string, unknown>) =>
        (await ops.create({ title: 'In Rainbows', ...input })) as Record<
            string,
            unknown
        > & { id: number }

    it('fetches the tracks, barcode and cover when an album is created with a MusicBrainz id', async () => {
        const created = await create({ musicbrainzId: IN_RAINBOWS })
        expect(asked).toEqual([IN_RAINBOWS])
        // What create returns is the resource: no tracks, the filled fields.
        expect(created).toMatchObject({
            musicbrainzId: IN_RAINBOWS,
            upc: '634904032425',
            coverUrl: COVER,
        })
        expect(created).not.toHaveProperty('tracks')
        const album = await repo.get(created.id)
        expect(album.tracks.map((t) => t.title)).toEqual([
            '15 Step',
            'Bodysnatchers',
        ])
        // And get publishes them.
        expect(await ops.get(created.id)).toMatchObject({
            tracks: [{ title: '15 Step' }, { title: 'Bodysnatchers' }],
        })
    })

    it('keeps a cover and barcode that were typed', async () => {
        const created = await create({
            musicbrainzId: IN_RAINBOWS,
            coverUrl: 'https://example.com/mine.jpg',
            upc: '634904032463',
        })
        expect(created).toMatchObject({
            coverUrl: 'https://example.com/mine.jpg',
            upc: '634904032463',
        })
        expect((await repo.get(created.id)).tracks).toHaveLength(2)
    })

    it('saves the tracks without the barcode when another album has it', async () => {
        await create({ title: 'Other', upc: '634904032425' })
        const created = await create({ musicbrainzId: IN_RAINBOWS })
        expect(created).not.toHaveProperty('upc')
        expect((await repo.get(created.id)).tracks).toHaveLength(2)
    })

    it('asks nobody for an album without a MusicBrainz id', async () => {
        const created = await create({})
        expect(asked).toEqual([])
        expect(await ops.get(created.id)).toMatchObject({ tracks: [] })
    })

    it('fetches again only when the MusicBrainz id changes', async () => {
        const { id } = await create({ musicbrainzId: IN_RAINBOWS })
        await ops.update(id, { title: 'In Rainbows (renamed)' })
        expect(asked).toEqual([IN_RAINBOWS])

        await ops.update(id, { musicbrainzId: AMNESIAC })
        expect(asked).toEqual([IN_RAINBOWS, AMNESIAC])
        const album = await repo.get(id)
        expect(album.tracks.map((t) => t.title)).toEqual([
            'Packt Like Sardines in a Crushd Tin Box',
        ])
        // The cover and barcode it already had stay.
        expect(album).toMatchObject({ coverUrl: COVER, upc: '634904032425' })
    })

    it('clears the tracks with the MusicBrainz id', async () => {
        const { id } = await create({ musicbrainzId: IN_RAINBOWS })
        await ops.update(id, { musicbrainzId: null })
        expect((await repo.get(id)).tracks).toEqual([])
    })

    it('still saves when MusicBrainz fails, dropping tracks of another group', async () => {
        failing = true
        const created = await create({ musicbrainzId: IN_RAINBOWS })
        expect(created).toMatchObject({ musicbrainzId: IN_RAINBOWS })
        expect((await repo.get(created.id)).tracks).toEqual([])

        // A later save tries again, as the album has none.
        failing = false
        await ops.update(created.id, { rating: 9 })
        expect((await repo.get(created.id)).tracks).toHaveLength(2)

        failing = true
        await ops.update(created.id, { musicbrainzId: AMNESIAC })
        expect((await repo.get(created.id)).tracks).toEqual([])
    })
})
