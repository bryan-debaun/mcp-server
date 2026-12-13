// The résumé routes, Zod-first (ADR 0010, #219). They replace the TSOA
// `ResumeController` with its contract unchanged:
//   - `GET /api/resume` (gateway key): `basics.privateContact` removed, safe
//     to render on the public page;
//   - `GET /api/resume/full` (gateway key or admin JWT): the whole document,
//     for the gated render and the PDF generator;
//   - `PUT /api/resume` (admin JWT): replace the document.

import { servicesOf } from '../../http/services'
import { defineRoute, type ZodRoute } from '../../http/zod-route'
import { ResumeDocumentSchema, ResumeResponseSchema } from './definition'

const tags = ['Resume']
const notFound = { 404: 'Résumé not found' }

export const resumeRoutes: ZodRoute[] = [
    defineRoute({
        method: 'get',
        path: '/api/resume',
        operationId: 'GetResume',
        description: 'Public résumé — private contact fields removed.',
        tags,
        security: [{ api_key: [] }],
        success: {
            status: 200,
            description: 'Résumé retrieved',
            schema: ResumeResponseSchema,
        },
        errors: notFound,
        handler: ({ req }) => servicesOf(req).resume.get(),
    }),
    defineRoute({
        method: 'get',
        path: '/api/resume/full',
        operationId: 'GetResumeFull',
        description:
            'Full résumé including private contact. Server-to-server (API-key) or admin.',
        tags,
        security: [{ api_key: [] }, { jwt: ['admin'] }],
        success: {
            status: 200,
            description: 'Full résumé retrieved',
            schema: ResumeResponseSchema,
        },
        errors: notFound,
        handler: ({ req }) =>
            servicesOf(req).resume.get({ includePrivate: true }),
    }),
    defineRoute({
        method: 'put',
        path: '/api/resume',
        operationId: 'PutResume',
        description: 'Replace the singleton résumé document (admin only).',
        tags,
        security: [{ jwt: ['admin'] }],
        body: { schema: ResumeDocumentSchema },
        success: {
            status: 200,
            description: 'Résumé updated',
            schema: ResumeResponseSchema,
        },
        errors: { 400: 'Invalid résumé document', 401: 'Unauthorized' },
        handler: ({ req, body }) => servicesOf(req).resume.replace(body),
    }),
]
