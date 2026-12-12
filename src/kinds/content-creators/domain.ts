// The ContentCreator aggregate and its rules (ADR 0011). Pure: imports only
// from `src/domain/` (enforced by Biome).
//
// In the database a content creator is a `Creator` (ADR 0011, #232), still
// addressed by its old id until #233. To the API it is a kind of its own,
// with no status or rating.

import type { CatalogRepository } from '../../domain/catalog-repository'
import { ValidationError } from '../../domain/errors'

/** A content creator as read. */
export interface ContentCreator {
    id: number
    name: string
    description: string | null
    website: string | null
    createdAt: Date
    updatedAt: Date
}

/** Everything needed to store a new creator, already validated. */
export interface ContentCreatorDraft {
    name: string
    description: string | null
    website: string | null
}

/** A validated change. Absent fields are left alone. */
export type ContentCreatorPatch = Partial<ContentCreatorDraft>

export interface ContentCreatorFilter {
    /** Case-insensitive match on name or description. */
    search?: string
}

export type ContentCreatorRepository = CatalogRepository<
    ContentCreator,
    ContentCreatorDraft,
    ContentCreatorPatch,
    ContentCreatorFilter
>

/** What a caller may supply (before validation). */
export type ContentCreatorChanges = Partial<ContentCreatorDraft>

function checkName(name: string | undefined): string {
    if (name === undefined || name.trim() === '') {
        throw new ValidationError('Invalid name: must not be empty')
    }
    return name
}

export function draftContentCreator(
    input: ContentCreatorChanges,
): ContentCreatorDraft {
    return {
        name: checkName(input.name),
        description: input.description ?? null,
        website: input.website ?? null,
    }
}

/** Validate a change. Only the fields present in `input` are touched. */
export function patchContentCreator(
    input: ContentCreatorChanges,
): ContentCreatorPatch {
    const patch: ContentCreatorPatch = {}
    if (input.name !== undefined) patch.name = checkName(input.name)
    if (input.description !== undefined) patch.description = input.description
    if (input.website !== undefined) patch.website = input.website
    return patch
}
