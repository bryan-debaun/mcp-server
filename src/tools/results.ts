import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { DomainError, type ErrorCode } from '../domain/errors'

/**
 * Creates a successful tool result with text content.
 */
export function createSuccessResult(data: unknown): CallToolResult {
    const text = typeof data === 'string' ? data : JSON.stringify(data, null, 2)

    return {
        content: [{ type: 'text', text }],
    }
}

/** A domain error's code, or `INTERNAL` for anything else (a bug, a crash). */
export type ToolErrorCode = ErrorCode | 'INTERNAL'

export function errorCodeOf(error: unknown): ToolErrorCode {
    return error instanceof DomainError ? error.code : 'INTERNAL'
}

/**
 * Creates an error tool result. The text is for people; the code, in
 * `_meta.error.code`, is for clients to branch on, so they never have to read
 * the message (#208).
 *
 * Not in `structuredContent`: the SDK's client checks structured content
 * against the tool's output schema even on an error result, so an error shape
 * there fails every tool that declares one, and the caller sees "Structured
 * content does not match" in place of the error. `_meta` is never checked.
 */
export function createErrorResult(error: unknown): CallToolResult {
    const message = error instanceof Error ? error.message : String(error)
    return {
        content: [{ type: 'text', text: `Error: ${message}` }],
        _meta: { error: { code: errorCodeOf(error), message } },
        isError: true,
    }
}
