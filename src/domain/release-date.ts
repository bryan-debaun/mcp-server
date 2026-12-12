// `ReleaseDate`: when a work came out, as a calendar date with no time of day
// or zone (ADR 0011). The database keeps it as a `DATE` (#232); the API keeps
// its ISO strings, at midnight UTC.

/** The UTC calendar day of `value`, at midnight UTC. Null stays null. */
export function toReleaseDate(value: Date | null | undefined): Date | null {
    if (value === null || value === undefined) return null
    return new Date(
        Date.UTC(
            value.getUTCFullYear(),
            value.getUTCMonth(),
            value.getUTCDate(),
        ),
    )
}
