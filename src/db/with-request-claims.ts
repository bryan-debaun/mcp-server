import { logger } from '../logger'
import { getDbContext, IDENTITY_REQUIRED_OPERATIONS } from './request-context'

/**
 * Wrap a PrismaClient so identity-carrying operations announce who is acting.
 *
 * RLS policies here are written against `current_setting('request.jwt.claims.*')`.
 * Those settings are session/transaction state, and this app has neither a
 * session per user nor a connection per user — one pooled connection serves
 * everybody. So the claims have to be established inside a transaction that also
 * contains the statement they apply to. That is what this does.
 *
 * `set_config(..., is_local => true)` scopes the setting to the surrounding
 * transaction, so it cannot bleed into whatever the pooler hands that connection
 * to next. That property is load-bearing: with Supabase's transaction pooler,
 * anything session-scoped would leak across unrelated requests.
 *
 * Reads are not wrapped. See `IDENTITY_REQUIRED_OPERATIONS` for why.
 */
/**
 * Announce the current request's identity inside an open transaction, for the
 * RLS policies. `is_local => true` scopes it to that transaction.
 */
export async function setRequestClaims(tx: any): Promise<void> {
    const ctx = getDbContext()
    await tx.$executeRawUnsafe(
        `SELECT set_config('request.jwt.claims.role',  $1, true),
                set_config('request.jwt.claims.email', $2, true),
                set_config('request.jwt.claims.sub',   $3, true)`,
        ctx?.role ?? '',
        ctx?.email ?? '',
        ctx?.sub ?? '',
    )
}

/**
 * Run several writes as one transaction, with the request's claims set first.
 *
 * The wrapped client below gives each write its own transaction, so writes
 * made through it can't be grouped: an outer `$transaction` would not contain
 * them. A repository that must write several tables atomically (ADR 0011: a
 * work, its library entry and its review) uses this instead. The `tx` it
 * receives is the unwrapped client's, so its writes stay inside.
 */
export function writeTransaction(base: any) {
    return <T>(fn: (tx: any) => Promise<T>): Promise<T> =>
        base.$transaction(async (tx: any) => {
            if (!getDbContext()) {
                logger.warn(
                    'db: transaction with no request context; RLS will refuse its writes',
                )
            }
            await setRequestClaims(tx)
            return fn(tx)
        })
}

export function withRequestClaims(base: any): any {
    if (typeof base?.$extends !== 'function') return base

    return base.$extends({
        query: {
            async $allOperations({ model, operation, args, query }: any) {
                if (!model || !IDENTITY_REQUIRED_OPERATIONS.has(operation)) {
                    return query(args)
                }

                const ctx = getDbContext()
                if (!ctx) {
                    // No context at all means nobody established identity for
                    // this call path. The write will be refused by policy; say
                    // so plainly, because the alternative is someone staring at
                    // "violates row-level security" with no idea why.
                    logger.warn(
                        'db: write attempted with no request context; RLS will refuse it',
                        { model, operation },
                    )
                }

                return base.$transaction(async (tx: any) => {
                    await setRequestClaims(tx)
                    // Prisma exposes the model under its camelCase accessor.
                    const accessor =
                        model.charAt(0).toLowerCase() + model.slice(1)
                    return tx[accessor][operation](args)
                })
            },
        },
    })
}
