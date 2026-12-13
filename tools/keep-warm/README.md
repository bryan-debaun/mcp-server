# keep-warm

A Cloudflare Worker that requests `https://bad-mcp.onrender.com/healthz?deep=1`
every 10 minutes (#119), so neither cold start reaches a visitor:

- Render's free tier spins the instance down after ~15 minutes idle;
- Supabase's free tier pauses the database after 7 days without a query.

`?deep=1` runs a real query, so one request covers both.

It runs in Bryan's personal Cloudflare account (the same one as the Astro client
sites), on the free plan: one cron trigger, ~4,300 requests a month. It has no
public URL and does not alert; alerting is the uptime monitor's job
(`.github/workflows/uptime-monitor.yml`).

## Deploy

Not part of the server's build or CI. From this folder, with Wrangler signed in
to that account:

```sh
pnpm dlx wrangler@4 deploy
```

## Check it's working

- **Cloudflare dashboard:** Workers → `bad-mcp-keep-warm` → Logs. Each run
  logs `{ status, ms, uptime_seconds, db, db_latency_ms }`.
- **The server itself:** `curl https://bad-mcp.onrender.com/healthz` and read
  `uptime_seconds`. Once the Worker has run for a while, that should be hours,
  not seconds; a value that keeps resetting means instances are still spinning
  down (or the service is redeploying).

## Costs to know

- Keeping the service up all month uses ~744 of Render's 750 free instance
  hours, so it only fits if this is the account's only free web service.
- `/healthz?deep=1` is public and runs one `SELECT 1` per call: ~4,300 a month,
  well inside Supabase's free tier.
