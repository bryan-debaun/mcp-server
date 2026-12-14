-- Music (#279): albums are a work kind, artists a creator role.
--
-- On its own because Postgres won't use an enum value added in the same
-- transaction, and the next migration's CHECK and default use both.
ALTER TYPE "WorkKind" ADD VALUE 'ALBUM';
ALTER TYPE "CreatorRoleType" ADD VALUE 'ARTIST';
