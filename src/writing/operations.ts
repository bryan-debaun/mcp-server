// The manuscript's use cases: read and search the author's text, and propose
// edits to it on the suggestions branch.

import { SourceUnavailableError } from '../domain/errors'
import {
    applyEdit,
    checkPath,
    type Edit,
    type ManuscriptFile,
    type SearchMatch,
    SUGGESTIONS_BRANCH,
    searchFile,
} from '../domain/writing/manuscript'
import type { Manuscript, Proposals } from './github'

export interface WritingOperations {
    listFiles(): Promise<ManuscriptFile[]>
    readFile(path: string): Promise<{ path: string; text: string }>
    /** The first `limit` matches, and how many there are. */
    search(
        query: string,
        limit: number,
    ): Promise<{ matches: SearchMatch[]; total: number }>
    /** Commits one edit to the suggestions branch, `reason` as its message. */
    proposeEdit(
        proposal: Edit & { path: string; reason: string },
    ): Promise<{ path: string; branch: string; commit: string; url: string }>
    listProposals(): Promise<Proposals>
}

/**
 * Proposals go one at a time: each reads the branch the one before it wrote,
 * and GitHub refuses concurrent commits to a branch. Shared by the module,
 * since every MCP request builds its own services.
 */
let lastProposal: Promise<unknown> = Promise.resolve()

function inTurn<T>(propose: () => Promise<T>): Promise<T> {
    const turn = lastProposal.then(propose)
    lastProposal = turn.catch(() => undefined)
    return turn
}

/** `manuscript` is null when the server isn't configured for one. */
export function createWritingOperations(
    manuscript: Manuscript | null,
): WritingOperations {
    const configured = () => {
        if (!manuscript) {
            throw new SourceUnavailableError(
                'Writing is not configured on this server',
            )
        }
        return manuscript
    }

    return {
        listFiles: async () => configured().listFiles(),

        async readFile(path) {
            const text = await configured().readFile(checkPath(path))
            return { path, text }
        },

        async search(query, limit) {
            const files = await configured().readAll()
            const matches = files.flatMap(({ path, text }) =>
                searchFile(path, text, query),
            )
            return { matches: matches.slice(0, limit), total: matches.length }
        },

        async proposeEdit({ path, find, replace, reason }) {
            const store = configured()
            checkPath(path)
            return inTurn(async () => {
                // First, so the edit is made against the author's latest text.
                await store.updateSuggestions()
                const { text, sha } = await store.readSuggested(path)
                const written = await store.writeSuggested({
                    path,
                    text: applyEdit(text, { find, replace }),
                    sha,
                    reason,
                })
                return { path, branch: SUGGESTIONS_BRANCH, ...written }
            })
        },

        listProposals: async () => configured().proposals(),
    }
}
