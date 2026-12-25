# The managed flagship Postgres

The flagship database (`jeffi_stores`) moves from the `flagship-postgres` pod on the core VM to an Azure Database for
PostgreSQL flexible server, `jeffi-prod-pg`, with a private address in the core's VNet only.

| Part | Where |
| --- | --- |
| The server (template, apply) | `deploy/azure/postgres/` (`apply.sh`: what-if, then a typed yes) |
| The switch every script reads | `deploy/k8s/db/target.sh`: `FLAGSHIP_DB=pod\|managed`, else the Key Vault secret `flagship-db-target`, else `pod` |
| The move | `deploy/azure/pg-managed/` (`rehearse.sh`, `switch.sh`, `back.sh`) |

## The one switch

Nothing names the managed server until `switch.sh` flips three things, and `back.sh` flips them back:

1. **The services' URLs** in Key Vault (`kv-sync.sh --azure-db`): host `jeffi-prod-pg.postgres.database.azure.com`
   instead of `flagship-postgres.jeffi.svc.cluster.local`. Platform pods read them at start; store pods get them from
   the controller when it reconciles them. `kv-sync.sh` takes the host from the target, so a later plain sync keeps it.
2. **The release scripts' target**: the vault secret `flagship-db-target` = `managed`. `lib.sh` then connects straight
   over the tailnet instead of port-forwarding to the pod; CI and a Mac follow with no change. `FLAGSHIP_DB=pod` or
   `managed` on the command line overrides it for one run.
3. **The backup**: the Secret `flagship-db-backup` (host, username, password) makes the 4-hourly CronJob dump the
   managed server instead of the pod.

## Reaching the server

The server has no public address (`publicNetworkAccess: Disabled`). Its name resolves to the private address only
through Azure DNS (168.63.129.16) inside the VNet; from anywhere else the public DNS returns a CNAME into the private
zone `jeffi-prod.private.postgres.database.azure.com` and no address.

| Client | Path | Name | Needs |
| --- | --- | --- | --- |
| Platform pods (core, Azure) | the VNet, directly | CoreDNS forwards `postgres.database.azure.com` to 168.63.129.16 (`overlays/azure/coredns-custom.yaml`) | nothing new |
| Store pods (AWS nodes) | the core's Tailscale subnet route `10.60.2.0/24` (the core masquerades) | the same CoreDNS; a replica on an AWS node reaches 168.63.129.16 over the core's route | tailnet rule below |
| Backup CronJob | runs on the core | CoreDNS | the Secret `flagship-db-backup` |
| Release scripts in GitHub Actions | tailnet as `tag:ci` with `--accept-routes` (already joined for the k8s API) | the zone's A record, read with the deploy identity's Reader role, passed as libpq `hostaddr`; TLS still checks the name | nothing new: `tag:ci` → `10.60.2.0/24:5432` is in `deploy/tailscale/azure-acl-snippet.hujson` |
| Release scripts on a Mac | the tailnet ("Use Tailscale subnets" on; GlobalProtect off, it drops the tailnet) | as CI, with `az login` | tailnet rule below |
| The console's page | the controller's own URL | as the platform pods | nothing new: it shows the managed server once the URL names it (`controller-service/src/lib/infrastructure/flagship.ts`) |

**Founder: add to the tailnet policy** (Tailscale admin → Access controls), next to the `tag:ci` rule:

```jsonc
// Store nodes (AWS) reach the managed Postgres and Azure DNS through the core's routes.
{ "action": "accept", "src": ["tag:server-prod"], "dst": ["10.60.2.0/24:5432", "168.63.129.16:53"] },
// The release scripts from an admin's Mac.
{ "action": "accept", "src": ["autogroup:admin"], "dst": ["10.60.2.0/24:5432"] },
```

**When the core is down**, store pods on AWS can't reach the flagship database (control-plane tables, sessions) until
it is back; their own databases on their nodes keep working. That is no worse than today, when the database itself is
a pod on the core, and the platform's pods live on the core anyway. A proxy in the cluster would not help: only the core
can reach the VNet. What would: a second small VM in the VNet advertising the same two routes (Tailscale fails over
between subnet routers), a later step of its own.

**TLS.** The server accepts TLS only (`require_secure_transport`). Every client checks the chain and the name:

