import type { InternalAxiosRequestConfig } from 'axios'
import { describe, expect, it } from 'vitest'
import {
    authHeaders,
    createMcpClient,
    type McpClientOptions,
    normalizeBaseUrl,
} from '../../packages/mcp-client/src/index.js'

/**
 * Build a client whose axios instance never touches the network: the adapter
 * records the outgoing request and answers 200. This exercises the generated
 * client's real header merging (instance defaults + securityWorker), which is
 * where the website's auth bugs used to come from.
 */
function capture(options: McpClientOptions) {
    const api = createMcpClient(options)
    const seen: InternalAxiosRequestConfig[] = []
    api.instance.defaults.adapter = async (config) => {
        seen.push(config)
        return {
            data: { books: [], total: 0 },
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
        }
    }
    return { api, seen }
}

describe('normalizeBaseUrl', () => {
    it.each([
        ['https://bad-mcp.onrender.com', 'https://bad-mcp.onrender.com'],
        ['https://bad-mcp.onrender.com/', 'https://bad-mcp.onrender.com'],
        ['https://bad-mcp.onrender.com/api', 'https://bad-mcp.onrender.com'],
        ['https://bad-mcp.onrender.com/api//', 'https://bad-mcp.onrender.com'],
    ])('%s -> %s', (input, expected) => {
        expect(normalizeBaseUrl(input)).toBe(expected)
    })
})

describe('authHeaders', () => {
    it('sends the gateway key as a bearer token when there is no user', () => {
        expect(authHeaders({ apiKey: 'k' })).toEqual({
            Authorization: 'Bearer k',
        })
    })

    it('gives Authorization to the user JWT and moves the key to X-Mcp-Api-Key', () => {
        expect(authHeaders({ apiKey: 'k', userToken: 'jwt' })).toEqual({
            Authorization: 'Bearer jwt',
            'X-Mcp-Api-Key': 'k',
        })
    })

    it('sends nothing without credentials', () => {
        expect(authHeaders({})).toEqual({})
    })
})

describe('createMcpClient', () => {
    it('calls the normalized origin with the generated /api path', async () => {
        const { api, seen } = capture({
            baseURL: 'https://example.test/api/',
            apiKey: 'k',
        })
        await api.api.listBooks()
        expect(seen).toHaveLength(1)
        expect(seen[0].baseURL).toBe('https://example.test')
        expect(seen[0].url).toBe('/api/books')
    })

    it('read path: the key goes in Authorization on a secured route', async () => {
        const { api, seen } = capture({
            baseURL: 'https://x.test',
            apiKey: 'k',
        })
        await api.api.listBooks()
        expect(seen[0].headers.Authorization).toBe('Bearer k')
        expect(seen[0].headers['X-Mcp-Api-Key']).toBeUndefined()
    })

    it('admin path: JWT in Authorization survives securityWorker, key in X-Mcp-Api-Key', async () => {
        const { api, seen } = capture({
            baseURL: 'https://x.test',
            apiKey: 'k',
            userToken: 'jwt',
        })
        await api.api.createBook({ title: 'T' })
        expect(seen[0].method).toBe('post')
        expect(seen[0].headers.Authorization).toBe('Bearer jwt')
        expect(seen[0].headers['X-Mcp-Api-Key']).toBe('k')
    })

    it('sends Accept and an optional User-Agent', async () => {
        const { api, seen } = capture({
            baseURL: 'https://x.test',
            userAgent: 'bryandebaun.dev',
        })
        await api.api.listBooks()
        expect(seen[0].headers.Accept).toBe('application/json')
        expect(seen[0].headers['User-Agent']).toBe('bryandebaun.dev')
        expect(seen[0].headers.Authorization).toBeUndefined()
    })
})
