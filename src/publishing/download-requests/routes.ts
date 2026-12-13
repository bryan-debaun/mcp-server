// The résumé download-request routes, Zod-first (ADR 0010, #219). They
// replace the TSOA `ResumeDownloadRequestsController` with its contract
// unchanged: the backend of the gated résumé download on bryandebaun.dev.
//
// A signed-in user requests the contact-bearing résumé; an admin approves or
// denies; an approval opens a 72-hour window with a 3-download cap. Identity
// (`userId`, `userEmail`) always comes from the caller's verified JWT, never
// the body, so a user can only ask on their own behalf.

import type { Request } from 'express'
import { httpError } from '../../http/http-error'
import { servicesOf } from '../../http/services'
import { defineRoute, type ZodRoute } from '../../http/zod-route'
import {
    AdminNoteBodySchema,
    CreateResumeDownloadRequestBodySchema,
    DownloadRequestIdParamsSchema,
    ListResumeDownloadRequestsQuerySchema,
    ListResumeDownloadRequestsResponseSchema,
    ResumeDownloadRequestSchema,
} from './definition'

const tags = ['ResumeDownloadRequests']
const admin = [{ jwt: ['admin'] }]
const params = DownloadRequestIdParamsSchema
const notFound = { 404: 'Request not found' }
const base = '/api/resumeDownloadRequests'

/**
 * The caller's identity, from the verified JWT the security check put on the
 * request. The check guarantees a valid token; the claims are still guarded.
 */
function requester(req: Request): { userId: string; userEmail: string } {
    const user = (req as any).user
    const userId: string | undefined = user?.sub
    const userEmail: string | undefined = user?.email
    if (!userId) throw httpError(401, 'Token missing subject claim')
    if (!userEmail) throw httpError(400, 'Token missing email claim')
    return { userId, userEmail }
}

export const downloadRequestRoutes: ZodRoute[] = [
    defineRoute({
        method: 'post',
        path: base,
        operationId: 'CreateRequest',
        description:
            'Create a résumé-download request for the authenticated user.\nEnforces a per-user quota (max 3 in the trailing 30 days) → 429.',
        tags,
        security: [{ jwt: [] }],
        body: { schema: CreateResumeDownloadRequestBodySchema },
        success: {
            status: 201,
            description: 'Request created',
            schema: ResumeDownloadRequestSchema,
        },
        errors: { 401: 'Unauthorized', 429: 'Quota exceeded' },
        handler: ({ req, body }) =>
            servicesOf(req).downloadRequests.create({
                ...requester(req),
                reason: body.reason,
            }),
    }),
    defineRoute({
        method: 'get',
        path: base,
        operationId: 'ListRequests',
        description: 'List résumé-download requests (admin).',
        tags,
        security: admin,
        query: ListResumeDownloadRequestsQuerySchema,
        success: {
            status: 200,
            description: 'Requests retrieved',
            schema: ListResumeDownloadRequestsResponseSchema,
        },
        handler: ({ req, query }) =>
            servicesOf(req).downloadRequests.list(query),
    }),
    defineRoute({
        method: 'get',
        path: `${base}/{id}`,
        operationId: 'GetRequest',
        description: 'Get a résumé-download request by id (admin).',
        tags,
        security: admin,
        params,
        success: {
            status: 200,
            description: 'Request retrieved',
            schema: ResumeDownloadRequestSchema,
        },
        errors: notFound,
        handler: ({ req, params }) =>
            servicesOf(req).downloadRequests.get(params.id),
    }),
    defineRoute({
        method: 'patch',
        path: `${base}/{id}/approve`,
        operationId: 'ApproveRequest',
        description:
            'Approve a pending request (admin). Sets approvedAt and a 72h window.',
        tags,
        security: admin,
        params,
        body: { schema: AdminNoteBodySchema },
        success: {
            status: 200,
            description: 'Request approved',
            schema: ResumeDownloadRequestSchema,
        },
        errors: { ...notFound, 409: 'Request is not pending' },
        handler: ({ req, params, body }) =>
            servicesOf(req).downloadRequests.approve(params.id, body.adminNote),
    }),
    defineRoute({
        method: 'patch',
        path: `${base}/{id}/deny`,
        operationId: 'DenyRequest',
        description: 'Deny a pending request (admin).',
        tags,
        security: admin,
        params,
        body: { schema: AdminNoteBodySchema },
        success: {
            status: 200,
            description: 'Request denied',
            schema: ResumeDownloadRequestSchema,
        },
        errors: { ...notFound, 409: 'Request is not pending' },
        handler: ({ req, params, body }) =>
            servicesOf(req).downloadRequests.deny(params.id, body.adminNote),
    }),
    defineRoute({
        method: 'post',
        path: `${base}/{id}/record-download`,
        operationId: 'RecordDownload',
        description:
            "Record a download against an approved request and enforce the cap (#145).\nServer-to-server (API-key): the website's download route calls this before\nserving the PDF. Atomically increments downloadCount and flips status to\nfulfilled once the cap (3) is reached.",
        tags,
        security: [{ api_key: [] }],
        params,
        success: {
            status: 200,
            description: 'Download recorded',
            schema: ResumeDownloadRequestSchema,
        },
        errors: {
            ...notFound,
            409: 'Download cap reached or request not approved',
            410: 'Download window has expired',
        },
        handler: ({ req, params }) =>
            servicesOf(req).downloadRequests.recordDownload(params.id),
    }),
]
