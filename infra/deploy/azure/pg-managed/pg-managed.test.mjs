// The move's own logic, with no cluster or server: the roles filter, the dump counter, the compare's verdicts, and
// dry runs of rehearse.sh, switch.sh and back.sh against fake az, kubectl and gh that must change nothing.
// Run: node --test infra/deploy/azure/pg-managed/pg-managed.test.mjs
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = path.dirname(fileURLToPath(import.meta.url))
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-managed-'))
after(() => fs.rmSync(tmp, { recursive: true, force: true }))
const run = (cmd, args, input = '', env = {}) =>
  spawnSync(cmd, args, { input, encoding: 'utf8', env: { ...process.env, ...env } })

test('roles filter: what the managed admin can run, what may fail, what is left out', () => {
  const opt = path.join(tmp, 'roles-optional.sql')
  const dump = `--
-- PostgreSQL database cluster dump
--
\\restrict k3y

SET default_transaction_read_only = off;
SET client_encoding = 'UTF8';

CREATE ROLE app_user;
ALTER ROLE app_user WITH NOSUPERUSER INHERIT NOCREATEROLE NOCREATEDB LOGIN NOREPLICATION NOBYPASSRLS;
CREATE ROLE jeffiadmin;
ALTER ROLE jeffiadmin WITH SUPERUSER INHERIT CREATEROLE CREATEDB LOGIN REPLICATION BYPASSRLS;
CREATE ROLE "odd""name";
ALTER ROLE "odd""name" WITH NOSUPERUSER INHERIT NOCREATEROLE NOCREATEDB NOLOGIN NOREPLICATION BYPASSRLS;
CREATE ROLE azure_pg_admin;
ALTER ROLE app_user SET statement_timeout TO '30s';
COMMENT ON ROLE app_user IS 'the services';
GRANT pg_read_all_stats TO jeffi_app WITH INHERIT TRUE GRANTED BY jeffiadmin;
GRANT app_user TO jeffiadmin WITH ADMIN OPTION, INHERIT TRUE GRANTED BY jeffiadmin;
GRANT app_user TO "odd""name" WITH INHERIT TRUE GRANTED BY jeffiadmin;
GRANT azure_pg_admin TO app_user;
GRANT SET ON PARAMETER log_statement TO app_user;

\\unrestrict k3y
`
  const r = run('perl', [path.join(dir, 'pod', 'roles-filter.pl'), 'jeffiadmin', opt], dump)
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(r.stdout.trim().split('\n'), [
    'SET default_transaction_read_only = off;',
    "SET client_encoding = 'UTF8';",
    'DO $do$ BEGIN CREATE ROLE app_user; EXCEPTION WHEN duplicate_object THEN NULL; END $do$;',
    'ALTER ROLE app_user WITH INHERIT NOCREATEROLE NOCREATEDB LOGIN;',
    'DO $do$ BEGIN CREATE ROLE "odd""name"; EXCEPTION WHEN duplicate_object THEN NULL; END $do$;',
    'ALTER ROLE "odd""name" WITH INHERIT NOCREATEROLE NOCREATEDB NOLOGIN;',
    'GRANT app_user TO "odd""name" WITH INHERIT TRUE;',
  ])
  assert.deepEqual(fs.readFileSync(opt, 'utf8').trim().split('\n'), [
    "ALTER ROLE app_user SET statement_timeout TO '30s';",
    "COMMENT ON ROLE app_user IS 'the services';",
    'GRANT pg_read_all_stats TO jeffi_app WITH INHERIT TRUE;',
  ])
  for (const s of ['left out: CREATE ROLE jeffiadmin;', 'left out: CREATE ROLE azure_pg_admin;',
    'role "odd""name" loses BYPASSRLS', 'left out: GRANT app_user TO jeffiadmin', 'left out: GRANT azure_pg_admin TO app_user;',
    'left out (superuser only there): GRANT SET ON PARAMETER']) assert.ok(r.stderr.includes(s), s)
  assert.ok(!r.stderr.includes('not understood'), r.stderr)
  assert.ok(!r.stderr.includes('app_user loses'), r.stderr)
})

