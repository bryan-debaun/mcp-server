# Row-Level Security (RLS)

Every application table has the same posture, set by
`20260801120000_enforce_rls` (ORR gap #7):

- RLS **enabled and forced**, so pointing the app back at an owner role
  doesn't silently reopen a table;
- `<Table>_read`: reads are open (the catalog is public, and reads are the
  hot path);
- `<Table>_admin_write`: inserts, updates and deletes need
  `request.jwt.claims.role = 'admin'`, which `src/db/with-request-claims.ts`
  sets per request.

The application connects as `mcp_app`, a non-owner role without `BYPASSRLS`.
The cutover is in [runbooks/rls-cutover.md](runbooks/rls-cutover.md).

## A new table

End the migration that creates it with one line (#231):

```sql
SELECT apply_standard_rls('"Work"');
```

`apply_standard_rls(regclass)` (migration `20261212120000_standard_rls_helper`)
enables and forces RLS and (re)creates both policies. It is idempotent, and
only the owner can run it, which is who runs migrations.

`test/integration/rls-enforcement.test.ts` (the db-integration job) fails if
any table lacks forced RLS or has anything other than exactly those two
policies, so a migration that forgets the line doesn't merge.

## A table that needs different rules

Not supported by design today: the guard expects the standard pair
everywhere. If a table ever needs owner-based rows, change the guard in the
same PR and say why in the migration, with the issue that decided it.

## Running the RLS tests locally

Against a throwaway Postgres (never the real database):

```bash
docker run -d --rm --name rls -e POSTGRES_DB=mcp_test \
  -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=postgres -p 55432:5432 postgres:15
export DATABASE_URL=postgresql://postgres:postgres@localhost:55432/mcp_test
pnpm exec prisma migrate deploy
RUN_DB_INTEGRATION=true pnpm exec vitest run test/integration/rls-enforcement.test.ts
docker stop rls
```
