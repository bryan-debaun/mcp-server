// Calls tools the way an MCP client does (#206): a real McpServer and Client
// over an in-memory transport, so every call passes the SDK's checks. The
// server refuses arguments the input schema doesn't allow, and it checks
// `structuredContent` against the output schema; the client checks the result
// against the schema it was told about. A tool whose result its schema
// rejects fails the test that called it, with the SDK's reason.

import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'

export interface ToolCall {
    isError: boolean
    /** The parsed JSON on success; the error text otherwise. */
    data: any
    /** The structured result a client reads; none on an error. */
    structured: Record<string, unknown> | undefined
    /** An error's code (#208), from `_meta`; none on success. */
    code: string | undefined
}

export type CallTool = (
    name: string,
    args?: Record<string, unknown>,
) => Promise<ToolCall>

export async function connectTools(
    register: (server: McpServer) => void,
): Promise<CallTool> {
    const server = new McpServer({ name: 'tool-test', version: '0.0.0' })
    register(server)
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
    const client = new Client({ name: 'tool-test', version: '0.0.0' })
    await Promise.all([server.connect(serverSide), client.connect(clientSide)])
    // Listing first is what makes the client check results against the
    // advertised output schemas, as a real client does.
    await client.listTools()

    return async (name, args = {}) => {
        const res = await client.callTool({ name, arguments: args })
        const content = res.content as Array<{ type: string; text: string }>
        const text = content[0]?.text ?? ''
        // The SDK reports a result its schema rejects as an error result;
        // that is a broken contract, never the error a test is after.
        if (res.isError && /Output validation error/.test(text)) {
            throw new Error(`${name}: ${text}`)
        }
        return {
            isError: !!res.isError,
            data: res.isError ? text : JSON.parse(text),
            structured: res.structuredContent as
                | Record<string, unknown>
                | undefined,
            code: (res._meta as { error?: { code?: string } } | undefined)
                ?.error?.code,
        }
    }
}