test('dump counter: rows per COPY block and sequence values, as counts.sql prints them', () => {
  const counter = path.join(dir, 'pod', 'dump-counts.pl')
  const r = run('perl', [counter], `\\restrict abc
SET statement_timeout = 0;
COPY public.orders (id, note) FROM stdin;
1\tfirst
2\ta\\nmultiline note
\\.
COPY public."Odd Table" (id) FROM stdin;
\\.
SELECT pg_catalog.setval('public.orders_id_seq', 42, true);
SELECT pg_catalog.setval('public."Odd_seq"', 1, false);
\\unrestrict abc
`)
  assert.equal(r.status, 0, r.stderr)
  assert.deepEqual(r.stdout.trim().split('\n'), [
    'rows|public.orders|2',
    'rows|public."Odd Table"|0',
    'seq|public.orders_id_seq|42 true',
    'seq|public."Odd_seq"|1 false',
  ])
  const cut = run('perl', [counter], 'COPY public.t (a) FROM stdin;\n1\n')
  assert.notEqual(cut.status, 0)
  assert.match(cut.stderr, /public\.t ends without/)
})

const results = (name, files) => {
  const d = path.join(tmp, name)
  fs.mkdirSync(d, { recursive: true })
  const base = {
    'dump-counts.txt': 'rows|public.a|3\nrows|public.b|0\nseq|public.a_id_seq|3 true\n',
    'target-counts.txt': 'rows|public.a|3\nrows|public.b|0\nseq|public.a_id_seq|3 true\n',
    'source-catalog.txt': 'rel|public.a|kind=r owner=app_user\nrole|app_user|login=t superuser=f replication=f bypassrls=f\nrole|ops|login=f superuser=t replication=f bypassrls=f\n',
    'target-catalog.txt': 'rel|public.a|kind=r owner=app_user\nrole|app_user|login=t superuser=f replication=f bypassrls=f\nrole|ops|login=f superuser=f replication=f bypassrls=f\n',
    'result.txt': 'restore_exit=0\nrestore_errors=0\ndst_globals=ok\nsrc_version=16.10\ndst_version=16.11\n',
    'logins.txt': 'app_user|ok\n',
    'target-roles.txt': 'app_user|f|t\nazuresu|t|t\njeffiadmin|f|t\n',
    'visibility.txt': 'app_user|t\npg_read_all_stats|t\n',
    'times.txt': 'fetch|3|0\nrestore|10|0\n',
  }
  for (const [f, v] of Object.entries({ ...base, ...files })) fs.writeFileSync(path.join(d, f), v)
  return d
}
const compare = (...args) => run('python3', ['-I', path.join(dir, 'compare.py'), ...args])

test('compare: an exact copy passes, a lost superuser only warns', () => {
  const r = compare(results('same', {}), '--managed')
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /ok {3}data: 2 tables \(3 rows\) and 1 sequences/)
  assert.match(r.stdout, /ops loses superuser/)
  assert.match(r.stdout, /^PASSED with 1 warning\(s\)\.$/m)
  assert.match(r.stdout, /total +13s/)
})

test('compare: a row or schema difference fails unless allowed', () => {
  const d = results('rows', { 'target-counts.txt': 'rows|public.a|2\nrows|public.b|0\nseq|public.a_id_seq|3 true\n' })
  const r = compare(d)
  assert.equal(r.status, 1)
  assert.match(r.stdout, /public\.a: 3 -> 2/)
  assert.match(r.stdout, /^FAILED: data\./m)
  assert.equal(compare(d, '--allow', 'data').status, 0)
  const s = compare(results('schema', { 'target-catalog.txt': 'role|app_user|login=t superuser=f replication=f bypassrls=f\n' }))
  assert.equal(s.status, 1)
  assert.match(s.stdout, /rel: 1 difference.*\n.*public\.a: only in the source/)
})

