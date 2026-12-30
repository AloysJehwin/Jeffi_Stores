// The release's database steps beside live traffic: the plan statement by statement, a busy table waited for, and the
// config a store Job needs before the prep stage. The last test needs a Postgres: APPLY_PLAN_DB=postgresql://… (CI's
// real-DB job sets it). Run: node --test infra/deploy/k8s/db/release-db.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = path.dirname(fileURLToPath(import.meta.url))
const wrap = plan => spawnSync('python3', ['-I', path.join(dir, 'apply-plan.py')], { input: plan, encoding: 'utf8' })

test('each statement of the plan runs on its own, whatever semicolons it holds', () => {
  const plan = `alter table "public"."orders" add column "note" text default 'a;b''c;';
-- a comment; with one
DO $jeffi$
BEGIN
  EXECUTE 'alter table x drop constraint y'; RAISE NOTICE 'done;';
END
$jeffi$;
CREATE INDEX IF NOT EXISTS i ON public.t USING btree (a);`
  const { stdout, status } = wrap(plan)
  assert.equal(status, 0)
  assert.match(stdout, /'3 statement\(s\) applied'/)
  assert.ok(stdout.includes(`$p0$alter table "public"."orders" add column "note" text default 'a;b''c;'$p0$,`))
  assert.ok(stdout.includes("RAISE NOTICE 'done;';\nEND\n$jeffi$$p0$,"))
  assert.match(stdout, /END LOOP;\n {4}COMMIT;/)
  assert.equal(wrap('\n').stdout, '')
})

test('a busy table is tried again, any other error is not', () => {
  const run = message => spawnSync('bash', ['-c', `set -euo pipefail; source "${dir}/retry-locks.sh"; n=0
    step() { echo x >> "$COUNT"; [ "$(wc -l < "$COUNT")" -ge 3 ] || { echo "ERROR:  ${message}" >&2; return 3; }; }
    COUNT=$(mktemp); rc=0; retry_locks step || rc=$?; echo "rc=$rc tries=$(wc -l < "$COUNT" | tr -d ' ')"; rm -f "$COUNT"`],
  { encoding: 'utf8', env: { ...process.env, RETRY_LOCKS_WAIT: '0' } }).stdout
  assert.match(run('deadlock detected'), /rc=0 tries=3/)
  assert.match(run('canceling statement due to lock timeout'), /rc=0 tries=3/)
  assert.match(run('column "x" does not exist'), /rc=1 tries=1/)
})

test("a store Job's config map that comes with the release is put there first", () => {
  const map = name => ({ apiVersion: 'v1', kind: 'ConfigMap', metadata: { name, namespace: 'jeffi' }, data: { 'ca.crt': 'x' } })
  const manifests = [map('new-roots'), map('there'), map('unread'), {
    apiVersion: 'apps/v1', kind: 'Deployment', metadata: { name: 'ctrl', namespace: 'jeffi' },
    spec: { template: { spec: {
      containers: [{ name: 'app', envFrom: [{ configMapRef: { name: 'there' } }], env: [{ name: 'CA', valueFrom: { configMapKeyRef: { name: 'new-roots', key: 'ca.crt' } } }] }],
      volumes: [{ name: 'v', projected: { sources: [{ configMap: { name: 'elsewhere' } }] } }],
    } } },
  }].map(o => JSON.stringify(o)).join('\n')
  const pick = (...have) => spawnSync('python3', ['-I', path.join(dir, '../bootstrap/release-job.py'), '--new-config', 'ctrl', ...have], { input: manifests, encoding: 'utf8' }).stdout
  assert.deepEqual(JSON.parse(pick('configmap/there')).items.map(o => o.metadata.name), ['new-roots'])
  assert.equal(pick('configmap/there', 'configmap/new-roots'), '')
})

