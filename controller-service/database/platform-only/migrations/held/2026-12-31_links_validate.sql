-- Checks the old rows of every link the 2026-12-31_links_* files added NOT VALID. HELD, nothing loads this folder: move it
-- one folder up in the release after theirs, with links_orphans.sql, which runs before it. A link that still has rows without a parent stays as it is, named in a
-- WARNING here and in the structure step of each release. Reads and writes go on meanwhile. Safe to run twice.
SET lock_timeout = '3s';
DO $$
DECLARE l record;
BEGIN
  FOR l IN SELECT conrelid::regclass AS child, conname FROM pg_constraint
            WHERE contype = 'f' AND NOT convalidated AND connamespace = 'public'::regnamespace ORDER BY conrelid::regclass::text, conname LOOP
    BEGIN
      EXECUTE format('ALTER TABLE %s VALIDATE CONSTRAINT %I', l.child, l.conname);
    EXCEPTION WHEN foreign_key_violation THEN
      RAISE WARNING '% on %: rows without a parent, not validated', l.conname, l.child;
    END;
  END LOOP;
END $$;
RESET lock_timeout;
