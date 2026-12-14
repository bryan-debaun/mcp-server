import { describe, expect, it } from 'vitest'
import type { Suggestion } from '../../src/catalog-lookup/domain'
import {
    type CatalogSources,
    createCatalogLookupOperations,
} from '../../src/catalog-lookup/operations'
import { ValidationError } from '../../src/domain/errors'
import { offlineCatalogSources } from '../support/catalog-fixtures'

const dune: Suggestion = {
    lookupId: '9780441172719',
    title: 'Dune',
    year: 1965,
    credit: 'Frank Herbert',
    imageUrl: null,
    source: { name: 'Open Library', id: 'OL893414W', url: 'https://x' },
}

function counting() {
    const queries: string[] = []
    const lookups: string[] = []
    const sources: CatalogSources = {
        ...offlineCatalogSources(),
        book: {
            suggest: async (q) => {
                queries.push(q)
                return [dune]
            },
            lookup: async (id) => {
                lookups.push(id)
                return { id } as never
            },
        },
    }
    return { sources, queries, lookups }
}

describe('catalog lookup operations (#285)', () => {
    it('asks nothing for under 2 characters', async () => {
        const { sources, queries } = counting()
        const ops = createCatalogLookupOperations(sources)
        expect(await ops.suggest('book', ' d ')).toEqual([])
        expect(queries).toEqual([])
    })

    it('tidies the query, and caches it regardless of case for 10 minutes', async () => {
        let now = 0
        const { sources, queries } = counting()
        const ops = createCatalogLookupOperations(sources, () => now)
        expect(await ops.suggest('book', '  Dune   Messiah ')).toEqual([dune])
        await ops.suggest('book', 'dune messiah')
        expect(queries).toEqual(['Dune Messiah'])
        now = 10 * 60_000 + 1
        await ops.suggest('book', 'dune messiah')
        expect(queries).toHaveLength(2)
    })

    it('keeps each kind apart', async () => {
        const { sources, queries } = counting()
        const ops = createCatalogLookupOperations(sources)
        await ops.suggest('book', 'dune')
        expect(await ops.suggest('movie', 'dune')).toEqual([])
        expect(queries).toEqual(['dune'])
    })

    it('refuses a query over 200 characters', async () => {
        const ops = createCatalogLookupOperations(counting().sources)
        await expect(ops.suggest('book', 'x'.repeat(201))).rejects.toThrow(
            ValidationError,
        )
    })

    it('caches a lookup by kind and id, and refuses an empty id', async () => {
        const { sources, lookups } = counting()
        const ops = createCatalogLookupOperations(sources)
        await ops.lookup('book', '9780441172719')
        await ops.lookup('book', ' 9780441172719 ')
        expect(lookups).toEqual(['9780441172719'])
        await expect(ops.lookup('book', '  ')).rejects.toThrow(ValidationError)
    })
})
