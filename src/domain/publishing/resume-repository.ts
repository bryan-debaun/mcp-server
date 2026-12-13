// The port the résumé use cases store the résumé through (#243, ADR 0011).
// Prisma and in-memory adapters implement it; `test/publishing/resume/`
// holds both to one contract.
//
// Implementations throw domain errors: `NotFoundError(RESUME, 1)` from get
// before a résumé is first stored; `UnavailableError` when the store can't be
// reached.
//
// This layer imports nothing outside `src/domain/` (enforced by Biome).

import type { Resume, ResumeDocument } from './resume'

export interface ResumeRepository {
    get(): Promise<Resume>
    /** Stores the document, replacing any before it. */
    replace(document: ResumeDocument): Promise<Resume>
}
