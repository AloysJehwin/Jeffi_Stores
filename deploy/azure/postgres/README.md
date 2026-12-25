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
| `SET log_statement = 'none'`, `SET log_min_error_statement = 'panic'` | `lib.sh role_password` (pg-rotate, 15-app-roles, pg-init) | refused: superuser only | the password is sent as a SCRAM-SHA-256 verifier made on the client, so it never reaches the server; the SETs run only as superuser (the pod). The DDL log keeps the verifier, not the password |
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
