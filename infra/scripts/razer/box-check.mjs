// run and check: CI's commands in a branch's copy, the real-DB tier on runner-owned Postgres and Redis (box.mjs).
import crypto from 'node:crypto'
import fs from 'node:fs'
import { startBackground, stopBackground } from './box-bg.mjs'
import { ROOT, PG, REDIS, PG_URL, SERVICES_SLICE, JOBS_SLICE, usedGb, reserveFor, ensureGraphify, log, die, sleep, sh, ok, docker, slugOf, wtOf, mins, checkBranch, lockOrSay, slot, stopping, exec, sync, subInstall, readJson, stateFile } from './box-lib.mjs'

// ── run ────────────────────────────────────────────────────────────────────────────────────────────────────────────
export async function job(branch, script, { env = {}, heavy = true, logFile, quiet, name = script } = {}) {
  const wt = wtOf(branch)
  const shared = await lockOrSay(`w-${slugOf(branch)}`, { shared: true, wait: 3600 }, `… waiting: ${branch}'s copy is being synced`)
  if (/\bgraphify\b/.test(script)) await ensureGraphify()
  const free = heavy ? await slot(`${branch}: ${script.slice(0, 80)}`, 'job', reserveFor(`${name}\n${script}`)) : () => {}
  // Its peak, for RESERVE: one heavy job at a time, so the jobs slice holds only this one.
  let peak = 0
  const sample = setInterval(() => { peak = Math.max(peak, usedGb(JOBS_SLICE)) }, 2000)
  try {
    return await exec(script, { cwd: wt, env, logFile, quiet })
  } finally {
    clearInterval(sample)
    if (heavy) log(`peak memory ${peak.toFixed(1)} GB: ${name.slice(0, 80)}`)
    free(); shared()
  }
}

export async function cmdRun(a) {
  if (a.includes('--background') && a.includes('--stop') && !a.includes('--')) return stopBackground(checkBranch(a[0]))
  const i = a.indexOf('--')
  if (i < 0 || i === a.length - 1) die('usage: run <branch> [--no-sync] [--db] [--redis] [--light] [--background] -- <command…>')
  const opts = a.slice(1, i)
  const branch = checkBranch(a[0])
  if (opts.includes('--background')) return startBackground(branch, a.slice(i + 1).join(' '), opts)
  if (!opts.includes('--no-sync')) await sync(branch)
  else if (!fs.existsSync(`${wtOf(branch)}/.git`)) die(`${branch} has no copy yet: run sync first`)
  let env = {}
  let releaseDb = () => {}
  if (opts.includes('--db')) ({ env, release: releaseDb } = await freshTestDb(branch))
  if (opts.includes('--redis')) {
    await ensureServices()
    docker(['exec', REDIS.name, 'redis-cli', '-p', String(REDIS.port), 'FLUSHALL'])
    env = { ...env, REDIS_URL: `redis://127.0.0.1:${REDIS.port}/0` }
  }
  try {
    return await job(branch, a.slice(i + 1).join(' '), { env, heavy: !opts.includes('--light') })
  } finally { releaseDb() }
}

// ── Postgres + Redis for the real-DB tier (runner-owned containers, host network, 127.0.0.1 only) ────────────────────
export async function ensureServices() {
  const state = name => docker(['inspect', '-f', '{{.State.Status}}', name]).stdout?.trim()
  const pgState = state(PG.name)
  if (!pgState) {
    fs.mkdirSync(`${ROOT}/pg`, { recursive: true })
    const r = docker(['run', '-d', '--name', PG.name, '--label', 'jeffi-runs=1', '--network', 'host', '--shm-size', '256m', '-m', '2g', '--cgroup-parent', SERVICES_SLICE, '--oom-score-adj', '1000',
      '-e', 'POSTGRES_USER=jeffi', '-e', 'POSTGRES_PASSWORD=jeffi', '-e', 'POSTGRES_DB=postgres', '-v', `${ROOT}/pg:/var/lib/postgresql/data`, PG.image,
      'postgres', '-c', `port=${PG.port}`, '-c', 'listen_addresses=127.0.0.1', '-c', 'fsync=off', '-c', 'synchronous_commit=off', '-c', 'full_page_writes=off', '-c', 'max_connections=200'])
    if (r.status !== 0) die(`could not start ${PG.name}: ${r.stderr}`, 1)
  } else if (pgState !== 'running') docker(['start', PG.name])
  const rState = state(REDIS.name)
  if (!rState) {
    const r = docker(['run', '-d', '--name', REDIS.name, '--label', 'jeffi-runs=1', '--network', 'host', '-m', '256m', '--cgroup-parent', SERVICES_SLICE, '--oom-score-adj', '1000', REDIS.image,
      'redis-server', '--port', String(REDIS.port), '--bind', '127.0.0.1', '--save', '', '--appendonly', 'no', '--maxmemory', '192mb'])
    if (r.status !== 0) die(`could not start ${REDIS.name}: ${r.stderr}`, 1)
  } else if (rState !== 'running') docker(['start', REDIS.name])
  for (let i = 0; i < 60; i++) {
    if (docker(['exec', PG.name, 'pg_isready', '-q', '-h', '127.0.0.1', '-p', String(PG.port), '-U', 'jeffi']).status === 0) return
    await sleep(1000)
  }
  die(`${PG.name} did not become ready`, 1)
}

