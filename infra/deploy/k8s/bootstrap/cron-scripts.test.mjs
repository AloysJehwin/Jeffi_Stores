// Whatever a freeze, a release or a switch by hand does, exactly one side starts the scheduled jobs: the cron runner or
// the CronJobs. The real scripts against a kubectl whose cluster is a folder.
// Run: node --test infra/deploy/k8s/bootstrap/cron-scripts.test.mjs
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = path.dirname(fileURLToPath(import.meta.url))
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cron-scripts-'))
after(() => fs.rmSync(tmp, { recursive: true, force: true }))
const RUNNER = 'jeffi-stores-cron-runner'
const CONTROLLER = 'jeffi-stores-controller-service'
const TAG = 'local-abcdef12'

// One file per object, so that patches side by side don't lose each other: cronjob/<name> holds `suspend`, deploy/<name>
// `<replicas> <ready>`. $FAIL names what goes wrong.
const KUBECTL = `#!${process.execPath}
const fs = require('node:fs'), S = process.env.CLUSTER, fail = (process.env.FAIL || '').split(',')
let a = process.argv.slice(2)
if (a[0] === '-n') a = a.slice(2)
const line = a.join(' '), out = s => (process.stdout.write(String(s)), process.exit(0)), no = s => (console.error(s), process.exit(1))
const all = k => fs.readdirSync(S + '/' + k).sort(), get = (k, n) => fs.existsSync(S + '/' + k + '/' + n) ? fs.readFileSync(S + '/' + k + '/' + n, 'utf8') : null
const put = (k, n, v) => fs.writeFileSync(S + '/' + k + '/' + n, String(v))
const deploy = (n, replicas) => put('deploy', n, replicas + ' ' + (fail.includes('start:' + n) ? 0 : replicas))
const o = a.includes('-o') ? a[a.indexOf('-o') + 1] : ''
if (a[0] === 'create') { fs.readFileSync(0); out(fs.readFileSync(S + '/manifests.json')) }
if (a[0] === 'apply') {
  for (const x of JSON.parse(fs.readFileSync(0, 'utf8')).items) {
    if (fail.includes('apply:' + x.metadata.name)) no('error: ' + x.metadata.name + ' was refused')
    if (x.kind === 'CronJob') put('cronjob', x.metadata.name, x.spec.suspend)
    if (x.kind === 'Deployment') deploy(x.metadata.name, x.spec.replicas)
  }
  out('')
}
if (a[0] === 'patch') { const n = a.map(x => x.split('/').pop()).find(x => get('cronjob', x) !== null); put('cronjob', n, line.includes('"suspend":true')); out('') }
if (a[0] === 'scale') { const n = a[1].split('/')[1]; if (get('deploy', n) === null) no('not found'); deploy(n, a.find(x => x.startsWith('--replicas=')).slice(11)); out('') }
if (a[0] === 'wait') { if (fail.includes('wait')) no('error: timed out waiting for the condition'); out('') }
if (a[0] === 'rollout') { const v = get('deploy', a[2].split('/')[1]); v && v.split(' ')[0] === v.split(' ')[1] ? out('') : no('error: timed out') }
if (a[0] === 'exec') out(line.includes(${JSON.stringify(RUNNER)}) ? process.env.STATUS : '200')
if (a[0] !== 'get' || ['ns', 'nodes'].includes(a[1]) || a[1] === '--raw') out('')
if (a[1] === 'cronjob') {
  const names = all('cronjob').filter(n => !line.includes('part-of') || n.startsWith('cron-'))
  if (o === 'name') out(names.map(n => 'cronjob.batch/' + n + '\\n').join(''))
  if (o.includes('suspend!=true')) out(names.filter(n => get('cronjob', n) !== 'true').map(n => n + '\\n').join(''))
  out(names.map(n => (o.includes('cronjob jeffi') ? 'cronjob jeffi ' + n + ' ' : '') + get('cronjob', n) + '\\n').join(''))
}
if (a[2] === '-l') out(all('deploy').map(n => 'deploy jeffi ' + n + ' ' + get('deploy', n).split(' ')[0] + '\\n').join(''))
const name = a[1].includes('/') ? a[1].split('/')[1] : a[2], v = get('deploy', name)
if (v === null) line.includes('--ignore-not-found') ? out('') : no('Error from server (NotFound): ' + name)
if (o.includes('image')) out('registry/x:${TAG}')
if (o.includes('readyReplicas')) out(v.split(' ')[1].replace(/^0$/, ''))
out(o.includes('annotations') && !o.startsWith('jsonpath={.spec') ? '/' + v.split(' ')[0] : o ? v.split(' ')[0] : '')
`
const bin = path.join(tmp, 'bin')
fs.mkdirSync(bin)
const tool = (name, text) => fs.writeFileSync(path.join(bin, name), text, { mode: 0o755 })
tool('kubectl', KUBECTL)
tool('sleep', '#!/bin/sh\n')
tool('curl', '#!/bin/sh\nprintf "ok\\n200"\n')

const meta = (name, labels) => ({ name, namespace: 'jeffi', labels })
const MANIFESTS = {
  items: [
    { kind: 'Deployment', metadata: meta(CONTROLLER), spec: { replicas: 2 } },
    { kind: 'Deployment', metadata: meta(RUNNER), spec: { replicas: 1 } },
    ...['cron-a', 'cron-b'].map(n => ({ kind: 'CronJob', metadata: meta(n), spec: { suspend: true } })),
    { kind: 'IngressRoute', metadata: meta('r', { 'jeffi.io/routes': 'platform' }), spec: {} },
  ],
}

