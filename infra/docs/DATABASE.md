# Database files

There is no root `database/` folder. Every table belongs to a service and its SQL sits in that service's own
`database/` folder (`infra/docs/DATABASE_OWNERSHIP.md` says which, and why):

```
<service>/database/
  extensions.sql         the extensions its SQL needs, loaded before any table (IF NOT EXISTS: repeats are harmless)
  tables/<topic>.sql     CREATE TABLE / CREATE SEQUENCE
  constraints.sql        primary keys, UNIQUE, CHECK, column defaults
  foreign-keys.sql       foreign keys (loaded last, once every key they point at exists)
  indexes.sql
  functions.sql, triggers.sql
  seeds/                 row data (local dev); seeds/tenant/: reference rows every new store DB starts with
  migrations/            one-off destructive or data changes (see its README.md)
  platform-only/         tables only the platform uses (flagship DB only, never a store tenant's), same layout
  control-plane/         controller-service only: the control-plane set, same layout
  legacy/                the retired per-service databases' schema; nothing loads it
```

`infra/scripts/db-files.mjs` is the manifest: it finds every `database/` folder and prints the files in load order
(each folder's extensions.sql, all tables, functions, triggers, indexes, constraints, foreign keys). The release scripts
(`infra/deploy/schema-diff.sh`, `infra/deploy/run-migrations.sh`, `infra/deploy/k8s/db/`) and the controller's tenant fan-out
(`controller-service/src/lib/db-files.ts`, the same discovery) read the files through it, so a new file in the
right folder is picked up without listing it anywhere.

```
node infra/scripts/db-files.mjs                    # platform set: the flagship DB (every database/ plus each platform-only/)
node infra/scripts/db-files.mjs tenant             # tenant set: a store tenant's own DB (no platform-only/, no control-plane/)
node infra/scripts/db-files.mjs control-plane      # the control-plane tables (flagship only)
node infra/scripts/db-files.mjs migrations [tenant]   # sorted by basename; tenant leaves out platform-only/migrations
node infra/scripts/db-files.mjs seeds [owner]
node infra/scripts/db-files.mjs tenant-seeds       # seeds/tenant/: provisioning loads them into a new store DB after the schema
```

**Which set a table belongs in.** A table goes in `tables/` when a store service reads or writes it through the
tenant pool (`query` in `infra/shared/store-core`, `@jeffi/tenancy`'s tenant pool) while serving a store: it then exists
in the flagship and in every store tenant's database. A table only the platform uses, or that store code reaches
only through `controlPlanePool()` / the flagship pool (the messaging send log, short links, bulk jobs, platform
invoices, the AI gateway cache, …), goes in `platform-only/`. A tenant-set table may not reference a platform-only
or control-plane table, and a tenant-set migration may not touch one (`controller-service/tests/lib/tenant-migrations-schema-files.test.ts`);
a data fix for a platform-only table goes in `<service>/database/platform-only/migrations/`.

A file in a root `database/` folder is never loaded; the conventions check (`[db-root]`) refuses one.

## Does a database match the files

A release adds what is missing and leaves alone what exists: a changed column, key or index needs a migration too, and a
foreign key or trigger needs `infra/deploy/k8s/db/manual.sql` or a migration, a changed function a line in
`infra/deploy/k8s/db/functions.mjs`. What was forgotten is named, one
line per difference, grouped by service:

```
node infra/scripts/db-structure.mjs compare platform <url or file> <url of an empty database>      # the flagship
node infra/scripts/db-structure.mjs compare tenant <url or file> <url of an empty database>        # a store's own database
```

It reads catalogs only, so a restored `pg_dump --schema-only` will do; `read <url>` writes that structure to a file, and
`--links` prints the missing foreign keys as migration statements. The empty database gets our files and must be of the same
major version. Every release ends with this comparison (`16-structure.sh`, warnings only), and so does `upgrade-check.sh` on
a pull request: a line there is a change in the files that no step brings to a database that exists.

A foreign key for a table with rows comes in two releases: `NOT VALID` first (new rows only, a short lock), then `VALIDATE`,
which reads the old rows. The `2026-12-31_links_*` migrations bring the main database the ones it never got. A
`migrations/held/` folder is not loaded; moving a file one folder up puts it in the next release. Waiting there:
`links_held_paid_things`, `links_orphans` and then `links_validate`, all three for the release after the links. A release
changes the database before the apps, so a link that relies on new code comes one release after that code: the first of the
three needs invoice edits that keep their order lines (`document-service/src/lib/saved-lines.ts`).