test('compare: a CHECK and a partial index as a restore rewords them are equal; a changed value is not', () => {
  const source = `constraint|public.t.t_status_check|CHECK (status::text = ANY (ARRAY['a'::character varying, 'b'::character varying]::text[])) validated=t deferrable=f/f
index|public.t_open|CREATE INDEX t_open ON public.t USING btree (id) WHERE ((status)::text = ANY ((ARRAY['a'::character varying, 'b'::character varying])::text[])) valid=t ready=t
`
  const restored = `constraint|public.t.t_status_check|CHECK (status::text = ANY (ARRAY['a'::character varying::text, 'b'::character varying::text])) validated=t deferrable=f/f
index|public.t_open|CREATE INDEX t_open ON public.t USING btree (id) WHERE ((status)::text = ANY (ARRAY[('a'::character varying)::text, ('b'::character varying)::text])) valid=t ready=t
`
  const same = compare(results('reworded', { 'source-catalog.txt': source, 'target-catalog.txt': restored }))
  assert.equal(same.status, 0, same.stdout)
  assert.match(same.stdout, /ok {3}schema: 2 objects in 2 kinds equal/)
  const changed = compare(results('reworded-value', { 'source-catalog.txt': source, 'target-catalog.txt': restored.replaceAll("'b'", "'c'") }))
  assert.equal(changed.status, 1)
  assert.match(changed.stdout, /^FAILED: constraint, index\./m)
})

test('compare: restore errors, a failed login or a failing backup dump fail', () => {
  const r = compare(results('restore', {
    'result.txt': 'restore_exit=1\nrestore_errors=1\ndst_globals=FAIL\n',
    'restore.log': 'pg_restore: error: could not execute query: ERROR:  permission denied\n',
    'target-globals.err': 'pg_dumpall: error: query failed\n',
    'logins.txt': 'app_user|FAIL password authentication failed\n',
  }))
  assert.equal(r.status, 1)
  assert.match(r.stdout, /permission denied/)
  assert.match(r.stdout, /^FAILED: globals, login, restore\./m)
})

test('compare: managed roles the login watch would report only warn; bad usage exits 2', () => {
  const r = compare(results('managed', { 'target-roles.txt': 'app_user|f|t\nstranger|f|t\nboss|t|f\n' }), '--managed')
  assert.equal(r.status, 0, r.stdout)
  assert.match(r.stdout, /login roles the console reports hourly[^\n]*\n\s+stranger/)
  assert.match(r.stdout, /superusers besides azuresu[^\n]*\n\s+boss/)
  assert.equal(compare().status, 2)
  assert.equal(compare(results('same', {}), '--bogus').status, 2)
})

