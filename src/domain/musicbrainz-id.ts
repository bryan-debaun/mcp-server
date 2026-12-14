// A MusicBrainz id (#284): a UUID, as MusicBrainz writes it (lower case).

import { ValidationError } from './errors'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

/** Whether `value` is a MusicBrainz id, in any case. */
export function isMusicBrainzId(value: string): boolean {
    return UUID.test(value.trim().toLowerCase())
}

/** The id in lower case, or a `ValidationError` naming the field. */
export function musicBrainzId(field: string, value: string): string {
    const id = value.trim().toLowerCase()
    if (!UUID.test(id)) {
        throw new ValidationError(
            `Invalid ${field}: expected a MusicBrainz id (a UUID)`,
        )
    }
    return id
}
