// A link the website will put in an `href` or an `<img src>` (#279): an
// absolute http(s) URL, so a `javascript:` or `data:` value never reaches a
// page.

import { ValidationError } from './errors'

/**
 * `value`, trimmed, if it is an absolute http(s) URL, else a
 * `ValidationError`. Kept as written rather than normalised, so a stored
 * link reads back the way it was given.
 */
export function webUrl(field: string, value: string): string {
    const text = value.trim()
    let url: URL
    try {
        url = new URL(text)
    } catch {
        throw new ValidationError(`Invalid ${field}: not a URL`)
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
        throw new ValidationError(`Invalid ${field}: must be an http(s) URL`)
    }
    return text
}
