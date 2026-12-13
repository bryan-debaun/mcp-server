import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { registerTool } from '../../src/tools/registration'

/**
 * The input policy every tool inherits from `registerTool` (#178): strict.
 * An argument the schema doesn't name is refused, not silently dropped, so a
 * misspelled `ratng: 5` fails loudly instead of succeeding without the rating.
 */
describe('registerTool', () => {
    let client: Client
    const received: unknown[] = []

    beforeAll(async () => {
        const server = new McpServer({
            name: 'registration-test',
            version: '0.0.0',
        })
        registerTool(
            server,
            'rate',
            {
                description: 'Rate something',
                inputSchema: { id: z.number(), rating: z.number().optional() },
            },
            async (args) => {
                received.push(args)
                return { content: [{ type: 'text', text: 'ok' }] }
            },
        )
        registerTool(
            server,
            'ping',
            { description: 'Takes no arguments' },
            async (extra) => {
                received.push(extra)
                return { content: [{ type: 'text', text: 'pong' }] }
            },
        )

        const [clientTransport, serverTransport] =
            InMemoryTransport.createLinkedPair()
        client = new Client({ name: 'registration-test', version: '0.0.0' })
        await Promise.all([
            server.connect(serverTransport),
            client.connect(clientTransport),
        ])
    })

    const text = (result: unknown) =>
        (result as CallToolResult).content
            .map((c) => (c.type === 'text' ? c.text : ''))
            .join('')

    it('accepts the arguments the schema names', async () => {
        received.length = 0
        const result = await client.callTool({
            name: 'rate',
            arguments: { id: 1, rating: 5 },
        })
        expect(result.isError).toBeFalsy()
        expect(received).toEqual([{ id: 1, rating: 5 }])
    })

    it('refuses an argument the schema does not name', async () => {
        received.length = 0
        const result = await client.callTool({
            name: 'rate',
            arguments: { id: 1, ratng: 5 },
        })
        expect(result.isError).toBe(true)
        expect(text(result)).toMatch(/unrecognized key.*ratng/i)
        expect(received).toEqual([])
    })

    it('tells clients that nothing else is accepted', async () => {
        const { tools } = await client.listTools()
        const rate = tools.find((t) => t.name === 'rate')!
        expect(rate.inputSchema).toMatchObject({ additionalProperties: false })
    })

    it('leaves a tool without an input schema alone', async () => {
        // The SDK calls such a handler as `handler(extra)`, not
        // `handler(args, extra)`; wrapping it would change what it receives.
        received.length = 0
        const result = await client.callTool({ name: 'ping', arguments: {} })
        expect(text(result)).toBe('pong')
        expect(received[0]).toHaveProperty('signal')
    })
})
