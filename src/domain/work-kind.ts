// `WorkKind`: which kind of work something is: "movie", "book" and so on
// (ADR 0011).
//
// Deliberately not a union of the known kinds. The set of kinds is whatever
// the registry (`src/kinds/index.ts`) holds, so adding a kind never edits the
// domain. The brand only says "this string was checked to look like a kind
// name".

import { ValidationError } from './errors'

declare const workKindBrand: unique symbol
/** A kind name: lower case, starting with a letter. Make one with `workKind`. */
export type WorkKind = string & { readonly [workKindBrand]: true }

const KIND_NAME = /^[a-z][a-z0-9-]*$/

/** Accept a kind name or throw a `ValidationError`. */
export function workKind(name: string): WorkKind {
    if (!KIND_NAME.test(name)) {
        throw new ValidationError(
            `Invalid kind name "${name}": use lower-case letters, digits and hyphens`,
        )
    }
    return name as WorkKind
}