- The roots are Microsoft's list for Azure ([Azure CA details](https://learn.microsoft.com/azure/security/fundamentals/azure-ca-details)),
  all seven, in `deploy/k8s/overlays/azure/azure-db-roots.crt` (`apply.test.mjs` checks the fingerprints). Microsoft
  advises the full root set, never intermediates or pins.
- Pods: `DB_SSL=verify` with `DB_SSL_CA` = the cluster's database CA followed by the Azure roots (ConfigMap
  `azure-db-roots`), so one value fits the pod before the switch and the managed server after it. Store pods get the
  controller's `DB_SSL_CA` when it reconciles them: reconcile them once after the release that ships this.
- Scripts: `sslmode=verify-full` with that file as `sslrootcert`. The certificate names
  `jeffi-prod-pg.postgres.database.azure.com`, never the private zone's name, so every client connects by that name.

## Roles without superuser

The server's admin (`jeffiadmin`, as on the pod) is a member of `azure_pg_admin` with `LOGIN NOSUPERUSER INHERIT
CREATEDB CREATEROLE`; only Microsoft's `azuresu` is a superuser
([access management](https://learn.microsoft.com/azure/postgresql/security/security-access-control),
[users](https://learn.microsoft.com/azure/postgresql/security/security-manage-database-users)).

| Statement | Where | On the managed server | Replacement |
| --- | --- | --- | --- |
| `SET log_statement = 'none'`, `SET log_min_error_statement = 'panic'` | `lib.sh role_password` (pg-rotate, 15-app-roles, pg-init) | refused: superuser only | the password is sent as a SCRAM-SHA-256 verifier made on the client, so it never reaches the server; the SETs run only as superuser (the pod). The ALTER ROLE runs inside a DO block, which `log_statement = ddl` does not log, so the verifier stays out of the log unless the statement fails |
| `ALTER ROLE jeffi_app … NOSUPERUSER NOREPLICATION NOBYPASSRLS`, the same for `jeffi_scenario_reader` | `app-roles.sql` | refused: only a superuser may name those attributes | named only when the caller is superuser; a check after fails if either role holds one |
| `ALTER SYSTEM SET log_connections …`, `pg_reload_conf()`, pg_hba.conf and the server certificate | `pg-harden.sh` | refused, and Azure owns pg_hba and TLS | server parameters in `server.bicep` (`require_secure_transport`, `log_statement = ddl`, Azure's default connection logging); `pg-harden.sh` refuses a managed target |
| `CREATE ROLE app_user`, `ALTER DATABASE … OWNER`, `GRANT ALL ON SCHEMA public`, `CREATE EXTENSION …` | `pg-init.sh` | the server starts empty and gets roles, database and extensions from the move | `pg-init.sh` refuses a managed target; `pg-managed/` creates them |
| `CREATE EXTENSION pg_trgm, uuid-ossp, unaccent, vector` | `database/extensions.sql`, the dump | only allow-listed extensions, created by the admin | `azure.extensions` in `server.bicep`; the move creates them before the restore and leaves them out of it |
| `ALTER … OWNER TO app_user`, `ALTER DEFAULT PRIVILEGES FOR ROLE app_user`, `CREATE DATABASE … OWNER app_user`, grants on other roles' tables | the restore, `05-table-owner.sh`, `app-roles.sql` | PostgreSQL 16 lets a non-superuser do these only for roles it may SET ROLE to or inherits | the move grants every restored role to the admin `WITH INHERIT TRUE, SET TRUE` (it created them, so it holds ADMIN OPTION) |
| `db_login_sessions()` reading other sessions in `pg_stat_activity` | `app-roles.sql` (SECURITY DEFINER, owned by the admin) | other roles' addresses and start times are hidden without their privileges | the same memberships; `rehearse.sh` checks them and `pg_read_all_stats` |
| login and superuser checks in the controller's login watch | `controller-service/src/lib/infrastructure/db-logins.ts` | every client arrives from the core's address; `azuresu` and `replication` log in | on the managed server the release scripts name themselves (`application_name=jeffi-release`) and Microsoft's roles are expected |

Triggers need nothing: their functions run as the caller, and the restore keeps every owner. The only `SECURITY
DEFINER` function is `db_login_sessions`. The roles restored from the pod (`pg_dumpall --roles-only
--no-role-passwords`, filtered as Microsoft's [dump and restore guide](https://learn.microsoft.com/azure/postgresql/migrate/how-to-migrate-using-dump-and-restore)
says) keep their passwords: the move copies each role's SCRAM verifier, so no service secret changes.

## The move

`deploy/azure/pg-managed/` holds three scripts, run by hand from a Mac on the tailnet with `az login` and
`~/.kube/jeffi-azure.yaml` (`AZ_KUBECONFIG` names another). Each is a dry run unless given `--apply`: it reads and says
what it would do. `--list` names the steps, `--from <step>` resumes the last `--apply` run (its id is in
`~/Documents/db-backups/pg-managed-<script>.current`, or `PGM_RUN=<id>`), `--step <step>` repeats one step. A run keeps
its log, state and results in `~/Documents/db-backups/pg-managed-<script>-<id>/` (mode 0700). A step that changes
something live asks for its own word, typed (`freeze`, `point`, `thaw`, `back`, `lose-writes`); there is no `--yes`.

| Script | Steps | What it changes |
| --- | --- | --- |
| `rehearse.sh` | preflight, pod, copy, cleanup, client, reach | only `jeffi_rehearsal` on the managed server, dropped at cleanup (`KEEP=1` keeps it, scrubbed by `deploy/azure/rehearsal/safe-mode.sql`); live stays untouched |
| `switch.sh` | preflight, pod, freeze, read-only, copy, point, thaw, smoke, finish | the move itself (the runbook below) |
| `back.sh` | status, pod, freeze, writable, copy-back, point-back, thaw, smoke, finish | the way back |

**The copy pod.** No database traffic crosses the Mac. A bare pod `pg-managed-copy` in `jeffi` on the core (the pod's
own image, `pgvector/pgvector:pg16`, so the client matches the server) reaches the pod by its Service with the
cluster's database CA and the managed server by its name with Azure's roots, both with `sslmode=verify-full`. It gets
the scripts in `pg-managed/pod/` and a 0600 pgpass over stdin (Key Vault's passwords, never in argv, the environment or
a log) and runs `pod/run.sh` detached: a lost connection loses nothing, and a re-run of the step follows the copy
again. For a rehearsal from a backup, an init container signs in as `pg-backup`, the backup CronJob's identity, and
downloads the newest dump (`BACKUP_BLOB` names another). The pod ends after six hours or at the script's last step;
deleting it deletes the dump and the passwords. The console's login watch shows its sessions
(`application_name=pg-managed-copy`): expected while a move runs. Only `jeffi_stores` moves; the pod step lists any
other database on the pod, which then stays there.

`run.sh` times each stage into `times.txt`:

1. **fetch**: `pg_dump -Fc` of the source (or the downloaded backup) and `pg_dumpall --roles-only --no-role-passwords`.
2. **count**: the rows of every table and the value of every sequence, read from the dump itself (`dump-counts.pl`).
3. **roles**: `roles-filter.pl` keeps what an admin without superuser may run (what Microsoft's guide filters out, and
   the admin's own memberships). Each role's SCRAM verifier is copied from the source's `pg_authid` inside a DO block,
   so the services keep their passwords and the verifier stays out of the DDL log. Every role is granted to the admin
   `WITH INHERIT TRUE, SET TRUE`.
4. **database**: created like the source (owner, encoding, locale) with its grants and settings; the extensions
   first, at the source's version where the server offers it, else at the server's.
5. **restore**: `pg_restore -j 4`, the extensions left out; errors are counted here and judged at compare.
6. **analyze**: `vacuumdb --analyze-only`.
7. **compare**: the restored database counted again (`counts.sql`), a catalog fingerprint of both sides
   (`fingerprint.sql`), the roles, a login as `app_user` and `jeffi_app`, the 4-hourly backup's `pg_dumpall
   --globals-only` as the target's admin and, in a rehearsal, a full `pg_dump` of the copy.

**The verdict** (`compare.py`) fails on any row count or sequence value that differs from the dump (`data`), any
schema object that differs (`database`, `dbsetting`, `schema`, `rel`, `column`, `constraint`, `index`, `sequence`,
`view`, `function`, `trigger`, `type`, `policy`, `defacl`, `comment`, `largeobjects`, `role`, `member`), any pg_restore
error (`restore`), a failed login (`login`) and a backup dump that fails as the target's admin (`globals`, `dump`). It
warns on another extension version (`extension`), roles losing `SUPERUSER`, `REPLICATION` or `BYPASSRLS`, login roles
whose password is not SCRAM, settings the server refused and logins the console will report. `COMPARE_ALLOW=<kind>[,<kind>]` turns a kind's failures into warnings once a rehearsal
has shown them harmless. The switch points nothing at the managed server unless its copy's verdict is PASSED.

**Marks.** A database the move creates carries the comment `pg-managed: <mark> <run>`, and a copy replaces only a
database with its own mark: `rehearsal` (`jeffi_rehearsal`), `restoring` (`jeffi_stores` on the managed server while
the switch copies), `live` (from the point step on, never replaced), `back` (the copy back on the pod) and `abandoned`
(the managed `jeffi_stores` after going back, renamed `jeffi_stores_abandoned_<run>` and kept).

| Variable | Default | For |
| --- | --- | --- |
| `REHEARSE_SOURCE` | `backup` | `live`: rehearse from a `pg_dump` of the pod (read only) instead of the newest backup |
| `KEEP` | `0` | rehearse.sh: keep `jeffi_rehearsal`, scrubbed |
| `BACKUP_BLOB` | the newest | the backup a rehearsal restores |
| `JOBS` | `4` | pg_restore and vacuumdb workers |
| `COPY_TIMEOUT_MIN` | `90` | how long a step follows the copy |
| `FORCE_COPY` | `0` | copy again although this run's copy finished |
| `COMPARE_ALLOW` | none | kinds whose failures only warn |
| `GATE_WAIT`, `TERMINATE` | `120`, `0` | seconds for sessions to leave the read-only pod; `1` ends those still there |
| `MAX_REHEARSAL_DAYS` | `7` | how old the passed rehearsal `switch.sh` asks for may be |
| `CI_OK`, `MISSED_OK` | `0` | switch preflight: a CI run checked by hand; a secret `kv-sync.sh` misses that holds no database URL |
| `SWITCH_RUN`, `LOSE_WRITES` | the last, `0` | back.sh: which switch; going back without the managed server's writes |
| `SMOKE_SHA` | each image's tag | the commit `smoke.sh` checks when an image has no `local-<sha>` tag |

### Dump and restore, not replication

The flagship database is about 165 MB as a dump and 863 MB restored (376 tables); on the core in November the dump
took 31 s and the restore 322 s. The switch therefore stops writes for about 15 minutes (12 to 18): writers stopped and
the read-only gate (2), dump and count (1), restore and analyze (5 to 8 on the managed server's 64 GiB disk: 240 IOPS
provisioned, bursting to 3,500, [storage](https://learn.microsoft.com/azure/postgresql/compute-storage/concepts-storage#differences-between-premium-ssd-and-premium-ssd-v2)),
compare (1 to 2), point (1), thaw (3 to 5). The rehearsal measures it on the real server (`times.txt`, `done.txt`).

Logical replication would cut that to about 5 minutes, once, at a price: the pod needs `wal_level = logical` (a
restart, a short outage of its own) and a publication; the managed server, as subscriber, has to dial the pod, a
ClusterIP Service inside the cluster, so the pod's Postgres would be exposed on the core's VNet address; sequences, DDL
and large objects don't replicate, so the cutover still stops writes to set the sequences and must not cross a
release; and a stalled subscriber makes the pod keep WAL until its disk fills
([logical replication](https://learn.microsoft.com/azure/postgresql/configure-maintain/concepts-logical)). For ten
minutes, once, at a quiet hour, dump and restore is the better trade: nothing on the pod changes before the switch,
and the copy is checked row by row before anything points at it.

### Going back

The pod and its disk stay as the switch left them, read-only, until the retire step (Afterwards).

- **Before thaw** (no writer has used the managed server): lossless and quick. `back.sh` points Key Vault back, makes
  the pod writable, sets the services' passwords there from Key Vault and thaws under the switch's own freeze.
- **After thaw**: a second freeze of about 15 minutes. The managed data is copied back into `jeffi_stores_back` on the
  pod, compared, and swapped in (`jeffi_stores` kept as `jeffi_stores_presw_<switch run>`); then the same steps. This
  loses nothing for as long as the pod exists. The roles stay as the pod has them (`ROLES=keep`): a role created on
  the managed server since the switch has to be created on the pod first, and the compare names it. `LOSE_WRITES=1`
  (typed `lose-writes`) skips the copy and goes back to the data of the switch; what was written since stays in the
  abandoned managed copy.
