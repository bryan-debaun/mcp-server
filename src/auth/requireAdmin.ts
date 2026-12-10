import { NextFunction, Request, Response } from 'express'
import { config } from '../config.js'
import { prisma } from '../db/index.js'
import { serviceRoleBypassTotal } from '../http/metrics-route.js'
import { logger } from '../logger.js'

/**
 * Compare IPs in one form. Node reports an IPv4 client as either `127.0.0.1`
 * or the IPv4-mapped IPv6 `::ffff:127.0.0.1`, depending on how the listening
 * socket was bound, so an allowlist written in one form must match the other.
 */
export function normalizeIp(ip: string): string {
    return ip.trim().replace(/^::ffff:(?=\d{1,3}(?:\.\d{1,3}){3}$)/i, '')
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
    const user = (req as any).user

    // If the request was authenticated using the service role (jwtMiddleware marks it with user.service=true),
    // perform hardened checks: require BOTH internal header key and IP to be allowlisted (Option A).
    if (user && user.service) {
        const internalKey = config.security.internalAdminKey
        const allowlist = config.security.adminIpAllowlist
        // req.ip only: the raw X-Forwarded-For header is client-controlled.
        // Express derives req.ip from it only as far as `trust proxy` allows (#216).
        const clientIp = req.ip ?? ''

        const headerOk = internalKey
            ? req.headers['x-internal-key'] === internalKey
            : false
        const ipOk =
            allowlist.length > 0
                ? allowlist.map(normalizeIp).includes(normalizeIp(clientIp))
                : false

        if (!(headerOk && ipOk)) {
            logger.warn(
                'Service role access denied: missing internal header or IP not allowlisted',
                { ip: clientIp },
            )
            return res.status(403).json({ error: 'forbidden' })
        }

        // Audit and metrics for service role bypass
        try {
            if (
                prisma &&
                prisma.auditLog &&
                typeof prisma.auditLog.create === 'function'
            ) {
                prisma.auditLog
                    .create({
                        data: {
                            action: 'service-role-bypass',
                            metadata: {
                                ip: clientIp,
                                path: req.path,
                                method: req.method,
                            },
                        },
                    })
                    .catch(() => {
                        /* noop */
                    })
            }
        } catch (e) {
            logger.error('failed to write audit log for service-role-bypass', e)
        }

        try {
            serviceRoleBypassTotal.inc()
        } catch {
            /* noop */
        }

        return next()
    }

    if (!user || user.role !== 'admin') {
        return res.status(403).json({ error: 'forbidden' })
    }

    return next()
}
