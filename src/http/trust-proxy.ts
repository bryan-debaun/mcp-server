import type express from 'express'
import { config } from '../config.js'

/**
 * Tell Express how many proxies to trust, so `req.ip` is the address the
 * nearest trusted proxy saw rather than whatever a client wrote into
 * X-Forwarded-For (#216). 0 trusts none: `req.ip` is the socket address.
 */
export function applyTrustProxy(app: express.Application): void {
    app.set('trust proxy', config.security.trustProxyHops)
}
