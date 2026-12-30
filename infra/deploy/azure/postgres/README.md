# The managed flagship Postgres

The flagship database (`jeffi_stores`) moves from the `flagship-postgres` pod on the core VM to an Azure Database for
PostgreSQL flexible server, `jeffi-prod-pg`, with a private address in the core's VNet only.

| Part | Where |
| --- | --- |
| The server (template, apply) | `infra/deploy/azure/postgres/` (`apply.sh`: whether the region offers the size, what-if, then a typed yes) |
| The switch every script reads | `infra/deploy/k8s/db/target.sh`: `FLAGSHIP_DB=pod\|managed`, else the Key Vault secret `flagship-db-target`, else `pod` |
| The move | `infra/deploy/azure/pg-managed/` (`rehearse.sh`, `switch.sh`, `back.sh`) |
| Alerts | `infra/deploy/azure/postgres/alerts.bicep`, made by `apply.sh` once `PG_ALERT_EMAILS` names who gets them |
| A server abroad for a while | `apply.sh` with `PG_LOCATION` (`region-net.bicep`), `route.sh`, `retire.sh`: [Another region now](#another-region-now-central-india-later) |
| The core's size afterwards | `infra/deploy/azure/core-resize.sh`: [The 16 GB core](#the-16-gb-core) |
| Who does what, and when | [Runbook](#runbook), then [Afterwards](#afterwards) |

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
| Release scripts in GitHub Actions | tailnet as `tag:ci` with `--accept-routes` (already joined for the k8s API) | the zone's A record, read with the deploy identity's Reader role, passed as libpq `hostaddr`; TLS still checks the name | nothing new: `tag:ci` → `10.60.2.0/24:5432` is in `infra/deploy/tailscale/azure-acl-snippet.hujson` |
| Release scripts on a Mac | the tailnet ("Use Tailscale subnets" on; GlobalProtect off, it drops the tailnet) | as CI, with `az login` | tailnet rule below |
| The console's page | the controller's own URL | as the platform pods | nothing new: it shows the managed server once the URL names it (`controller-service/src/lib/infrastructure/flagship.ts`) |

**Founder: add to the tailnet policy** (Tailscale admin → Access controls), next to the `tag:ci` rule:

```jsonc
// Store nodes (AWS) reach the managed Postgres and Azure DNS through the core's routes.
{ "action": "accept", "src": ["tag:server-prod"], "dst": ["10.60.2.0/24:5432", "168.63.129.16:53"] },
// The release scripts from the owner's or an admin's Mac (autogroup:admin leaves the tailnet owner out).
{ "action": "accept", "src": ["autogroup:owner", "autogroup:admin"], "dst": ["10.60.2.0/24:5432"] },
```

Check too that the `tag:ci` rule has `10.60.2.0/24:5432` (as in `infra/deploy/tailscale/azure-acl-snippet.hujson`): the
releases after the switch reach the server through it.

**When the core is down**, store pods on AWS can't reach the flagship database (control-plane tables, sessions) until
it is back; their own databases on their nodes keep working. That is no worse than today, when the database itself is
a pod on the core, and the platform's pods live on the core anyway. A proxy in the cluster would not help: only the core
can reach the VNet. What would: a second small VM in the VNet advertising the same two routes (Tailscale fails over
between subnet routers), a later step of its own.

**TLS.** The server accepts TLS only (`require_secure_transport`). Every client checks the chain and the name:

- The roots are Microsoft's list for Azure ([Azure CA details](https://learn.microsoft.com/azure/security/fundamentals/azure-ca-details)),
  all seven, in `infra/deploy/k8s/overlays/azure/azure-db-roots.crt` (`apply.test.mjs` checks the fingerprints). Microsoft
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
| `CREATE EXTENSION pg_trgm, uuid-ossp, unaccent, vector` | `admin-service/database/extensions.sql`, the dump | only allow-listed extensions, created by the admin | `azure.extensions` in `server.bicep`; the move creates them before the restore and leaves them out of it |
| `ALTER … OWNER TO app_user`, `ALTER DEFAULT PRIVILEGES FOR ROLE app_user`, `CREATE DATABASE … OWNER app_user`, grants on other roles' tables | the restore, `05-table-owner.sh`, `app-roles.sql` | PostgreSQL 16 lets a non-superuser do these only for roles it may SET ROLE to or inherits | the move grants every restored role to the admin `WITH INHERIT TRUE, SET TRUE` (it created them, so it holds ADMIN OPTION) |
| `db_login_sessions()` reading other sessions in `pg_stat_activity` | `app-roles.sql` (SECURITY DEFINER, owned by the admin) | other roles' addresses and start times are hidden without their privileges | the same memberships; `rehearse.sh` checks them and `pg_read_all_stats` |
| login and superuser checks in the controller's login watch | `controller-service/src/lib/infrastructure/db-logins.ts` | every client arrives from the core's address; `azuresu` and `replication` log in | on the managed server the release scripts name themselves (`application_name=jeffi-release`) and Microsoft's roles are expected |

Triggers need nothing: their functions run as the caller, and the restore keeps every owner. The only `SECURITY
DEFINER` function is `db_login_sessions`. The roles restored from the pod (`pg_dumpall --roles-only
--no-role-passwords`, filtered as Microsoft's [dump and restore guide](https://learn.microsoft.com/azure/postgresql/migrate/how-to-migrate-using-dump-and-restore)
says) keep their passwords: the move copies each role's SCRAM verifier, so no service secret changes.

## The move

`infra/deploy/azure/pg-managed/` holds three scripts, run by hand from a Mac on the tailnet with `az login` and
`~/.kube/jeffi-azure.yaml` (`AZ_KUBECONFIG` names another). Each is a dry run unless given `--apply`: it reads and says
what it would do. `--list` names the steps, `--from <step>` resumes the last `--apply` run (its id is in
`~/Documents/db-backups/pg-managed-<script>.current`, or `PGM_RUN=<id>`), `--step <step>` repeats one step. A run keeps
its log, state and results in `~/Documents/db-backups/pg-managed-<script>-<id>/` (mode 0700). A step that changes
something live asks for its own word, typed (`freeze`, `point`, `thaw`, `back`, `lose-writes`); there is no `--yes`.

| Script | Steps | What it changes |
| --- | --- | --- |
| `rehearse.sh` | preflight, pod, copy, cleanup, client, reach | only `jeffi_rehearsal` on the managed server, dropped at cleanup (`KEEP=1` keeps it, scrubbed by `infra/deploy/azure/rehearsal/safe-mode.sql`); live stays untouched |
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
error (`restore`), a failed login (`login`) and a backup dump that fails as the target's admin (`globals`, `dump`). Two
things a restore changes by itself count as equal: an expression PostgreSQL rewords when it parses it again
(`ARRAY['a'::character varying]::text[]` comes back as `ARRAY['a'::character varying::text]`), compared without those
casts and the parentheses they leave, and an ACL the source spelled out as its default, which comes back NULL, compared
as `acldefault`. It warns on another extension version (`extension`), roles losing `SUPERUSER`, `REPLICATION` or `BYPASSRLS`, login roles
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

## Runbook

**Who.** The founder decides (the table below) and adds the tailnet rules ([Reaching the server](#reaching-the-server)).
The operator runs every script from a Mac on the tailnet, with `az login` (Contributor on `jeffi-prod-cin`, Key Vault
Secrets Officer on `jeffi-prod-kv`), `~/.kube/jeffi-azure.yaml` and `gh` signed in: the founder, or a session the
founder tells to. Each live change waits for its typed word.

| When | Step | Who | Takes | Shoppers |
| --- | --- | --- | --- | --- |
| first | the founder's yes on the price: about $192 a month with storage, against about $72 planned in November for B2s, which Central India doesn't offer ([Size](#size-what-azure-offers-not-what-validate-says)); then the other decisions below | founder | | |
| first | Microsoft's answer to region access request 2612250030000624 (Central India, filed 25 Dec 12:08, in review; November's 2611260030001583 asked for zonal access, was declined and is closed). The API already lists `Standard_D2ds_v5` with no restriction, so after the price yes the create may go first: a refused one leaves nothing | main session | Microsoft's pace | |
| a week before | `PG_ALERT_EMAILS=... bash infra/deploy/azure/postgres/apply.sh`, the what-if read, then again with `--apply` (typed `yes`) | operator | 10 min, then 10 to 20 for Azure | nothing |
| a week before | the release that ships this folder (`azure-db-roots`, the pods' `DB_SSL_CA`), then the stores reconciled once | operator | a release | nothing |
| a week before | the tailnet rules | founder | 5 min | nothing |
| days before | `rehearse.sh`, then `rehearse.sh --apply`; the day before, `REHEARSE_SOURCE=live` again if a release landed since the newest backup | operator | 20 to 30 min | nothing |
| T - 30 min | `switch.sh` (dry): every gate passes, no CI run, nobody merging | operator | 5 min | nothing |
| T | `switch.sh --apply`: preflight, pod | operator | 3 min | nothing |
| T + 3 | freeze (`freeze`), read-only | operator | 2 to 4 min | every shop down until thaw |
| T + 6 | copy: dump, restore, analyze, compare | the copy pod | 8 to 12 min | |
| T + 18 | point (`point`) | operator | 1 min | |
| T + 19 | the checks below, then thaw (`thaw`) | operator | 3 to 5 min | shops back |
| T + 24 | smoke, finish (the backup job runs on) | operator | 5 to 15 min | nothing |
| the next day | alerts quiet, the console's login watch, Coroot's error rates, one 4-hourly backup of the managed server | operator | | |
| 7 to 14 days on | retire the pod ([Afterwards](#afterwards)), the earliest once its conditions hold | operator, founder's yes | a release | nothing |
| 7 days later | the core to 16 GB ([The 16 GB core](#the-16-gb-core)) | operator, founder's yes | 5 to 10 min | every shop down |

About 15 minutes without shops (12 to 18): the freeze scales every Deployment to zero, the platform's and the stores'.
Webhooks sent in those minutes fail and rely on their senders retrying them.

**Before typing `thaw`**, the last moment when going back loses nothing and takes five minutes:

1. The copy's verdict is PASSED and each warning is understood (`point` refuses anything else).
2. Key Vault names the managed server: `flagship-db-target` is `managed`, and a dry
   `env -u AZ_PG_HOST FLAGSHIP_DB=managed JEFFI_CLOUD=azure bash infra/deploy/azure/kv-sync.sh --azure-db` says
   `already set` for every secret.
3. The compare logged in as `app_user` and `jeffi_app` with `verify-full`: the services' path works.
4. Today's preflight reached the server from every store node, and the rehearsal's `client` step passed: the release
   scripts' path works.
5. No release waits for approval on the `production` environment.

Anything wrong: `back.sh --apply` takes the lossless path (the pod is untouched and still frozen) and the shops run on
the pod again.

**Decisions for the founder**, with the default the scripts take (prices: pay-as-you-go in Central India, Azure's retail
price list, 25 Dec 2026):

| Decision | Default | Why | Price |
| --- | --- | --- | --- |
| Size | `Standard_D2ds_v5`: General Purpose, 2 vCores, 8 GiB, 844 usable connections; any B, D or E size by `PG_SIZE` | Central India offers no Burstable (B2s refused 25 Dec, [below](#size-what-azure-offers-not-what-validate-says)); the platform takes about 315 connections at a rollout's peak and each store about 16, so room for about 30 stores before PgBouncer | $0.251 an hour, about $183 a month (D4ds_v5: $366; November's plan, B2s: about $72) |
| Storage | 64 GiB Premium SSD, autogrow (`PG_STORAGE_GB`: 32, 64, 128 … 32767) | the data is under 1 GB; 240 IOPS, bursting to 3,500; grows online, never shrinks | $0.131 a GB-month, about $8 |
| Backups | 14 days, geo-redundant | the only copy outside Central India (our dumps are in the same region); chosen only at creation | free up to 64 GiB counted (geo counts twice), then $0.095 a GB-month |
| Zone | none: Azure places the server | November's request for zonal access was declined; `apply.sh` takes no `PG_ZONE` | |
| High availability | off | zone-redundant is closed to new servers in Central India; same-zone doubles the bill and guards one machine, not the zone; `apply.sh` takes no `PG_HA` | |
| Maintenance | Sunday 20:30 UTC, Monday 02:00 IST | quiet hours; a change takes effect from the month after the next notice | |
| The switch | a weekday night at 02:00 IST, not the maintenance night, a release day or a sale; founder reachable | about 15 minutes without shops | |
| Alert mail | nobody (no alert rules) | the founder names who gets them | under $1 a month |
| Retiring the pod | 7 to 14 days after the switch | until then `back.sh` copies back without loss; the core can't go to 16 GB before | the pod's disk, about $10 a month |

Server and storage come to about $192 a month, against about $72 planned in November for B2s; the pod costs only its
disk today.

### Size: what Azure offers, not what validate says

On 25 Dec 2026 at 11:38 a real create of `Standard_B2s` (Burstable, PostgreSQL 16, 64 GB, the private subnet and DNS
zone) was refused with `SkuNotAvailable` ("Specified SKU is not supported in this region"); Azure removed the failed
server by itself. Three checks had passed it: `az deployment group validate`, what-if, and the region's capability list
(`az postgres flexible-server list-skus`), which still lists all eight Burstable sizes for this subscription in Central
India, with zones 1 to 3 and no restriction. Microsoft's
[region table](https://learn.microsoft.com/azure/postgresql/overview#azure-regions) was right: no Burstable in Central
India, but Intel v3 to v6 and AMD v5 and v6 sizes. For that error Microsoft's
[answer](https://learn.microsoft.com/azure/postgresql/troubleshoot/how-to-resolve-capacity-errors#sku-not-available) is
another size; a subscription refused the region itself files a **Region access** request naming the vCores.

So `apply.sh` prints what the API lists for the size and stops `--apply` on a size it doesn't list, a restricted
region, or a tier the region table leaves out (`PG_NOT_OFFERED`, by default `centralindia:Burstable`); `FORCE_SIZE=1`
tries anyway, and a re-run on a server already at that size isn't stopped. A listed size is still only likely: the
first real create is the proof, and a refused one leaves no server behind.

Any size of the three families goes by `PG_SIZE` (`--tier` and `--connections` print its tier and `max_connections`
without calling Azure). `Standard_D2ds_v5` is the plan; B2s stays an option for a region that offers Burstable.

## Another region now, Central India later

For when Central India still refuses the size and the founder chooses a region abroad for a while. UAE North is the
nearest that offers it (Microsoft's median round trip from Central India 32 ms; Southeast Asia 53 ms), with
geo-redundant backup in UAE Central. Every query the services make one after another waits that much longer: about
0.13 s on an admin list or a product page, about 0.8 s on placing an order. The server keeps its name, `jeffi-prod-pg`,
so nothing outside this folder changes: not `target.sh`, the services' URLs, CI's host, nor the certificate's name.

**There**, each step as in the [Runbook](#runbook):

1. The privacy policy names the data's new place first; it says Central India today (founder).
2. `PG_LOCATION=uaenorth PG_VNET_CIDR=10.61.0.0/16 bash infra/deploy/azure/postgres/apply.sh`, then with `--apply`: the
   server, a VNet `jeffi-prod-uaenorth-vnet` holding only the delegated `postgres` subnet (the range's third /24,
   `10.61.2.0/24`), peered both ways with `jeffi-prod-vnet`, and the private DNS zone linked to it. The core finds the
   server through its own link to the zone and reaches it over the peering. The range must be one no other network on
   the tailnet uses.
3. `bash infra/deploy/azure/postgres/route.sh --add 10.61.2.0/24`, then with `--apply`: the core advertises the subnet to the
   tailnet, for the store nodes on AWS, CI and the Macs. A rebuilt core advertises only its own subnet: run it again.
4. The founder adds `10.61.2.0/24:5432` wherever the tailnet policy names `10.60.2.0/24:5432` ([Reaching the
   server](#reaching-the-server), and the `tag:ci` rule and `autoApprovers` of `infra/deploy/tailscale/azure-acl-snippet.hujson`).
5. `rehearse.sh` (its `reach` step proves the path from every store node), then `switch.sh`.

The pod stays as `switch.sh` leaves it: it is the way back, so it isn't retired, and the core keeps its size while the
server is abroad. `infra/deploy/azure/apply.sh` writes `jeffi-prod-vnet` as `foundation.bicep` has it: while a VNet abroad is
peered, read its what-if for the peering, and re-run this folder's `apply.sh` if it was removed.

**Back to Central India**, once Microsoft opens it:

1. A probe: `PG_SERVER_NAME=jeffi-prod-pg-probe bash infra/deploy/azure/postgres/apply.sh --apply` in Central India. Created
   means the size is there; refused costs nothing. `PG_SERVER_NAME=jeffi-prod-pg-probe bash infra/deploy/azure/postgres/retire.sh --apply`
   removes it.
2. `back.sh --apply`: the data home to the pod, copied back under a second freeze (about 15 minutes without shops).
3. `bash infra/deploy/azure/postgres/retire.sh`, then with `--apply` (typed: the server's name): the server abroad, its lock,
   alerts, VNet, peerings and DNS link. After `back.sh` it holds only `jeffi_stores_abandoned_*`. It refuses while
   `flagship-db-target` is `managed`.
4. `bash infra/deploy/azure/postgres/route.sh --remove 10.61.2.0/24 --apply`; the tailnet rules for that subnet can go.
5. `bash infra/deploy/azure/postgres/apply.sh --apply`: `jeffi-prod-pg` in Central India. Microsoft advises another name after
   a delete, because a deleted server's name can linger in its DNS caches and refuse a create until Microsoft support
   clears it. The pod serves meanwhile; the other way out is a second name, a change of its own (`AZ_PG_MANAGED_HOST`
   in `infra/deploy/k8s/db/target.sh`, which the move scripts and CI read, then a release).
6. `rehearse.sh`, `switch.sh` (about 15 minutes without shops), then the Runbook's last rows.

Through the pod, not by replication: a server created as a replica never gets geo-redundant backup, not even once
promoted; "promote to primary" needs virtual endpoints, whose host names the server's certificate isn't documented to
cover; and a direct copy between two managed servers needs a second name, which `target.sh`, CI and the services'
URLs don't know. This way every step ends in a state that has run before, and two short downtimes are the price.

## The 16 GB core

Founder, 29 Dec: once the database runs on the managed server, the core goes from 32 GB to 16 GB, with everything
else on it as today, Jeffi Stores included. Azure offers both 16 GB sizes as a resize of the running core
(`az vm list-vm-resize-options`, 29 Dec). Pay-as-you-go in Central India:

| Size | vCPU | Memory | A month | Saves |
| --- | --- | --- | --- | --- |
| `Standard_E4ps_v6` (today) | 4 | 32 GB | $88.33 | |
| `Standard_D4ps_v6` | 4 | 16 GB | $67.45 | $20.88 (₹1,940) |
| `Standard_E2ps_v6` | 2 | 16 GB | $44.24 | $44.09 (₹4,097) |

`core-resize.sh` checks the size against the load since `SINCE` (default the last 7 days): average CPU at most half the
new vCPUs, the 95th percentile of the 5-minute peaks within them, memory in use at its peak at most 85% of the new
memory. It also reads the requests of the pods on the core with kubectl (`AZ_KUBECONFIG`, default
`~/.kube/jeffi-azure.yaml`; node `K8S_NODE`, default `core`): at most 80% of the new size, because the scheduler leaves
a pod waiting where its requests don't fit.

In order:
1. **The pod retired** (Afterwards), the earliest 7 days after the switch. Until then it holds about 2.3 GB (3 GB
   requested), and the check refuses both sizes: 14.6 GB in use at the peak (dry run, 29 Dec), over 13.6 (85% of
   16 GB).
2. **Less room taken by a release** (done 30 Dec, from the next release on). Every Deployment used to start its new
   pod before the old one stops (`maxSurge: 1`, `maxUnavailable: 0`), about 3 GB more while they all roll. The five
   whose HPA never goes below two pods (storefront, admin, business, controller, AI gateway) now roll with
   `maxSurge: 0`, `maxUnavailable: 1`: one pod serves while the other is replaced, and a release adds about 1 GB. The
   public API keeps the surge (its HPA goes down to one pod), and so do the one-pod services, or they would be down.
3. **Seven days measured** without the pod: `SINCE=<the day it was retired>`.
4. **The dry run.** `bash infra/deploy/azure/core-resize.sh Standard_D4ps_v6` fits once the pod is gone: about 12.4 of the
   13.6 GB allowed at last week's peak; the CPU fits already. `Standard_E2ps_v6` (2 vCPU) needs more first: the
   scheduled jobs from one permanent runner instead of 83 CronJobs (the 5-minute peaks are 2.99 vCPU, mostly the 50
   cron pods at once at :00 and :30) and the CPU requests under 1.6 vCPU (1.86 without the pod; the AI gateway asks
   0.4 and uses about 0.004). So `Standard_D4ps_v6` first; `Standard_E2ps_v6` only once a later dry run passes.
5. **The resize** on a weekday night at 02:00 IST, `--apply` (typed: the size): one restart, 5 to 10 minutes without
   the platform, every shop included. The way back is the same script with `Standard_E4ps_v6`, the same restart, if
   Azure has the room then: Central India is short of capacity, and the script checks first.

Afterwards Coroot shows the node's memory. In use above 85% for days, or pods waiting for room: the way back.

## Afterwards

**Backups: two copies.** Azure keeps point-in-time restores for 14 days, on zone-redundant storage in Central India,
plus a geo copy if chosen at creation; a restore makes a new server
([backup and restore](https://learn.microsoft.com/azure/postgresql/backup-restore/concepts-backup-restore)). Deleting
the server deletes those backups, hence the delete lock; for five days Microsoft can sometimes revive a deleted server,
without promise ([restore a deleted server](https://learn.microsoft.com/azure/postgresql/backup-restore/how-to-restore-deleted-server)).
Microsoft takes no backup on demand and points to `pg_dump`
([limits](https://learn.microsoft.com/azure/postgresql/configure-maintain/concepts-limits)), so the 4-hourly CronJob
`flagship-postgres-backup` stays: from the point step on it dumps the managed server (Secret `flagship-db-backup`) into
`pg-backups` in our own storage account, keeps 30 days and outlives the server. Once a month, `rehearse.sh --apply`
restores the newest of those dumps and compares it: the restore drill.

**Alerts** (`alerts.bicep`; checked every 5 minutes, mailed again when they clear; metric names from
[monitoring](https://learn.microsoft.com/azure/postgresql/monitor/concepts-monitoring)):

| Rule | Metric | Fires when | Severity |
| --- | --- | --- | --- |
| `down` | `is_db_alive` | 0 for 5 minutes | 0 |
| `storage` | `storage_percent` | over 80% for 15 minutes; autogrow doubles the disk, and its price, there | 2 |
| `cpu` | `cpu_percent` | over 85% for 30 minutes | 2 |
| `memory` | `memory_percent` | over 90% for 30 minutes | 2 |
| `connections` | `active_connections` | over 80% of the usable connections (675 on D2ds_v5) | 2 |
| `failed-logins` | `connections_failed` | over 10 in 15 minutes | 2 |
| `iops` | `disk_iops_consumed_percentage` | over 90% for 30 minutes | 3 |
| `xid` | `maximum_used_transactionIDs` | over a billion | 2 |
| `cpu-credits` | `cpu_credits_remaining` | under 30; Burstable sizes only, none in Central India | 2 |

Who failed to log in is in the server logs (connections are logged; kept 7 days):
`az postgres flexible-server server-logs list -g jeffi-prod-cin --server-name jeffi-prod-pg`, then `download --name <file>`
([server logs](https://learn.microsoft.com/azure/postgresql/monitor/how-to-configure-server-logs)). The console's login
watch keeps reporting logins it doesn't expect. After a resize, `max_connections` keeps the first size's value until it
is set by hand, as Microsoft advises; the `connections` rule follows the size.

**What the pod's scripts become.**

| On the pod | On the managed server |
| --- | --- |
| `pg-init.sh` | refuses; the move creates the roles, the database and the extensions |
| `pg-harden.sh` | refuses; `server.bicep` sets the parameters (TLS only, `log_statement = ddl`, the slow-query log, connection logging by default), the server has no public address, and Azure owns pg_hba and the certificate |
| `pg-rotate.sh app_user` or `jeffi_app` | unchanged: the admin created those roles, and PostgreSQL 16 lets the creator set their passwords |
| the admin's password | `apply.sh --rotate-admin --apply`: a new one in the vault, on the server and in the backup's Secret; the release scripts read the vault on every run |
| `pg-disk.sh` | nothing: the storage grows by itself |

**Retiring the pod** is a step of its own: after the founder's date, and only once no `back.sh` has run since the
switch, a restore drill of a managed dump has passed and the 4-hourly backup has run on the managed server for a week.
In order:

1. A last dump of the pod's databases (`jeffi_stores` as the switch froze it, and any `jeffi_stores_presw_*`) into
   `pg-backups/retired/`, outside the 30-day expiry.
2. A pull request that removes the `flagship-postgres` StatefulSet, Service and NetworkPolicy from
   `infra/deploy/k8s/overlays/azure/postgres.yaml` and the `flagship-postgres` exceptions from
   `infra/deploy/k8s/platform/42-netpol.yaml`; makes the backup CronJob need only `flagship-db-backup` (it also reads the
   Secret `flagship-postgres` today); leaves Azure's roots alone in `DB_SSL_CA`; drops `pgDataDisk` from
   `infra/deploy/azure/modules/foundation.bicep`; and makes `managed` the default of `infra/deploy/k8s/db/target.sh`. Released as
   usual.
3. The disk `jeffi-prod-pg-data` detached from the core VM, snapshotted and deleted; the snapshot kept as long as the
   founder says.
4. On the managed server, `jeffi_stores_abandoned_*` and any kept `jeffi_rehearsal` dropped.
