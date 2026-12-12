import type {
    OperationObject,
    PathItemObject,
    PathsObject,
} from 'openapi3-ts/oas30'

/**
 * The keys of a path item that hold an operation. The others (`parameters`,
 * `summary`, `servers`, `x-…` extensions) are not operations, so walking
 * `Object.keys(pathItem)` would treat them as if they were.
 */
const HTTP_METHODS = [
    'get',
    'put',
    'post',
    'delete',
    'options',
    'head',
    'patch',
    'trace',
] as const

type HttpMethod =(typeof HTTP_METHODS)[number]

/**
 * Every operation in an OpenAPI 3.0 `paths` object, flattened to one sequence:
 * `for (const { path, method, operation } of operations(spec.paths))`.
 * Order: paths as they appear in the document, then methods in HTTP_METHODS
 * order. Type-only imports, so this costs nothing at runtime.
 */
export function* operations(paths: PathsObject): Generator<{
    path: string
    method: HttpMethod
    operation: OperationObject
}> {
    for (const [path, item] of Object.entries(paths) as [
        string,
        PathItemObject,
    ][]) {
        if (path.startsWith('x-')) continue // a spec extension, not a path
        for (const method of HTTP_METHODS) {
            const operation = item[method]
            if (operation) yield { path, method, operation }
        }
    }
}
