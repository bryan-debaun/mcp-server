// The résumé REST contract (#147, #243, #219), as the TSOA `ResumeController`
// published it. JSON Resume is extensible, so the document and its `basics`
// stay open: unknown fields are kept, not refused.

import { z } from 'zod'
import '../../openapi/extend'

const closed = { additionalProperties: false } as any
/**
 * Any JSON value. Zod would publish it `nullable`; `nullable: false` (the
 * default, so the same as TSOA's `{}`) keeps it as it was, as for a bet's legs.
 */
const anything = () => z.unknown().openapi({ nullable: false } as any)

export const ResumePrivateContactSchema = z
    .object({
        email: z.string().optional(),
        phone: z.string().optional(),
    })
    .catchall(anything())
    .openapi('ResumePrivateContact', {
        description:
            'JSON Resume private contact fields — never returned by the public GET.',
    })

export const ResumeBasicsSchema = z
    .object({
        name: z.string(),
        label: z.string().optional(),
        url: z.string().optional(),
        summary: z.string().optional(),
        privateContact: ResumePrivateContactSchema.optional(),
    })
    .catchall(anything())
    .openapi('ResumeBasics')

export const ResumeDocumentSchema = z
    .object({
        basics: ResumeBasicsSchema,
        work: z.array(anything()).optional(),
        education: z.array(anything()).optional(),
        skills: z.array(anything()).optional(),
        projects: z.array(anything()).optional(),
    })
    .catchall(anything())
    .openapi('ResumeDocument', {
        description:
            'The JSON Resume document. Open-ended (index signatures) — JSON Resume is extensible.',
    })

export const ResumeResponseSchema = z
    .object({ document: ResumeDocumentSchema, updatedAt: z.string() })
    .openapi('ResumeResponse', closed)
