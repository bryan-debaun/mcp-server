// A generic in-memory `CatalogRepository` for kinds whose rows have no
// relations: what the tool and route tests run against, so they need no
// database. It honours the same contract as the Prisma adapter (the kind's
// repository contract tests hold both to it).

import type {
    CatalogRepository,
    Clock,
    Page,
} from '../domain/catalog-repository'
import { ConflictError, NotFoundError } from '../domain/errors'

/** The fields every stored row gets from the store, not the draft. */
interface Stored {
    id: number
    createdAt: Date
    updatedAt: Date
}

export interface MemoryCatalogMapping<Draft, Filter, View> {
    /** The entity name in "<entity> not found", e.g. "Movie". */
    entity: string
    /** Fields that must be unique when not null, as the table's constraints say. */
    unique: (keyof Draft & string)[]
    /** The message for a uniqueness violation; the Prisma adapter's, word for word. */
    conflict: string
    /** Whether a row passes the filter. */
    matches(view: View, filter: Filter): boolean
    /** List order, as the Prisma adapter's. Defaults to newest first, then id. */
    compare?(a: View, b: View): number
    /** A list order that depends on the filter, where it has one: e.g. a series' order. */
    orderFor?(filter: Filter): ((a: View, b: View) => number) | undefined
    /**
     * Fields that must be unique together when none is null, each with its
     * own message: a composite unique constraint.
     */
    uniqueTogether?: { fields: (keyof Draft & string)[]; conflict: string }[]
    /** Rules on the row as it would be stored, after a create or update. Throws. */
    validate?(row: View): void
}

export function createMemoryCatalogRepository<
    View extends Stored,
    Draft extends object,
    Patch extends object,
    Filter,
>(
    mapping: MemoryCatalogMapping<Draft, Filter, View>,
    clock: Clock = () => new Date(),
): CatalogRepository<View, Draft, Patch, Filter> {
    const rows = new Map<number, View>()
    let nextId = 1

    const find = (id: number): View => {
        const row = rows.get(id)
        if (!row) throw new NotFoundError(mapping.entity, id)
        return row
    }

    const checkUnique = (fields: Partial<Draft>, selfId?: number) => {
        // The row as it would be stored, for the composite rules.
        const self = selfId === undefined ? undefined : rows.get(selfId)
        const merged = { ...self, ...fields } as Record<string, unknown>
        for (const rule of mapping.uniqueTogether ?? []) {
            // Only a change to one of the fields can break the rule.
            if (!rule.fields.some((field) => fields[field] !== undefined)) {
                continue
            }
            const values = rule.fields.map((field) => merged[field])
            if (values.some((value) => value === null || value === undefined)) {
                continue
            }
            for (const other of rows.values()) {
                if (other.id === selfId) continue
                const theirs = other as unknown as Record<string, unknown>
                if (
                    rule.fields.every((field, i) => theirs[field] === values[i])
                ) {
                    throw new ConflictError(rule.conflict)
                }
            }
        }
        for (const key of mapping.unique) {
            const value = fields[key]
            if (value === null || value === undefined) continue
            for (const other of rows.values()) {
                const theirs = (other as unknown as Draft)[key]
                if (theirs === value && other.id !== selfId) {
                    throw new ConflictError(mapping.conflict)
                }
            }
        }
    }

    return {
        async list(filter: Filter, page: Page) {
            return [...rows.values()]
                .filter((row) => mapping.matches(row, filter))
                .sort(
                    mapping.orderFor?.(filter) ??
                        mapping.compare ??
                        newestFirst,
                )
                .slice(page.offset, page.offset + page.limit)
                .map((row) => ({ ...row }))
        },

        async count(filter: Filter) {
            return [...rows.values()].filter((row) =>
                mapping.matches(row, filter),
            ).length
        },

        async get(id) {
            return { ...find(id) }
        },

        async create(draft: Draft) {
            checkUnique(draft)
            const now = clock()
            const row = {
                ...draft,
                id: nextId++,
                createdAt: now,
                updatedAt: now,
            } as unknown as View
            rows.set(row.id, row)
            return { ...row }
        },

        async update(id, patch: Patch) {
            const current = find(id)
            const next = { ...current, ...patch, updatedAt: clock() }
            mapping.validate?.(next)
            checkUnique(patch as Partial<Draft>, id)
            rows.set(id, next)
            return { ...next }
        },

        async delete(id) {
            const current = find(id)
            rows.delete(id)
            return { ...current }
        },
    }
}

function newestFirst(a: Stored, b: Stored): number {
    return b.createdAt.getTime() - a.createdAt.getTime() || b.id - a.id
}

/** The catalog's `search`: a case-insensitive match on any of the texts. */
export function matchesSearch(
    search: string | undefined,
    ...texts: (string | null)[]
): boolean {
    if (!search) return true
    const needle = search.toLowerCase()
    return texts.some((text) => (text ?? '').toLowerCase().includes(needle))
}
