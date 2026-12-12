// `POST /api/admin/spotify/oauth-callback`, Zod-first (ADR 0010, #219). It
// replaces the TSOA `SpotifyAdminController` with the same behaviour and
// contract.
//
// The route declares no security of its own, as the controller didn't: what
// guards it is the MCP gateway key, which `mcpAuthMiddleware` requires of
// every route registered after it.

import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import '../../openapi/extend'
import { config } from '../../config'
import { logger } from '../../logger'
import { httpError } from '../controllers/_http-errors'
import { defineRoute, type ZodRoute } from '../zod-route'

const SeedRequestSchema = z
    .object({
        code: z.string().optional(),
        refreshToken: z.string().optional(),
    })
    .strict()
    .openapi('SeedRequest', { additionalProperties: false })

const SeedResponseSchema = z
    .object({
        success: z.boolean(),
        persistedToEnvFile: z.boolean().optional(),
        message: z.string().optional(),
    })
    .openapi('SeedResponse', { additionalProperties: false })

type SeedRequest = z.output<typeof SeedRequestSchema>

/** A `code` exchanged for tokens server-side: the refresh token. */
async function exchangeCode(code: string): Promise<string> {
    const { clientId, clientSecret, redirectUri } = config.spotify
    if (!clientId || !clientSecret || !redirectUri) {
        throw httpError(
            400,
            'SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET / SPOTIFY_REDIRECT_URI must be configured to exchange code',
        )
    }
    const auth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64')
    const res = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
            grant_type: 'authorization_code',
            code,
            redirect_uri: redirectUri,
        }).toString(),
    })
    if (!res.ok) {
        throw new Error(
            `Failed to exchange code: ${res.status} ${await res.text()}`,
        )
    }
    const json: any = await res.json()
    if (!json.refresh_token) {
        throw new Error('Spotify did not return a refresh_token')
    }
    return json.refresh_token
}

/** Outside production, keep the token in `.env.local` for the next start. */
function persistToEnvFile(refreshToken: string): boolean {
    if (config.isProduction) return false
    try {
        const envPath = path.resolve(process.cwd(), '.env.local')
        let content = ''
        try {
            content = fs.readFileSync(envPath, { encoding: 'utf8' })
        } catch {
            content = ''
        }
        const key = 'SPOTIFY_REFRESH_TOKEN'
        const line = new RegExp(`^${key}=.*$`, 'm')
        if (line.test(content)) {
            content = content.replace(line, `${key}=${refreshToken}`)
        } else {
            if (content && !content.endsWith('\n')) content += '\n'
            content += `${key}=${refreshToken}\n`
        }
        fs.writeFileSync(envPath, content, { encoding: 'utf8' })
        return true
    } catch (err) {
        // Not fatal: report it as not persisted.
        logger.error('spotify-admin: failed to persist .env.local', err)
        return false
    }
}

async function seedRefreshToken(body: SeedRequest) {
    if (!body.code && !body.refreshToken) {
        logger.error(
            'spotify-admin: validation failed - missing code or refreshToken',
        )
        throw httpError(400, 'Either `code` or `refreshToken` must be provided')
    }
    try {
        const refreshToken = body.code
            ? await exchangeCode(body.code)
            : (body.refreshToken as string)

        // The adapter reads its own override, not process.env, so seed it
        // in-process to use the token at once.
        const adapter = await import('../../adapters/spotify/spotify-adapter')
        adapter.setSpotifyRefreshToken(refreshToken)
        const persisted = persistToEnvFile(refreshToken)

        // Start (or restart) the adapter; it no-ops if still unconfigured.
        try {
            await adapter.startSpotifyAdapter()
        } catch (err) {
            logger.error(
                'spotify-admin: failed to start adapter after seeding token',
                err,
            )
        }
        return { success: true, persistedToEnvFile: persisted }
    } catch (err: any) {
        logger.error('spotify-admin: seedRefreshToken failed', err)
        if (err?.status === 400) throw err
        throw httpError(500, err?.message ?? 'Failed to seed refresh token')
    }
}

export const spotifyAdminRoutes: ZodRoute[] = [
    defineRoute({
        method: 'post',
        path: '/api/admin/spotify/oauth-callback',
        operationId: 'SeedRefreshToken',
        description:
            "Accept a Spotify OAuth `code` (server-side exchange) or a `refreshToken` and seed\nthe server's SPOTIFY_REFRESH_TOKEN value so the adapter can start.\n\nNotes:\n- This endpoint is intended as a one-time admin helper. In production prefer setting\n  `SPOTIFY_REFRESH_TOKEN` via your host/secret manager (Render, etc.).\n- When running in `development` this will also persist the token to `.env.local`.",
        tags: ['Admin'],
        security: [],
        body: { schema: SeedRequestSchema },
        success: {
            status: 200,
            description: 'Refresh token seeded',
            schema: SeedResponseSchema,
        },
        errors: { 400: 'Invalid request', 500: 'Server error' },
        handler: ({ body }) => seedRefreshToken(body),
    }),
]