// Fakes that answer the reads the scripts make and log every call: a dry run may read, never change.
const bin = path.join(tmp, 'bin')
fs.mkdirSync(bin)
fs.writeFileSync(path.join(bin, 'az'), `#!/bin/sh
printf 'az %s\\n' "$*" >> "$FAKE_LOG"
case "$*" in
  ("account show"*) echo subscription ;;
  (*"flexible-server show"*"--query state"*) echo Ready ;;
  (*"flexible-server show"*storageSizeGb*) echo 64 ;;
  (*"flexible-server show"*) echo "PostgreSQL 16 Standard_D2ds_v5 64 GiB, maintenance day 0 20 UTC" ;;
  (*"parameter show"*) echo "pg_trgm,uuid-ossp,unaccent,vector" ;;
  (*"keyvault secret list"*) printf '%s\\n' "$*" | sed -n "s/.*name=='\\([^']*\\)'.*/\\1/p" ;;
  (*"keyvault secret show"*flagship-db-target*) echo pod ;;
  (*"keyvault secret show"*password*"-o json"*) echo '"pw-fake"' ;;
  (*"keyvault secret show"*"-o json"*) echo '"{\\"DATABASE_URL\\": \\"postgresql://u:p@old:5432/jeffi_stores\\"}"' ;;
  (*"storage blob list"*) printf 'flagship/2026/12/25/jeffi_stores-x.dump\\t2026-12-25T00:00:00Z\\n' ;;
  (*) echo "fake az: not expected: $*" >&2; exit 1 ;;
esac
`, { mode: 0o755 })
fs.writeFileSync(path.join(bin, 'kubectl'), `#!/bin/sh
printf 'kubectl %s\\n' "$*" >> "$FAKE_LOG"
case "$*" in
  (*"get ns jeffi "*) echo namespace/jeffi ;;
  (*"get ns -l jeffi.io/tier=tenant"*) echo store-a ;;
  (*"-n store-a get pods"*) echo aws-node-1 ;;
  (*"get secret flagship-postgres-tls"*) echo secret/flagship-postgres-tls ;;
  (*"get configmap azure-identity"*) echo jeffibackups ;;
  (*"get configmap azure-db-roots"*) echo configmap/azure-db-roots ;;
  (*"get deploy jeffi-stores-controller-service"*) echo DB_SSL_CA_AZURE ;;
  (*"get deploy -o jsonpath"*) printf 'jeffi/production\\njeffi/store\\n' ;;
  (*"get pod pg-managed-copy"*) exit 1 ;;
  (*) echo "fake kubectl: not expected: $*" >&2; exit 1 ;;
esac
`, { mode: 0o755 })
fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/sh
printf 'gh %s\\n' "$*" >> "$FAKE_LOG"
echo 0
`, { mode: 0o755 })

const dryRun = script => {
  const log = path.join(tmp, `${script}.log`)
  const r = spawnSync('bash', [path.join(dir, `${script}.sh`)], {
    encoding: 'utf8',
    env: { PATH: `${bin}:${process.env.PATH}`, HOME: tmp, TMPDIR: tmp, FAKE_LOG: log, BACKUPS_DIR: path.join(tmp, 'backups') },
  })
  return { ...r, calls: fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '' }
}
const CHANGES = /^(az .*\b(set|create|delete|update|stop|start|restart|download)\b|kubectl .*\b(apply|create|delete|scale|patch|exec|rollout|annotate|label)\b)/m

for (const [script, steps, says] of [
  ['rehearse', ['preflight', 'pod', 'copy', 'cleanup', 'client', 'reach'], ['would copy jeffi_stores on pod (backup) into managed as jeffi_rehearsal']],
  ['switch', ['preflight', 'pod', 'freeze', 'read-only', 'copy', 'point', 'thaw', 'smoke', 'finish'],
    ['WOULD STOP with --apply: no rehearsal passed', 'would stop every writer', 'jeffi-production: would set DATABASE_URL']],
  ['back', ['status', 'pod', 'freeze', 'writable', 'copy-back', 'point-back', 'thaw', 'smoke', 'finish'],
    ['WOULD STOP with --apply: no switch run', 'would copy jeffi_stores on managed (live) into pod as jeffi_stores_back']],
]) {
  test(`${script}.sh: a dry run walks every step and changes nothing`, () => {
    const r = dryRun(script)
    assert.equal(r.status, 0, r.stdout + r.stderr)
    for (const s of steps) assert.ok(r.stdout.includes(`\n== ${s}\n`), `step ${s}`)
    for (const s of says) assert.ok((r.stdout + r.stderr).includes(s), s)
    assert.doesNotMatch(r.calls, CHANGES)
    assert.ok(!fs.existsSync(path.join(tmp, 'backups', `pg-managed-${script}.current`)), 'a dry run leaves no run folder')
  })
}

test('the step driver refuses what it does not know', () => {
  const sh = path.join(dir, 'switch.sh')
  const env = { PATH: `${bin}:${process.env.PATH}`, HOME: tmp, FAKE_LOG: path.join(tmp, 'driver.log'), BACKUPS_DIR: path.join(tmp, 'backups') }
  assert.equal(run('bash', [sh, '--list'], '', env).stdout.trim(), 'preflight\npod\nfreeze\nread-only\ncopy\npoint\nthaw\nsmoke\nfinish')
  assert.match(run('bash', [sh, '--step', 'nope'], '', env).stderr, /unknown step nope/)
  assert.match(run('bash', [sh, '--step', 'pod', '--from', 'copy'], '', env).stderr, /exclusive/)
  assert.match(run('bash', [sh, '--yes'], '', env).stderr, /unknown argument --yes/)
  const resume = run('bash', [sh, '--from', 'copy', '--apply'], '', env)
  assert.notEqual(resume.status, 0)
  assert.match(resume.stderr, /no earlier switch run to resume/)
})
