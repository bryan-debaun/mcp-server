import { Api } from './api-client.js'

/** Options for {@link createMcpClient}. */
export interface McpClientOptions {
    /** Server origin, e.g. `https://bad-mcp.onrender.com`. A trailing `/api` or `/` is tolerated. */
    baseURL: string
    /** The MCP gateway key (`MCP_API_KEY`). Required on DB-backed routes when the server sets one. */
    apiKey?: string
    /** A Supabase user JWT, for routes behind `@Security('jwt', ...)` (the admin endpoints). */
    userToken?: string
    /** Sent as `User-Agent` (server-side callers only; browsers ignore it). */
    userAgent?: string
    /** Extra headers sent with every request. */
    headers?: Record<string, string>
}

/**
 * Strip trailing slashes and a mistaken trailing `/api`: the generated client's
 * paths already start with `/api/...`, so `https://host/api` would produce
 * `/api/api/...`.
 */
export function normalizeBaseUrl(url: string): string {
    let out = url.replace(/\/+$/u, '')
    if (out.endsWith('/api')) out = out.slice(0, -4)
    return out
}

/**
 * The auth headers for a request, given which credentials the caller holds.
 *
 * The server runs two auth layers in sequence, and both want `Authorization`:
 *   1. the gateway (`mcpAuthMiddleware`) accepts the key as
 *      `Authorization: Bearer <apiKey>` OR as `X-Mcp-Api-Key: <apiKey>`;
 *   2. `@Security('jwt', ...)` expects `Authorization: Bearer <userToken>`.
 * So with a user token the JWT takes `Authorization` and the key moves to
 * `X-Mcp-Api-Key`, satisfying both. Without one, the key uses `Authorization`.
 */
export function authHeaders(
    credentials: Pick<McpClientOptions, 'apiKey' | 'userToken'>,
): Record<string, string> {
    const { apiKey, userToken } = credentials
    if (userToken) {
        return {
            Authorization: `Bearer ${userToken}`,
            ...(apiKey ? { 'X-Mcp-Api-Key': apiKey } : {}),
        }
    }
    return apiKey ? { Authorization: `Bearer ${apiKey}` } : {}
}

/** Create a client for the MCP server's REST API with the right auth headers. */
export function createMcpClient(options: McpClientOptions): Api<string> {
    const { apiKey, userToken } = options
    const headers: Record<string, string> = {
        Accept: 'application/json',
        ...(options.userAgent ? { 'User-Agent': options.userAgent } : {}),
        ...options.headers,
        ...authHeaders({ apiKey, userToken }),
    }

    // The generated client applies `securityWorker` to every endpoint marked
    // secure, and its result overrides the instance headers. Feed it the same
    // credential that went into `Authorization` so the two always agree.
    const api = new Api<string>({
        baseURL: normalizeBaseUrl(options.baseURL),
        headers,
        securityWorker: (token) =>
            token ? { headers: { Authorization: `Bearer ${token}` } } : {},
    })
    const bearer = userToken ?? apiKey
    if (bearer) api.setSecurityData(bearer)
    return api
}