test('a release whose programs read something nobody has is stopped before anything changes', () => {
  const pod = env => ({ spec: { containers: [{ name: 'app', env }] } })
  const key = (name, k, more) => ({ name: k, valueFrom: { secretKeyRef: { name, key: k, ...more } } })
  const manifests = [
    { kind: 'ConfigMap', metadata: { name: 'comes-along', namespace: 'jeffi' }, data: { a: '1' } },
    { kind: 'Certificate', metadata: { name: 'c', namespace: 'jeffi' }, spec: { secretName: 'made-later' } },
    { kind: 'Deployment', metadata: { name: 'app', namespace: 'jeffi' }, spec: { template: pod([key('store', 'OLD'), key('store', 'NEW'), key('none', 'X', { optional: true }), key('made-later', 'tls.crt')]) } },
    { kind: 'CronJob', metadata: { name: 'nightly', namespace: 'jeffi' }, spec: { jobTemplate: { spec: { template: { spec: { containers: [{ name: 'j', envFrom: [{ configMapRef: { name: 'comes-along' } }, { secretRef: { name: 'gone' } }] }] } } } } } },
    { kind: 'Deployment', metadata: { name: 'elsewhere', namespace: 'other' }, spec: { template: pod([key('not-ours', 'X')]) } },
  ].map(o => JSON.stringify(o)).join('\n')
  const check = there => {
    const file = path.join(mkdtempSync(path.join(tmpdir(), 'refs-')), 'there.txt')
    writeFileSync(file, there)
    const { stdout, status } = spawnSync('python3', ['-I', path.join(dir, '../bootstrap/release-refs.py'), file], { input: manifests, encoding: 'utf8' })
    rmSync(path.dirname(file), { recursive: true })
    return { stdout, status }
  }
  const short = check('Secret store OLD\nSecret unread A\n')
  assert.equal(short.status, 1)
  assert.match(short.stdout, /Secret gone \(read by nightly\)\n.*Secret store, key NEW \(read by app\)\n2 programs checked, 2 missing/)
  assert.equal(check('Secret store OLD NEW\nSecret gone A\n').status, 0)
})

const url = process.env.APPLY_PLAN_DB
test('the plan and a page that reads the same tables in the other order both get through', { skip: !url }, async () => {
  const psql = (sql, ...a) => spawnSync('psql', [url, '-v', 'ON_ERROR_STOP=1', '-qAt', ...a], { input: sql, encoding: 'utf8' })
  const drop = () => psql('DROP TABLE IF EXISTS public.plan_test_products, public.plan_test_categories')
  drop()
  try {
    assert.equal(psql('CREATE TABLE public.plan_test_products (id int); CREATE TABLE public.plan_test_categories (id int)').status, 0)
    const page = spawn('psql', [url, '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', `BEGIN; SELECT count(*) FROM public.plan_test_products; SELECT pg_sleep(4);
      SELECT count(*) FROM public.plan_test_categories; COMMIT`], { stdio: 'ignore' })
    const ended = new Promise(done => page.on('close', done))
    const held = "SELECT count(*) FROM pg_locks WHERE relation = 'public.plan_test_products'::regclass AND granted"
    for (let i = 0; i < 100 && psql(held).stdout.trim() === '0'; i++) await new Promise(r => setTimeout(r, 50))
    const plan = 'alter table public.plan_test_categories add column a int; alter table public.plan_test_products add column b int;'
    const applied = psql(wrap(plan).stdout)
    assert.equal(applied.status, 0, applied.stderr)
    assert.match(applied.stderr, /busy, try 2 follows: alter table public.plan_test_products/)
    assert.equal(await ended, 0)
    const broken = psql(wrap('alter table public.plan_test_categories add column c int; alter table public.plan_test_none add column d int;').stdout)
    assert.equal(broken.status, 3)
    assert.match(broken.stderr, /plan_test_none.*does not exist/)
    assert.equal(psql("SELECT string_agg(attname, ',' ORDER BY attnum) FROM pg_attribute WHERE attrelid = 'public.plan_test_categories'::regclass AND attnum > 0").stdout.trim(), 'id,a,c')
  } finally { drop() }
})
