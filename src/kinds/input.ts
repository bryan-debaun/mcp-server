// Reading loose input (a tool call's arguments, a request body) into domain
// terms. Shared by every kind's use cases; the domain does the validating.

import { ValidationError } from '../domain/errors'

/** "" and null clear a date; anything else must parse. */
export function parseDate(
    field: string,
    value: unknown,
): Date | null | undefined {
    if (value === undefined) return undefined
    if (value === null || value === '') return null
    const date = new Date(value as string)
    if (Number.isNaN(date.getTime())) {
        throw new ValidationError(`Invalid ${field}: not a date`)
    }
    return date
}
