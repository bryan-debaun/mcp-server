// Keep-warm for bad-mcp (#119): a Cloudflare Worker cron that requests
// /healthz?deep=1 every 10 minutes. That one request holds off both cold
// starts: Render's free tier spinning the instance down after ~15 minutes
// idle, and Supabase pausing the database after 7 days without a query.
//
// It replaces GitHub's scheduler, which was asked for every 10 minutes and
// delivered every 50-211 (see .github/workflows/uptime-monitor.yml).
//
// It only pings and logs. Alerting stays with the uptime monitor: two
// alerters means two sets of false positives.

const TARGET = 'https://bad-mcp.onrender.com/healthz?deep=1'

/** A cold boot has been measured at over 150s; past this, give up until the next run. */
const TIMEOUT_MS = 180_000

export default {
    async scheduled() {
        const started = Date.now()
        try {
            const res = await fetch(TARGET, {
                headers: { 'User-Agent': 'bad-mcp-keep-warm' },
                signal: AbortSignal.timeout(TIMEOUT_MS),
            })
            const body = await res.json().catch(() => null)
            console.log(
                JSON.stringify({
                    status: res.status,
                    ms: Date.now() - started,
                    uptime_seconds: body?.uptime_seconds ?? null,
                    db: body?.db ?? null,
                    db_latency_ms: body?.db_latency_ms ?? null,
                }),
            )
        } catch (err) {
            console.log(
                JSON.stringify({
                    error: String(err),
                    ms: Date.now() - started,
                }),
            )
        }
    },
}
