// The repository port every catalog kind implements (ADR 0011). One generic
// shape, so the kind factory (#229) can drive any kind the same way.
//
// Implementations throw domain errors, never return sentinels:
//   - `NotFoundError` from get/update/delete when the id doesn't exist;
//   - `ConflictError` when a uniqueness rule would break;
//   - `ValidationError` when a reference (e.g. an author id) doesn't exist;
//   - `UnavailableError` when the store can't be reached. An empty list
//     always means "nothing matched", never "no database".

export interface Page {
    limit: number
    offset: number
}

export interface CatalogRepository<View, Draft, Patch, Filter> {
    list(filter: Filter, page: Page): Promise<View[]>
    /** How many entries match the filter, whatever the page (#275). */
    count(filter: Filter): Promise<number>
    get(id: number): Promise<View>
    create(draft: Draft): Promise<View>
    update(id: number, patch: Patch): Promise<View>
    delete(id: number): Promise<View>
}

/** The source of "now". Injected so time-dependent rules can be tested. */
export type Clock = () => Date

export const systemClock: Clock = () => new Date()