export const psql = (db, args, opts = {}) => sh('psql', ['-h', '127.0.0.1', '-p', String(PG.port), '-U', 'jeffi', '-d', db, '-X', ...args], { env: { ...process.env, PGPASSWORD: 'jeffi' }, ...opts })
export const psqlOk = (db, sql) => { const r = psql(db, ['-v', 'ON_ERROR_STOP=1', '-qAtc', sql]); if (r.status !== 0) throw new Error(r.stderr.trim()); return r.stdout.trim() }

/** jeffi_test made fresh from a template of the branch's schema (CI's order: infra/scripts/db-files.mjs, then the seed).
 *  The tests insist on that exact name, so DB runs take turns. */
export async function freshTestDb(branch) {
  await ensureServices()
  const wt = wtOf(branch)
  const release = await lockOrSay('db', { wait: 5400 }, '… waiting: another branch is using jeffi_test')
  try {
    const files = ['platform', 'control-plane'].flatMap(set => ok('node', ['infra/scripts/db-files.mjs', set], { cwd: wt }).split(/\s+/).filter(Boolean))
    const seed = 'infra/scripts/seed-test-db.sql'
    const h = crypto.createHash('sha256')
    for (const f of [...files, seed]) h.update(f).update(fs.readFileSync(`${wt}/${f}`))
    const tpl = `jeffi_tpl_${h.digest('hex').slice(0, 12)}`
    if (!psqlOk('postgres', `SELECT 1 FROM pg_database WHERE datname = '${tpl}'`)) {
      log(`… building the schema template ${tpl} (${files.length} files)`)
      const build = `jeffi_build_${process.pid}`
      psqlOk('postgres', `DROP DATABASE IF EXISTS ${build}`)
      psqlOk('postgres', `CREATE DATABASE ${build}`)
      let warned = 0
      for (const f of files) {
        const r = psql(build, ['-q', '-f', f], { cwd: wt })
        if (r.status !== 0 || /ERROR/.test(r.stderr)) { warned++; if (warned <= 5) log(`  warning ${f}: ${r.stderr.trim().split('\n')[0].slice(0, 200)}`) }
      }
      if (warned > 5) log(`  … ${warned} files warned in all (CI warns and goes on the same way)`)
      psqlOk(build, 'SELECT 1 FROM products, orders, cart_items, users, auth_sessions LIMIT 1')
      const s = psql(build, ['-v', 'ON_ERROR_STOP=1', '-q', '-f', seed], { cwd: wt })
      if (s.status !== 0) { psqlOk('postgres', `DROP DATABASE ${build}`); throw new Error(`seed failed: ${s.stderr.trim().slice(-500)}`) }
      psqlOk('postgres', `ALTER DATABASE ${build} RENAME TO ${tpl}`)
      const old = psqlOk('postgres', `SELECT datname FROM pg_database WHERE datname LIKE 'jeffi_tpl_%' ORDER BY oid DESC OFFSET 6`).split('\n').filter(Boolean)
      for (const d of old) psqlOk('postgres', `DROP DATABASE IF EXISTS ${d}`)
    }
    psqlOk('postgres', 'DROP DATABASE IF EXISTS jeffi_test WITH (FORCE)')
    psqlOk('postgres', `CREATE DATABASE jeffi_test TEMPLATE ${tpl}`)
    // The DB config runs one file at a time; a worker count from the environment would undo that.
    return { env: { DATABASE_URL: PG_URL('jeffi_test'), VITEST_MAX_WORKERS: '1' }, release }
  } catch (e) { release(); throw e }
}

