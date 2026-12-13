// The résumé (#147, #243): one JSON Resume document, kept as one row. Its one
// rule that matters is privacy: a public read never carries
// `basics.privateContact` (email, phone). bryandebaun.dev ADR-0007 relies on
// this app-layer guarantee.
//
// The document's shape is checked where it comes in (the Zod schema in the
// adapters); here it is plain JSON.
//
// This layer imports nothing outside `src/domain/` (enforced by Biome).

/**
 * A JSON Resume document's top level, as the site relies on it. Every level is
 * open: JSON Resume is extensible, and unknown fields are kept.
 */
export interface ResumeDocument {
    basics: {
        name: string
        label?: string
        url?: string
        summary?: string
        /** Email and phone: never in a public read. */
        privateContact?: {
            email?: string
            phone?: string
            [key: string]: unknown
        }
        [key: string]: unknown
    }
    work?: unknown[]
    education?: unknown[]
    skills?: unknown[]
    projects?: unknown[]
    [key: string]: unknown
}

export interface Resume {
    document: ResumeDocument
    updatedAt: Date
}

/** The entity name a missing résumé is reported as ("Résumé not found"). */
export const RESUME = 'Résumé'

/**
 * A deep copy of the document without `basics.privateContact`, safe to show
 * anyone. The stored document is never changed.
 */
export function publicDocument(document: ResumeDocument): ResumeDocument {
    const copy = structuredClone(document)
    if (copy.basics && typeof copy.basics === 'object') {
        delete copy.basics.privateContact
    }
    return copy
}
