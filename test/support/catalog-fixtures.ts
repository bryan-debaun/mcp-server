// Recorded catalog responses (#285) and a `fetch` that replays them, so the
// lookup tests never call Open Library, TMDB, IGDB or MusicBrainz. The
// fixtures were recorded from the live APIs and trimmed.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
    type CatalogSources,
    createCatalogLookupOperations,
} from '../../src/catalog-lookup/operations'
import { NotFoundError } from '../../src/domain/errors'

export function fixture<T = any>(name: string): T {
    return JSON.parse(
        readFileSync(
            join(__dirname, '..', 'catalog-lookup', 'fixtures', `${name}.json`),
            'utf8',
        ),
    )
}

export interface Call {
    url: string
    init: RequestInit
}

/** What a route answers: a JSON body (200), a status, or a thrown error. */
export type Reply = unknown | { status: number; body?: unknown } | Error

/**
 * A `fetch` that answers each URL from the first route whose pattern it
 * contains or matches, and records every call. Anything unrouted is a 599, so
 * a test can't reach the network by accident.
 */
export function replayFetch(
    routes: [string | RegExp, Reply | ((call: Call) => Reply)][],
) {
    const calls: Call[] = []
    const fetch: typeof globalThis.fetch = (async (
        input: RequestInfo | URL,
        init: RequestInit = {},
    ) => {
        const url = String(input)
        const call = { url, init }
        calls.push(call)
        const route = routes.find(([pattern]) =>
            typeof pattern === 'string'
                ? url.includes(pattern)
                : pattern.test(url),
        )
        if (!route) return new Response('unrouted', { status: 599 })
        const reply =
            typeof route[1] === 'function'
                ? (route[1] as (c: Call) => Reply)(call)
                : route[1]
        if (reply instanceof Error) throw reply
        if (
            reply !== null &&
            typeof reply === 'object' &&
            'status' in reply &&
            typeof (reply as { status: unknown }).status === 'number'
        ) {
            const { status, body } = reply as { status: number; body?: unknown }
            return new Response(
                body === undefined ? null : JSON.stringify(body),
                {
                    status,
                },
            )
        }
        return new Response(JSON.stringify(reply), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
        })
    }) as typeof globalThis.fetch
    return { fetch, calls }
}

/** Sources that know nothing: no suggestions, every lookup not found. */
export function offlineCatalogSources(): CatalogSources {
    const none = {
        suggest: async () => [],
        lookup: async (id: string): Promise<never> => {
            throw new NotFoundError('Work', id)
        },
    }
    const album = {
        ...none,
        details: async (id: string): Promise<never> => {
            throw new NotFoundError('Album', id)
        },
    }
    return { book: none, movie: none, videogame: none, album }
}

/** Catalog use cases over `offlineCatalogSources`. */
export function offlineCatalogOperations() {
    return createCatalogLookupOperations(offlineCatalogSources())
}
