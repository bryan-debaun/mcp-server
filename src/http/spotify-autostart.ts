import { config } from '../config'
import { logger } from '../logger'

/**
 * Start the Spotify adapter's polling when the server boots, if Spotify is
 * configured. Not awaited: a failure is logged and the server carries on.
 * The adapter is imported on demand, so a server without Spotify needn't load
 * it. (Its routes are in `routes/spotify.ts`; this did live beside them.)
 */
export function autoStartSpotifyAdapter(): void {
    if (!config.spotify.enabled) {
        logger.error(
            'spotify-adapter: auto-start skipped (missing SPOTIFY env)',
        )
        return
    }
    import('../adapters/spotify/spotify-adapter')
        .then(({ startSpotifyAdapter }) => {
            startSpotifyAdapter().catch((err) =>
                logger.error('spotify-adapter: auto-start failed', err),
            )
            logger.error('spotify-adapter: auto-start requested')
        })
        .catch((err) =>
            // Not fatal: the adapter may be unavailable in this runtime.
            logger.error(
                'spotify-adapter: auto-start import failed',
                (err as any)?.message ?? err,
            ),
        )
}
