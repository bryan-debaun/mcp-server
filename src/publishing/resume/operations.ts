// The résumé use cases (#147, #243), shared by the MCP tools and the REST
// routes. The privacy rule comes from `src/domain/publishing/`; the
// document's shape is checked here, since the domain takes no Zod.

import { ValidationError } from '../../domain/errors'
import {
    publicDocument,
    type ResumeDocument,
} from '../../domain/publishing/resume'
import type { ResumeRepository } from '../../domain/publishing/resume-repository'
import { ResumeDocumentSchema } from '../../tools/db/resume/schemas'

/** The résumé as the API publishes it: the date as an ISO string. */
export interface ResumeResource {
    document: ResumeDocument
    updatedAt: string
}

export interface ResumeOperations {
    /**
     * The stored résumé. Without `includePrivate` (the default),
     * `basics.privateContact` is removed: that read is safe to show anyone.
     */
    get(options?: { includePrivate?: boolean }): Promise<ResumeResource>
    /** Replace the document, after checking its top-level shape. */
    replace(document: unknown): Promise<ResumeResource>
}

function validDocument(document: unknown): ResumeDocument {
    const parsed = ResumeDocumentSchema.safeParse(document)
    if (parsed.success) return parsed.data
    const detail = parsed.error.issues
        .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
        .join('; ')
    throw new ValidationError(`Invalid resume document: ${detail}`)
}

export function createResumeOperations(
    repository: ResumeRepository,
): ResumeOperations {
    return {
        async get({ includePrivate = false } = {}) {
            const resume = await repository.get()
            return {
                document: includePrivate
                    ? resume.document
                    : publicDocument(resume.document),
                updatedAt: resume.updatedAt.toISOString(),
            }
        },

        async replace(document) {
            const resume = await repository.replace(validDocument(document))
            return {
                document: resume.document,
                updatedAt: resume.updatedAt.toISOString(),
            }
        },
    }
}