// ── check: CI's commands (.github/workflows/ci.yml) ───────────────────────────────────────────────────────────────
export const TSC = {
  controller: 'npx tsc --noEmit -p controller-service/tsconfig.typecheck.json',
  storefront: 'npx tsc --noEmit -p storefront-service/tsconfig.typecheck.json',
  admin: 'npx tsc --noEmit -p admin-service/tsconfig.typecheck.json',
  business: 'npx tsc --noEmit -p business-service/tsconfig.typecheck.json',
  showcase: 'npx tsc --noEmit -p showcase-service/tsconfig.typecheck.json',
  'store-core': 'npx tsc --noEmit -p infra/shared/store-core/tsconfig.typecheck.json',
  messaging: 'npm --prefix messaging-service run typecheck',
  documents: 'npm --prefix document-service run typecheck',
  'public-api': 'npm --prefix public-api-service run typecheck',
  mobile: 'npm --prefix mobile-service run typecheck',
  'ai-gateway': ['ai-gateway-service', 'npm --prefix ai-gateway-service run typecheck'],
  'mobile-app': ['mobile-service/client', 'npm --prefix mobile-service/client run typecheck'],
  cli: 'npx tsc --noEmit -p infra/shared/cli/tsconfig.json',
}
export const svcLint = dirs => `npx eslint --no-eslintrc -c infra/.eslintrc.services.cjs --ext .ts ${dirs}`
export const LINT = {
  controller: 'npx next lint controller-service --dir src',
  storefront: 'npx next lint storefront-service',
  admin: 'npx next lint admin-service',
  business: 'npx next lint business-service',
  showcase: 'npx next lint showcase-service',
  'store-core': 'npx next lint controller-service --dir ../infra/shared/store-core/src',
  messaging: svcLint('messaging-service/src'),
  documents: svcLint('document-service/src'),
  'public-api': svcLint('public-api-service/src'),
  mobile: svcLint('mobile-service/src'),
  'ai-gateway': svcLint('ai-gateway-service/gateway/src ai-gateway-service/sdk'),
  'api-manifest': 'npm run cli:check',
  'api-test-mirror': 'node infra/scripts/check-api-test-mirror.mjs',
}
export const SERVICE_UNIT = {
  messaging: 'npm --prefix messaging-service test',
  documents: 'npm --prefix document-service test',
  'public-api': 'npm --prefix public-api-service test',
  mobile: 'npm --prefix mobile-service test',
  'ai-gateway': ['ai-gateway-service', 'npm --prefix ai-gateway-service test'],
}
export const RTL_APPS = ['store-core', 'storefront', 'admin', 'business', 'controller', 'showcase']
export const RATCHETS = 'npm run check:component-tests && npm run check:route-tests && npm run check:theme-classes && node infra/scripts/component-owners.mjs --check && node infra/scripts/component-anchors.mjs --check && npm run check:ai-routing'
export const VITEST = 'npx vitest run --config infra/vitest.config.ts --maxWorkers=4 --passWithNoTests'

export function pick(table, list, what) {
  const names = !list || list === 'all' ? Object.keys(table) : list.split(',').map(s => s.trim()).filter(Boolean)
  for (const n of names) if (!table[n]) die(`unknown ${what} "${n}"; one of: ${Object.keys(table).join(', ')}`)
  return names
}
export const projects = list => list.map(p => `--project ${p}`).join(' ')

