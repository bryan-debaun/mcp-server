-- One line of RLS per new table (#231).
--
-- `20260801120000_enforce_rls` gave every table the same posture, in a loop
-- that ran once: a table created after it gets nothing unless its migration
-- repeats the block. This puts that block in a function, so a migration that
-- creates a table ends with
--
--     SELECT apply_standard_rls('"Work"');
--
-- and `test/integration/rls-enforcement.test.ts` fails if one doesn't.
--
-- The posture, as `enforce_rls` explains it:
--   * RLS enabled AND forced, so pointing the app back at an owner role
--     doesn't silently reopen the table;
--   * `<table>_read`: reads are open (the catalog is public);
--   * `<table>_admin_write`: writes need the admin claim that
--     `src/db/with-request-claims.ts` sets per request.

CREATE OR REPLACE FUNCTION apply_standard_rls(target regclass)
RETURNS void
LANGUAGE plpgsql
AS $fn$
DECLARE
    -- The bare table name, for the policy names: `target::text` is quoted.
    t text := (SELECT relname FROM pg_class WHERE oid = target);
BEGIN
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', target);
    EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', target);

    EXECUTE format('DROP POLICY IF EXISTS %I ON %s', t || '_read', target);
    EXECUTE format(
        'CREATE POLICY %I ON %s FOR SELECT USING (true)', t || '_read', target);

    EXECUTE format('DROP POLICY IF EXISTS %I ON %s', t || '_admin_write', target);
    EXECUTE format($p$
        CREATE POLICY %I ON %s FOR ALL
        USING (current_setting('request.jwt.claims.role', true) = 'admin')
        WITH CHECK (current_setting('request.jwt.claims.role', true) = 'admin')
    $p$, t || '_admin_write', target);
END
$fn$;

-- Migrations run it as the owner. The application role has no business
-- calling it (and couldn't alter the tables anyway).
REVOKE ALL ON FUNCTION apply_standard_rls(regclass) FROM PUBLIC;

-- Re-apply to every existing table through the function: idempotent, and it
-- proves the function against the whole schema rather than a new table only.
DO $$
DECLARE
    t regclass;
BEGIN
    FOR t IN
        SELECT c.oid::regclass
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relkind = 'r'
          AND c.relname NOT LIKE '\_%'
    LOOP
        PERFORM apply_standard_rls(t);
    END LOOP;
END $$;
