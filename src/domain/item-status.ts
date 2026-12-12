// `ItemStatus`: where I am with a work (ADR 0004, ADR 0011).

export const ITEM_STATUSES = [
    'NOT_STARTED',
    'IN_PROGRESS',
    'COMPLETED',
] as const
export type ItemStatus = (typeof ITEM_STATUSES)[number]

/**
 * Read a status from loose input: "In progress", "in-progress", "IN_PROGRESS"
 * and "finished" are all accepted. Returns undefined when the input is absent
 * or unrecognised, so callers decide whether that is an error.
 */
export function parseItemStatus(input?: string | null): ItemStatus | undefined {
    if (input === undefined || input === null) return undefined
    const s = input
        .trim()
        .toUpperCase()
        .replace(/\s+/g, '_')
        .replace(/-+/g, '_')
    switch (s) {
        case 'NOT_STARTED':
        case 'NOTSTARTED':
            return 'NOT_STARTED'
        case 'IN_PROGRESS':
        case 'INPROGRESS':
            return 'IN_PROGRESS'
        case 'COMPLETED':
        case 'FINISHED':
            return 'COMPLETED'
        default:
            return undefined
    }
}

/** The human label for a status. Unknown values pass through unchanged. */
export function itemStatusLabel(
    status?: ItemStatus | string,
): string | undefined {
    if (!status) return undefined
    switch (status) {
        case 'NOT_STARTED':
            return 'Not started'
        case 'IN_PROGRESS':
            return 'In progress'
        case 'COMPLETED':
            return 'Completed'
        default:
            return String(status)
    }
}