export async function cmdCheck(a) {
  const branch = checkBranch(a[0])
  const steps = []
  const val = i => (a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : null)
  let quiet = true
  for (let i = 1; i < a.length; i++) {
    const f = a[i]
    const v = val(i)
    if (v) i++
    switch (f) {
      case '--tsc': for (const n of pick(TSC, v, 'app')) steps.push({ name: `tsc ${n}`, ...(Array.isArray(TSC[n]) ? { sub: TSC[n][0], run: TSC[n][1] } : { run: TSC[n] }) }); break
      case '--lint': for (const n of pick(LINT, v, 'lint')) steps.push({ name: `lint ${n}`, run: LINT[n] }); break
      case '--unit': {
        if (!v) die('--unit needs files or folders, comma-separated')
        // Each path runs under the config that includes it (the default one skips integration-tests/), and without
        // --passWithNoTests: explicit paths that run no test fail.
        const by = { unit: [], rtl: [], db: [] }
        for (const f of v.split(',')) by[/(^|\/)integration-tests\/api-db(\/|$)/.test(f) ? 'db' : /(^|\/)integration-tests(\/|$)/.test(f) ? 'rtl' : 'unit'].push(f)
        if (by.unit.length) steps.push({ name: 'unit', run: `npx vitest run --config infra/vitest.config.ts --maxWorkers=4 ${by.unit.join(' ')}` })
        if (by.rtl.length) steps.push({ name: 'unit (integration config)', run: `npx vitest run --config infra/vitest.integration.config.ts --maxWorkers=4 ${by.rtl.join(' ')}` })
        if (by.db.length) steps.push({ name: 'unit (real-DB config)', db: true, run: `npx vitest run --config infra/vitest.db.config.ts ${by.db.join(' ')}`, env: { API_DB: '1' } })
        break
      }
      case '--unit-project': {
        if (!v) die('--unit-project needs project names')
        const names = v.split(',')
        const root = names.filter(n => !SERVICE_UNIT[n])
        if (root.length) steps.push({ name: `unit ${root.join(',')}`, run: `${VITEST} ${projects(root)}` })
        for (const n of names.filter(n => SERVICE_UNIT[n])) steps.push({ name: `unit ${n}`, ...(Array.isArray(SERVICE_UNIT[n]) ? { sub: SERVICE_UNIT[n][0], run: SERVICE_UNIT[n][1] } : { run: SERVICE_UNIT[n] }) })
        break
      }
      case '--unit-all': steps.push({ name: 'unit all', run: VITEST }); break
      case '--integration': case '--rtl': case '--db': {
        const apps = v ? v.split(',') : []
        for (const n of apps) if (!RTL_APPS.includes(n)) die(`unknown app "${n}"; one of: ${RTL_APPS.join(', ')}`)
        if (f !== '--db') steps.push({ name: `integration (RTL)${apps.length ? ` ${apps}` : ''}`, run: `npx vitest run --config infra/vitest.integration.config.ts --maxWorkers=4 --passWithNoTests ${projects(apps)}` })
        if (f !== '--rtl') steps.push({ name: `API tests (real DB)${apps.length ? ` ${apps}` : ''}`, db: true, run: `npx vitest run --config infra/vitest.db.config.ts --passWithNoTests ${projects(apps)}`, env: { API_DB: '1' } })
        break
      }
      case '--conventions': steps.push({ name: 'conventions', run: 'node infra/scripts/check-conventions.mjs', light: true }); break
      case '--i18n': steps.push({ name: 'i18n', run: 'node infra/scripts/i18n-check.mjs', light: true }); break
      case '--ratchets': steps.push({ name: 'ratchets', run: RATCHETS, light: true }); break
      case '--ci':
        for (const n of Object.keys(TSC).filter(n => n !== 'mobile-app' && n !== 'ai-gateway')) steps.push({ name: `tsc ${n}`, run: TSC[n] })
        for (const n of Object.keys(LINT)) steps.push({ name: `lint ${n}`, run: LINT[n] })
        steps.push({ name: 'unit all', run: VITEST })
        steps.push({ name: 'integration (RTL)', run: 'npx vitest run --config infra/vitest.integration.config.ts --maxWorkers=4 --passWithNoTests' })
        steps.push({ name: 'API tests (real DB)', db: true, run: 'npx vitest run --config infra/vitest.db.config.ts --passWithNoTests', env: { API_DB: '1' } })
        steps.push({ name: 'conventions', run: 'node infra/scripts/check-conventions.mjs', light: true }, { name: 'i18n', run: 'node infra/scripts/i18n-check.mjs', light: true }, { name: 'ratchets', run: RATCHETS, light: true })
        break
      case '--quiet': if (v) i--; break
      case '--verbose': quiet = false; if (v) i--; break
      default: die(`unknown option ${f}`)
    }
  }
  if (!steps.length) die('nothing to check: give --tsc, --lint, --unit, --unit-project, --unit-all, --integration, --rtl, --db, --conventions, --i18n, --ratchets or --ci')
  await sync(branch, { quiet })
  // Held over every step: a second run on the branch would else move the copy between two of them.
  const hold = await lockOrSay(`w-${slugOf(branch)}`, { shared: true, wait: 3600 }, `… waiting: ${branch}'s copy is being synced`)
  const { sha = '' } = readJson(stateFile(branch), {})
  const logs = `${ROOT}/logs/${slugOf(branch)}`
  fs.mkdirSync(logs, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const results = []
  for (const s of steps) {
    if (stopping) break
    const t = Date.now()
    const logFile = `${logs}/${stamp}-${s.name.replace(/[^A-Za-z0-9]+/g, '_')}.log`
    log(`\n━━ ${s.name}: ${s.run}`)
    if (s.sub) await subInstall(branch, s.sub)
    let env = { ...(s.env || {}) }
    let releaseDb = () => {}
    if (s.db) { const d = await freshTestDb(branch); env = { ...env, ...d.env }; releaseDb = d.release }
    let code
    try { code = await job(branch, s.run, { env, heavy: !s.light, logFile, quiet, name: s.name }) } finally { releaseDb() }
    results.push({ name: s.name, code, ms: Date.now() - t, logFile })
    if (quiet && code !== 0) {
      const lines = fs.readFileSync(logFile, 'utf8').trimEnd().split('\n')
      log(lines.slice(-120).join('\n').replace(/\x1b\[[0-9;]*m/g, ''))
    }
  }
  hold()
  log(`\n━━ ${branch} @ ${sha.slice(0, 12)}`)
  for (const r of results) log(`${r.code === 0 ? 'PASS' : 'FAIL'}  ${r.name.padEnd(34)} ${mins(r.ms).padStart(7)}  ${r.code === 0 ? '' : r.logFile}`)
  return results.every(r => r.code === 0) ? 0 : 1
}