let n = 0
/** A cluster with the runner at `runner` (null: not there yet) and the CronJobs on or off. */
function cluster({ runner = 1, cronjobs = false } = {}) {
  const S = path.join(tmp, `cluster-${n++}`)
  for (const d of ['cronjob', 'deploy']) fs.mkdirSync(path.join(S, d), { recursive: true })
  fs.writeFileSync(path.join(S, 'manifests.json'), JSON.stringify(MANIFESTS))
  for (const c of ['cron-a', 'cron-b']) fs.writeFileSync(path.join(S, 'cronjob', c), String(!cronjobs))
  fs.writeFileSync(path.join(S, 'cronjob', 'ecr-refresh'), 'false')
  for (const s of ['storefront', 'admin', 'business', 'controller']) fs.writeFileSync(path.join(S, 'deploy', `jeffi-stores-${s}-service`), '2 2')
  if (runner !== null) fs.writeFileSync(path.join(S, 'deploy', RUNNER), `${runner} ${runner}`)
  const read = f => (fs.existsSync(path.join(S, f)) ? fs.readFileSync(path.join(S, f), 'utf8') : null)
  return {
    run(script, args, env = {}) {
      const r = spawnSync('bash', [path.join(dir, script), ...args], {
        encoding: 'utf8',
        env: { PATH: `${bin}:${process.env.PATH}`, HOME: S, TMPDIR: tmp, KUBECONFIG: '/dev/null', JEFFI_CLOUD: 'azure', FLAGSHIP_CLOUD: 'azure', FREEZE_STATE: path.join(S, 'freeze.txt'), CLUSTER: S, ...env },
      })
      return { code: r.status, out: r.stdout + r.stderr }
    },
    /** Who starts the jobs, and whether the pull secret is still renewed. */
    state: () => ({
      runner: read(`deploy/${RUNNER}`)?.split(' ')[0] ?? 'absent',
      cronjobs: ['cron-a', 'cron-b'].filter(c => read(`cronjob/${c}`) === 'false').length,
      ecr: read('cronjob/ecr-refresh') === 'false',
    }),
  }
}
const release = ['rollout.sh', [TAG, 'platform', 'controller']]

test('a freeze stops both sides and gives the jobs back to the one that had them', () => {
  for (const [start, end] of [[{ runner: 1 }, { runner: '1', cronjobs: 0, ecr: true }], [{ runner: 0, cronjobs: true }, { runner: '0', cronjobs: 2, ecr: true }]]) {
    const c = cluster(start)
    assert.equal(c.run('freeze.sh', ['on']).code, 0)
    assert.deepEqual(c.state(), { runner: '0', cronjobs: 0, ecr: false })
    assert.equal(c.run('freeze.sh', ['off']).code, 0)
    assert.deepEqual(c.state(), end)
  }
})

test('a release inside a freeze leaves the cron runner in charge, not both', () => {
  for (const start of [{ runner: null, cronjobs: true }, { runner: 0, cronjobs: true }, { runner: 1 }]) {
    const c = cluster(start)
    c.run('freeze.sh', ['on'])
    const r = c.run(...release)
    assert.equal(r.code, 0, r.out)
    assert.equal(c.run('freeze.sh', ['off']).code, 0)
    assert.deepEqual(c.state(), { runner: '1', cronjobs: 0, ecr: true }, JSON.stringify(start))
  }
})

test('a release that breaks off never leaves the jobs without a starter', () => {
  const both = `start:${CONTROLLER},start:${RUNNER}`
  for (const FAIL of [`start:${RUNNER}`, both, `apply:${CONTROLLER}`, `apply:${RUNNER}`]) {
    const c = cluster({ runner: null, cronjobs: true })
    assert.equal(c.run(release[0], release[1], { FAIL }).code, 1, FAIL)
    assert.deepEqual(c.state().cronjobs, 2, FAIL)
    assert.ok(['0', 'absent'].includes(c.state().runner), FAIL)
  }
  // The new runner serves while the controller's pods don't come up: they go on with the earlier ones.
  const c = cluster({ runner: null, cronjobs: true })
  assert.equal(c.run(release[0], release[1], { FAIL: `start:${CONTROLLER}` }).code, 1)
  assert.deepEqual(c.state(), { runner: '1', cronjobs: 0, ecr: true })
})

test('the switch by hand works without a runner and with one whose pod does not go', () => {
  for (const [start, FAIL, runner] of [[{ runner: null }, '', 'absent'], [{ runner: 1 }, 'wait', '0']]) {
    const c = cluster(start)
    const r = c.run('cron-mode.sh', ['cronjobs', '--yes'], { FAIL })
    assert.equal(r.code, 0, r.out)
    assert.deepEqual(c.state(), { runner, cronjobs: 2, ecr: true })
  }
})

test('smoke fails on a runner that is refused or on two starters; for a hotfix it only warns', () => {
  const status = x => JSON.stringify({ ready: true, controller: true, trouble: null, redis: 'ready', jobs: 2, ...x })
  const smoke = (c, STATUS, env) => c.run('smoke.sh', ['abcdef12', 'controller', 'flagship'], { STATUS, ...env })
  assert.equal(smoke(cluster(), status()).code, 0)
  const refused = smoke(cluster(), status({ ready: false, controller: false, trouble: 'HTTP 401' }))
  assert.equal(refused.code, 1)
  assert.match(refused.out, /controller away \(HTTP 401\)/)
  assert.equal(smoke(cluster({ cronjobs: true }), status()).code, 1)
  assert.equal(smoke(cluster({ runner: 0 }), status()).code, 1)
  const hotfix = smoke(cluster(), status({ redis: 'reconnecting' }), { SMOKE_CRONS: 'warn' })
  assert.equal(hotfix.code, 0, hotfix.out)
  assert.match(hotfix.out, /The scheduled jobs need a look/)
})
