// The ContentCreator kind's Zod shapes: the tool inputs, the published
// resource, and the REST request shapes (ADR 0011, #230).
//
// The REST shapes reproduce what TSOA published for
// `ContentCreatorsController`; the PUT body's `id` is optional and deprecated
// since #233.

import { z } from 'zod'
import '../../openapi/extend'
import { deprecatedBodyId } from '../tsoa-contract'

// ---------------------------------------------------------------------------
// MCP tool inputs
// ---------------------------------------------------------------------------

export const CreateContentCreatorInput = {
    name: z.string().describe('Content creator name'),
    description: z
        .string()
        .optional()
        .describe('Description of content creator'),
    website: z.string().optional().describe('Website URL'),
}

export const UpdateContentCreatorInput = {
    name: z.string().optional().describe('Content creator name'),
    description: z
        .string()
        .optional()
        .describe('Description of content creator'),
    website: z.string().optional().describe('Website URL'),
}

export const ContentCreatorFilterInput = {
    search: z.string().optional().describe('Search in name and description'),
}

// ---------------------------------------------------------------------------
// The published resource
// ---------------------------------------------------------------------------

/** A content creator as the API publishes it. */
export const ContentCreatorSchema = z
    .object({
        id: z
            .number()
            .describe("The creator's id (since #233; before, the old table's)"),
        name: z.string(),
        description: z.string().optional(),
        website: z.string().optional(),
        createdAt: z.string(),
        updatedAt: z.string(),
    })
    .openapi('ContentCreator', { additionalProperties: false })

// ---------------------------------------------------------------------------
// REST request shapes, as TSOA published them
// ---------------------------------------------------------------------------

/** `POST /api/content-creators`. */
export const CreateContentCreatorRequestSchema = z
    .object({
        name: z.string(),
        description: z.string().optional(),
        website: z.string().optional(),
    })
    .strict()
    .openapi('CreateContentCreatorRequest')

/** `PUT /api/content-creators/{id}`. The path decides which creator changes. */
export const UpdateContentCreatorRequestSchema = z
    .object({
        id: deprecatedBodyId(),
        name: z.string().optional(),
        description: z.string().optional(),
        website: z.string().optional(),
    })
    .strict()
    .openapi('UpdateContentCreatorRequest')

/** `GET /api/content-creators`. */
export const ListContentCreatorsQuerySchema = z.object({
    search: z.string().optional(),
    limit: z.number().optional(),
    offset: z.number().optional(),
})
