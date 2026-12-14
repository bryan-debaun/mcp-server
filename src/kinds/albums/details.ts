// An album's track list, filled in from MusicBrainz when it is saved (#284).
//
// The album operations, wrapped: after a create or update that leaves the
// album with a MusicBrainz id it didn't have, or with no tracks yet, the
// release group's details are fetched and stored with it, so reading an album
// never calls MusicBrainz. Its barcode and cover come along, but only into
// empty fields: what someone typed wins.
//
// MusicBrainz being down never fails the save; the album keeps what it had,
// except that tracks belonging to a MusicBrainz id it no longer has go.

import type { AlbumDetails } from '../../catalog-lookup/domain'
import { ConflictError } from '../../domain/errors'
import { logger } from '../../logger'
import type { KindOperations } from '../resource-kind'
import type { Album, AlbumPatch, AlbumRepository } from './domain'
import { toAlbumResource } from './index'

/** Where the details come from: the catalog lookups, cached. */
export interface AlbumDetailsSource {
    albumDetails(musicbrainzId: string): Promise<AlbumDetails>
}

export function withAlbumDetails(
    ops: KindOperations,
    repository: AlbumRepository,
    catalog: AlbumDetailsSource,
): KindOperations {
    /** Bring `album`'s tracks in line with its MusicBrainz id. */
    async function fill(album: Album, idChanged: boolean): Promise<Album> {
        const id = album.musicbrainzId
        if (id === null) {
            return album.tracks.length > 0
                ? repository.update(album.id, { tracks: [] })
                : album
        }
        if (!idChanged && album.tracks.length > 0) return album

        let details: AlbumDetails
        try {
            details = await catalog.albumDetails(id)
        } catch (error) {
            logger.warn('album details: MusicBrainz lookup failed', {
                albumId: album.id,
                musicbrainzId: id,
                error: error instanceof Error ? error.message : String(error),
            })
            // The old tracks are another release group's.
            return idChanged && album.tracks.length > 0
                ? repository.update(album.id, { tracks: [] })
                : album
        }

        const patch: AlbumPatch = { tracks: details.tracks }
        if (album.coverUrl === null && details.coverUrl !== null) {
            patch.coverUrl = details.coverUrl
        }
        if (album.upc === null && details.barcode !== null) {
            patch.upc = details.barcode
        }
        try {
            return await repository.update(album.id, patch)
        } catch (error) {
            // Another album has that barcode: keep the tracks, skip it.
            if (!(error instanceof ConflictError) || patch.upc === undefined) {
                throw error
            }
            const { upc: _taken, ...rest } = patch
            return repository.update(album.id, rest)
        }
    }

    return {
        ...ops,
        async create(input) {
            const created = (await ops.create(input)) as { id: number }
            const album = await repository.get(created.id)
            if (album.musicbrainzId === null) return created
            return toAlbumResource(await fill(album, true))
        },
        async update(id, input) {
            const before = await repository.get(id)
            const updated = await ops.update(id, input)
            const after = await repository.get(id)
            const idChanged = after.musicbrainzId !== before.musicbrainzId
            if (
                !idChanged &&
                (after.tracks.length > 0 || !after.musicbrainzId)
            ) {
                return updated
            }
            return toAlbumResource(await fill(after, idChanged))
        },
    }
}
