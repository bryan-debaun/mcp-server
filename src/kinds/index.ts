// The registry: every catalog kind the server serves (ADR 0011, #229).
//
// Adding a kind is its folder under `src/kinds/` plus one line here. The
// composition root, the MCP tool registration, the REST routes, the audit
// log and the DB-less model registration all read this list, so none of
// them changes.

import { albums } from './albums/index'
import { artists } from './artists/index'
import { authors } from './authors/index'
import { books } from './books/index'
import { contentCreators } from './content-creators/index'
import { movies } from './movies/index'
import { checkRegistry, type ResourceKind } from './resource-kind'
import { series } from './series/index'
import { videoGames } from './videogames/index'

export const kinds: readonly ResourceKind[] = [
    books,
    authors,
    movies,
    videoGames,
    contentCreators,
    series,
    albums,
    artists,
]

checkRegistry(kinds)

/** URL segment → audit entity name, for every registered kind. */
export function kindAuditEntities(): Record<string, string> {
    return Object.assign({}, ...kinds.map((kind) => kind.auditEntities))
}
