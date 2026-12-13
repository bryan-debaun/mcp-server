import { z } from 'zod'
import '../openapi/extend'

// The paging fields of a kind's list response (#275).
//
// `total` was always the size of the page returned, not the number of
// matches, and clients may rely on that, so it stays. `count` is the number
// a client pages with: every entry the filter matches, whatever `limit` and
// `offset` were.

export const pageTotal = z
    .number()
    .describe('How many entries this page holds (not the number of matches)')

export const pageCount = z
    .number()
    .describe('How many entries match the filter, across every page')
