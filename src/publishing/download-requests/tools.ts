// The résumé download-request tools (#139, #145), over the download-request
// use cases (#243) rather than the database client. Names, inputs and output
// shapes are as they were.

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { Services } from '../../composition'
import {
    APPROVAL_WINDOW_HOURS,
    MAX_DOWNLOADS,
    QUOTA_MAX,
    QUOTA_WINDOW_DAYS,
} from '../../domain/publishing/download-request'
import {
    ApproveResumeDownloadRequestInputSchema,
    CreateResumeDownloadRequestInputSchema,
    DenyResumeDownloadRequestInputSchema,
    GetResumeDownloadRequestInputSchema,
    ListResumeDownloadRequestsInputSchema,
    RecordResumeDownloadInputSchema,
} from '../../tools/db/resume-download-requests/schemas'
import { registerTool } from '../../tools/registration'
import { toolResult as result } from '../../tools/results'
import {
    ListResumeDownloadRequestsResponseSchema,
    ResumeDownloadRequestSchema,
} from './definition'

// The REST contract's schemas, loose so a client checking results against
// them accepts a field the contract doesn't name yet (#206).
const request = ResumeDownloadRequestSchema.loose()

export function registerDownloadRequestTools(
    server: McpServer,
    services: Services,
): void {
    const requests = () => services.downloadRequests

    registerTool(
        server,
        'create-resume-download-request',
        {
            title: 'Create Résumé Download Request',
            description:
                'Create a résumé-download request for a user. Enforces a per-user quota ' +
                `(max ${QUOTA_MAX} in the trailing ${QUOTA_WINDOW_DAYS} days).`,
            inputSchema: CreateResumeDownloadRequestInputSchema,
            outputSchema: request,
        },
        (args) => result(() => requests().create(args)),
    )
    registerTool(
        server,
        'list-resume-download-requests',
        {
            title: 'List Résumé Download Requests',
            description:
                'List résumé-download requests (admin). Filter by stored status and/or user. ' +
                'Output status reflects lazy expiry (an approved row past its window shows as expired).',
            inputSchema: ListResumeDownloadRequestsInputSchema,
            outputSchema: ListResumeDownloadRequestsResponseSchema.loose(),
        },
        (args) => result(() => requests().list(args)),
    )
    registerTool(
        server,
        'get-resume-download-request',
        {
            title: 'Get Résumé Download Request',
            description: 'Get a résumé-download request by id (admin).',
            inputSchema: GetResumeDownloadRequestInputSchema,
            outputSchema: request,
        },
        ({ id }) => result(() => requests().get(id)),
    )
    registerTool(
        server,
        'approve-resume-download-request',
        {
            title: 'Approve Résumé Download Request',
            description:
                'Approve a pending résumé-download request (admin). Sets approvedAt and a ' +
                `${APPROVAL_WINDOW_HOURS}h download window.`,
            inputSchema: ApproveResumeDownloadRequestInputSchema,
            outputSchema: request,
        },
        ({ id, adminNote }) => result(() => requests().approve(id, adminNote)),
    )
    registerTool(
        server,
        'deny-resume-download-request',
        {
            title: 'Deny Résumé Download Request',
            description: 'Deny a pending résumé-download request (admin).',
            inputSchema: DenyResumeDownloadRequestInputSchema,
            outputSchema: request,
        },
        ({ id, adminNote }) => result(() => requests().deny(id, adminNote)),
    )
    registerTool(
        server,
        'record-resume-download',
        {
            title: 'Record Résumé Download',
            description:
                'Record a download against an approved request and enforce the cap ' +
                `(max ${MAX_DOWNLOADS} per approval). Atomically increments ` +
                'downloadCount and flips status to fulfilled once the cap is reached; ' +
                'errors if the request is not approved, expired, or already at the cap.',
            inputSchema: RecordResumeDownloadInputSchema,
            outputSchema: request,
        },
        ({ id }) => result(() => requests().recordDownload(id)),
    )
}
