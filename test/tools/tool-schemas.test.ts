import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { beforeAll, describe, expect, it } from 'vitest'
import { registerTools } from '../../src/tools/index'

/**
 * `inputSchema` is the contract every MCP client sees.
 *
 * The Zod schemas in `src/tools/**\/schemas.ts` are not the interface — the
 * JSON Schema the SDK *derives* from them is, and that derivation is owned by
 * whichever Zod major is installed. Nothing tested it. Upgrading zod 3 -> 4
 * rewrote 69 of 71 tool schemas, dropped `additionalProperties: false` from 78
 * places to 4, and the entire suite stayed green, because no assertion had ever
 * looked at the generated output.
 *
 * Same shape as the `$queryRawUnsafe` and unregistered-metric bugs: the tests
 * agreed with the code while neither was looking at the thing that moved.
 *
 * So this snapshots the derived schemas. It is deliberately not a test of the
 * Zod source — a dependency upgrade can rewrite the output without touching a
 * line of ours, which is precisely the case it exists to catch. When it fails,
 * read the diff and decide whether the contract change was intended before
 * running `vitest -u`.
 */
/**
 * The tools that return no structured content, and why (#206). Every other
 * tool declares an output schema, which the SDK checks each result against.
 */
const WITHOUT_OUTPUT_SCHEMA: Record<string, string> = {
    'build-parlay':
        'not backed by the database: The Odds API and pure odds math, a follow-up',
    devig: 'not backed by the database: The Odds API and pure odds math, a follow-up',
    'find-arbitrage':
        'not backed by the database: The Odds API and pure odds math, a follow-up',
    'find-positive-ev':
        'not backed by the database: The Odds API and pure odds math, a follow-up',
    'get-odds':
        'not backed by the database: The Odds API and pure odds math, a follow-up',
    'get-scores':
        'not backed by the database: The Odds API and pure odds math, a follow-up',
    'list-events':
        'not backed by the database: The Odds API and pure odds math, a follow-up',
    'list-sports':
        'not backed by the database: The Odds API and pure odds math, a follow-up',
    'lookup-title':
        'its draft is a different object for each kind; an output schema is one object',
    'prepare-bet-slip': 'computes a slip from its input; nothing is stored',
}

describe('MCP tool input schemas', () => {
    let tools: Array<{
        name: string
        inputSchema: unknown
        outputSchema?: unknown
    }>

    beforeAll(async () => {
        const server = new McpServer({ name: 'schema-test', version: '0.0.0' })
        registerTools(server)

        const [clientTransport, serverTransport] =
            InMemoryTransport.createLinkedPair()
        const client = new Client({ name: 'schema-test', version: '0.0.0' })
        await Promise.all([
            server.connect(serverTransport),
            client.connect(clientTransport),
        ])

        const listed = await client.listTools()
        tools = listed.tools
            .map((t) => ({
                name: t.name,
                inputSchema: t.inputSchema,
                outputSchema: t.outputSchema,
            }))
            .sort((a, b) => a.name.localeCompare(b.name))
    })

    it('registers every tool with an object input schema', () => {
        // A floor that catches a lost registration: 56 tools since the GitHub
        // ones went (#210).
        expect(tools.length).toBeGreaterThan(50)
        const malformed = tools.filter(
            (t) => (t.inputSchema as { type?: string })?.type !== 'object',
        )
        expect(malformed.map((t) => t.name)).toEqual([])
    })

    it('refuses unknown arguments on every tool', () => {
        // `registerTool` makes every input strict (#178). A tool registered
        // some other way would strip unknown keys silently; this finds it.
        const loose = tools.filter(
            (t) =>
                (t.inputSchema as { additionalProperties?: unknown })
                    ?.additionalProperties !== false,
        )
        expect(loose.map((t) => t.name)).toEqual([])
    })

    it('exposes no duplicate tool names', () => {
        const names = tools.map((t) => t.name)
        expect(names).toEqual([...new Set(names)])
    })

    it('declares an output schema on every tool but the listed few (#206)', () => {
        const without = tools
            .filter((t) => t.outputSchema === undefined)
            .map((t) => t.name)
        expect(without).toEqual(Object.keys(WITHOUT_OUTPUT_SCHEMA).sort())
    })

    it('matches the recorded client-facing schemas', async () => {
        const inputs = tools.map(({ name, inputSchema }) => ({
            name,
            inputSchema,
        }))
        await expect(
            `${JSON.stringify(inputs, null, 2)}\n`,
        ).toMatchFileSnapshot('./__snapshots__/tool-schemas.json')
    })

    it('matches the recorded output schemas (#206)', async () => {
        // What clients check results against: a schema change here changes
        // what every client accepts, so read the diff before `vitest -u`.
        const outputs = tools
            .filter((t) => t.outputSchema !== undefined)
            .map(({ name, outputSchema }) => ({ name, outputSchema }))
        await expect(
            `${JSON.stringify(outputs, null, 2)}\n`,
        ).toMatchFileSnapshot('./__snapshots__/tool-output-schemas.json')
    })
})
