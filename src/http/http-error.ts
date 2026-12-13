/** An error carrying the HTTP status the global handler answers with. */
export function httpError(
    status: number,
    message: string,
): Error & { status: number } {
    const e = new Error(message) as Error & { status: number }
    e.status = status
    return e
}
