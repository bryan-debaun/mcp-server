// The résumé download-request REST contract (#139, #243, #219), as the TSOA
// `ResumeDownloadRequestsController` published it.

import { z } from 'zod'
import '../../openapi/extend'
import { DOWNLOAD_REQUEST_STATUSES } from '../../domain/publishing/download-request'

const closed = { additionalProperties: false } as any

export const ResumeDownloadStatusSchema = z
    .enum(DOWNLOAD_REQUEST_STATUSES)
    .openapi('ResumeDownloadStatus')

export const ResumeDownloadReadStatusSchema = z
    .union([ResumeDownloadStatusSchema, z.enum(['all'])])
    .openapi('ResumeDownloadReadStatus', {
        description: 'List filter; `all` returns every status.',
    })

export const ResumeDownloadRequestSchema = z
    .object({
        id: z.string(),
        userId: z.string(),
        userEmail: z.string(),
        reason: z.string().nullable().optional(),
        status: ResumeDownloadStatusSchema,
        adminNote: z.string().nullable().optional(),
        downloadCount: z.number(),
        createdAt: z.string(),
        approvedAt: z.string().nullable().optional(),
        expiresAt: z.string().nullable().optional(),
    })
    .openapi('ResumeDownloadRequest', closed)

export const ListResumeDownloadRequestsResponseSchema = z
    .object({
        requests: z.array(ResumeDownloadRequestSchema),
        total: z.number(),
        limit: z.number(),
        offset: z.number(),
    })
    .openapi('ListResumeDownloadRequestsResponse', closed)

export const CreateResumeDownloadRequestBodySchema = z
    .object({
        reason: z.string().optional().openapi({
            description: 'Optional note from the user explaining the request.',
        }),
    })
    .strict()
    .openapi('CreateResumeDownloadRequestBody')

export const AdminNoteBodySchema = z
    .object({
        adminNote: z
            .string()
            .optional()
            .openapi({ description: 'Optional internal admin note.' }),
    })
    .strict()
    .openapi('AdminNoteBody')

/** A parameter's description, kept off its schema so a `$ref` stays bare. */
const described = (description: string) => ({ param: { description } }) as any

export const ListResumeDownloadRequestsQuerySchema = z.object({
    status: ResumeDownloadReadStatusSchema.optional().openapi(
        described('Filter by stored status (default: all)'),
    ),
    userId: z.string().optional().openapi(described('Filter to a single user')),
    limit: z
        .number()
        .optional()
        .openapi(described('Maximum number of results (default 50)')),
    offset: z
        .number()
        .optional()
        .openapi(described('Number of results to skip (default 0)')),
})

export const DownloadRequestIdParamsSchema = z.object({
    id: z.string().openapi(described('Request id')),
})
