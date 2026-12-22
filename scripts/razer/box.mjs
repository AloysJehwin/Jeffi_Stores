// The Razer box's half of the runner (README.md). run.mjs ships this file by its hash and runs it over ssh, so a
// laptop's copy is always the one that runs. Everything lives under /data/jeffi-runs: the root disk is near kubelet's
// image-cleanup line. Never touches the test store's containers or databases, nor anything this runner did not start.
import { spawn, spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const ROOT = '/data/jeffi-runs'
const MIRROR = `${ROOT}/mirror.git`
const REPO = 'https://github.com/AloysJehwin/Jeffi_Stores.git'
const SECRET = `${ROOT}/secret`
const TOOLS = `${ROOT}/tools`
const SLOTS = 3
const PG = { name: 'jeffi-runs-pg', port: 15432, image: 'pgvector/pgvector:pg16' }
const REDIS = { name: 'jeffi-runs-redis', port: 16379, image: 'redis:7-alpine' }
const PG_URL = db => `postgresql://jeffi:jeffi@127.0.0.1:${PG.port}/${db}`
const EDGE = 13000 // the test store's Traefik on the box
const ROOT_DOMAIN = 'jeffistores.in'
const SLUG = 'teststore'
const HOSTS = { storefront: SLUG, admin: `admin-${SLUG}`, business: `${SLUG}.business`, controller: `controller-${SLUG}` }
const CERT_HOSTS = new Set([HOSTS.admin, HOSTS.controller].map(h => `${h}.${ROOT_DOMAIN}`))
const MAILPIT = 'http://127.0.0.1:13025'
const OWNER = 'owner@example.com'
const PLAYWRIGHT = '1.65.1'
const PREVIEW_IDLE_MIN = 30
const PREVIEW_MAX = 3
const PREVIEW_MEM = '5g'
const PREVIEW_IMAGE = 'node:22-bookworm-slim'
const APP_PORT = { storefront: 3010, admin: 3011, business: 3012, controller: 3013, showcase: 3014 }

const JOB_ENV = {
  NODE_OPTIONS: '--max-old-space-size=6144',
  VITEST_MAX_WORKERS: '4',
  TMPDIR: `${ROOT}/tmp`,
  npm_config_cache: `${ROOT}/npm-cache`,
  npm_config_update_notifier: 'false',
  XDG_CACHE_HOME: `${ROOT}/cache`,
  PLAYWRIGHT_BROWSERS_PATH: `${ROOT}/ms-playwright`,
  NEXT_TELEMETRY_DISABLED: '1',
  NO_COLOR: '1',
}

// ── small helpers ──────────────────────────────────────────────────────────────────────────────────────────────────
const log = (...a) => console.error(...a)
const die = (msg, code = 2) => { log(msg); process.exit(code) }
const sleep = ms => new Promise(r => setTimeout(r, ms))
const sh = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', ...opts })
const ok = (cmd, args, opts) => { const r = sh(cmd, args, opts); if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')}: ${(r.stderr || r.stdout || '').trim().slice(-800)}`); return (r.stdout || '').trim() }
const git = (args, opts) => ok('git', args, opts)
const docker = args => sh('sudo', ['-n', 'docker', ...args])
const slugOf = b => b.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '')
const wtOf = b => `${ROOT}/w/${slugOf(b)}`
const stateFile = b => `${ROOT}/state/${slugOf(b)}.json`
const readJson = (f, d = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return d } }
const writeJson = (f, v, mode) => { fs.writeFileSync(`${f}.tmp${process.pid}`, JSON.stringify(v, null, 1), { mode }); fs.renameSync(`${f}.tmp${process.pid}`, f) }
const hashFile = f => fs.existsSync(f) ? crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex') : null
const mins = ms => (ms < 60000 ? `${Math.round(ms / 1000)}s` : `${Math.floor(ms / 60000)}m${String(Math.round((ms % 60000) / 1000)).padStart(2, '0')}s`)
const memAvailableGb = () => Number(/MemAvailable:\s+(\d+)/.exec(fs.readFileSync('/proc/meminfo', 'utf8'))?.[1] ?? 0) / 1048576

function checkBranch(b) {
  if (!b) die('a branch is needed')
  b = b.replace(/^origin\//, '').replace(/^refs\/heads\//, '')
  if (!/^[A-Za-z0-9._/-]+$/.test(b) || b.includes('..') || b.startsWith('-')) die(`not a branch name: ${b}`)
  return b
}

function layout() {
  for (const d of ['locks', 'logs', 'w', 'tmp', 'npm-cache', 'cache', 'state', 'shots', 'previews']) fs.mkdirSync(`${ROOT}/${d}`, { recursive: true })
  fs.mkdirSync(SECRET, { recursive: true, mode: 0o700 })
  fs.chmodSync(SECRET, 0o700)
}

// ── locks: flock held by a child that lives as long as our pipe to it, so a dead runner never keeps one ───────────
function lock(name, { shared = false, wait = 3600, tryOnly = false } = {}) {
  const args = [shared ? '-s' : '-x', ...(tryOnly ? ['-n', '-E', '75'] : ['-w', String(wait), '-E', '75']), `${ROOT}/locks/${name}.lock`, 'sh', '-c', 'echo locked; exec cat >/dev/null']
  const p = spawn('flock', args, { stdio: ['pipe', 'pipe', 'ignore'] })
  return new Promise(resolve => {
    p.stdout.once('data', () => resolve(() => p.stdin.end()))
    p.once('exit', () => resolve(null))
  })
}

async function lockOrSay(name, opts, waiting) {
  for (let i = 0; i < 5; i++) {
    const quick = await lock(name, { ...opts, tryOnly: true })
    if (quick) return quick
    await sleep(150) // a lock let go a moment ago takes a moment to free
  }
  log(waiting)
  const held = await lock(name, opts)
  if (!held) die(`gave up waiting for ${name}`, 1)
  return held
}

// A heavy job takes one of SLOTS slots, and waits while the box has under 5 GB free.
async function slot() {
  let said = false
  for (;;) {
    if (memAvailableGb() >= 5) {
      for (let i = 0; i < SLOTS; i++) {
        const release = await lock(`slot-${i}`, { tryOnly: true })
        if (release) return release
      }
    }
    if (!said) { log(`… waiting: ${SLOTS} heavy jobs are running or under 5 GB is free (${memAvailableGb().toFixed(1)} GB)`); said = true }
    await sleep(5000)
  }
}

// The laptop holds our stdin open; when its ssh goes away we get EOF and stop what we started.
const children = new Set()
let stopping = false
function watchLaptop() {
  process.stdin.on('data', () => {})
  process.stdin.on('end', () => stopAll('the laptop went away'))
  process.stdin.on('error', () => stopAll('the laptop went away'))
  for (const s of ['SIGTERM', 'SIGHUP', 'SIGINT']) process.on(s, () => stopAll(s))
}
function stopAll(why) {
  if (stopping) return
  stopping = true
  if (children.size) log(`stopping (${why})`)
  for (const c of children) { try { process.kill(-c.pid, 'SIGTERM') } catch {} }
  setTimeout(() => { for (const c of children) { try { process.kill(-c.pid, 'SIGKILL') } catch {} } process.exit(130) }, 8000).unref()
  if (!children.size) process.exit(130)
}

// Runs a shell command in its own process group; tees to a log when asked; resolves to its exit code.
function exec(script, { cwd, env = {}, logFile, quiet = false, nice = true } = {}) {
  const argv = nice ? ['nice', ['-n', '10', 'ionice', '-c2', '-n7', 'bash', '-c', script]] : ['bash', ['-c', script]]
  const child = spawn(argv[0], argv[1], { cwd, env: { ...process.env, ...JOB_ENV, ...env }, stdio: ['ignore', 'pipe', 'pipe'], detached: true })
  children.add(child)
  const out = logFile ? fs.createWriteStream(logFile) : null
  const pass = (stream, to) => stream.on('data', d => { out?.write(d); if (!quiet) to.write(d) })
  pass(child.stdout, process.stdout)
  pass(child.stderr, process.stderr)
  return new Promise(resolve => child.on('close', code => { children.delete(child); out?.end(); resolve(code ?? 1) }))
}

// ── sync: bare mirror + one worktree per branch, reset to origin/<branch> ─────────────────────────────────────────
function ensureMirror() {
  if (fs.existsSync(`${MIRROR}/HEAD`)) return
  git(['init', '-q', '--bare', MIRROR])
  git(['-C', MIRROR, 'remote', 'add', 'origin', REPO])
  git(['-C', MIRROR, 'config', 'remote.origin.fetch', '+refs/heads/*:refs/remotes/origin/*'])
  git(['-C', MIRROR, 'config', 'gc.auto', '0'])
}

async function fetchBranch(branch) {
  const release = await lockOrSay('mirror', { wait: 900 }, '… waiting for another fetch')
  try {
    ensureMirror()
    const refs = [...new Set([branch, 'main', 'feat/feature-release'])].map(b => `+refs/heads/${b}:refs/remotes/origin/${b}`)
    let r = sh('git', ['-C', MIRROR, 'fetch', '-q', '--no-tags', 'origin', ...refs])
    if (r.status !== 0 && /couldn't find remote ref/.test(r.stderr)) {
      r = sh('git', ['-C', MIRROR, 'fetch', '-q', '--no-tags', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`])
      if (r.status !== 0) die(`${branch} is not on GitHub: push it first (${r.stderr.trim().split('\n').pop()})`, 1)
    } else if (r.status !== 0) die(`fetch failed: ${r.stderr.trim()}`, 1)
    // check-conventions takes its base from these names; worktrees are detached, so moving them is safe.
    for (const b of ['main', 'feat/feature-release']) sh('git', ['-C', MIRROR, 'update-ref', `refs/heads/${b}`, `refs/remotes/origin/${b}`])
    return git(['-C', MIRROR, 'rev-parse', `refs/remotes/origin/${branch}`])
  } finally { release() }
}

async function npmCi(dir, label, { quiet } = {}) {
  const t = Date.now()
  log(`… npm ci${label ? ` (${label})` : ''}`)
  const code = await exec('npm ci --no-audit --no-fund --prefer-offline --loglevel=error', { cwd: dir, quiet, nice: true })
  if (code !== 0) die(`npm ci failed in ${dir}`, 1)
  return Date.now() - t
}

/** Brings the branch's copy to origin/<branch>; npm ci only when its package-lock.json changed. */
async function sync(branch, { quiet = false } = {}) {
  layout()
  const wt = wtOf(branch)
  const release = await lockOrSay(`w-${slugOf(branch)}`, { wait: 3600 }, `… waiting: a job is running in ${branch}'s copy`)
  try {
    const sha = await fetchBranch(branch)
    if (!fs.existsSync(`${wt}/.git`)) {
      const m = await lockOrSay('mirror', { wait: 900 }, '… waiting for the mirror')
      try {
        sh('git', ['-C', MIRROR, 'worktree', 'prune'])
        fs.rmSync(wt, { recursive: true, force: true })
        git(['-C', MIRROR, 'worktree', 'add', '-q', '--detach', wt, sha])
      } finally { m() }
    } else {
      git(['-C', wt, 'reset', '-q', '--hard', sha])
      git(['-C', wt, 'clean', '-fdq'])
    }
    const st = readJson(stateFile(branch), {})
    const lockHash = hashFile(`${wt}/package-lock.json`)
    let ci = 'up to date'
    if (st.lockHash !== lockHash || !fs.existsSync(`${wt}/node_modules/.package-lock.json`)) {
      writeJson(stateFile(branch), { ...st, lockHash: null })
      ci = `ran in ${mins(await npmCi(wt, '', { quiet }))}`
    }
    writeJson(stateFile(branch), { ...st, branch, sha, lockHash, syncedAt: new Date().toISOString() })
    log(`synced ${branch} @ ${sha.slice(0, 12)} → ${wt} (npm ci ${ci})`)
    return { wt, sha }
  } finally { release() }
}

// A nested lock file (ai-platform, mobile-service/client) gets its own npm ci, again only when it changed.
async function subInstall(branch, sub) {
  const wt = wtOf(branch)
  const st = readJson(stateFile(branch), {})
  const h = hashFile(`${wt}/${sub}/package-lock.json`)
  if (st.sub?.[sub] === h && fs.existsSync(`${wt}/${sub}/node_modules`)) return
  await npmCi(`${wt}/${sub}`, sub)
  writeJson(stateFile(branch), { ...readJson(stateFile(branch), {}), sub: { ...(st.sub || {}), [sub]: h } })
}

// ── run ────────────────────────────────────────────────────────────────────────────────────────────────────────────
async function job(branch, script, { env = {}, heavy = true, logFile, quiet } = {}) {
  const wt = wtOf(branch)
  const shared = await lockOrSay(`w-${slugOf(branch)}`, { shared: true, wait: 3600 }, `… waiting: ${branch}'s copy is being synced`)
  const free = heavy ? await slot() : () => {}
  try {
    return await exec(script, { cwd: wt, env, logFile, quiet })
  } finally { free(); shared() }
}

async function cmdRun(a) {
  const i = a.indexOf('--')
  if (i < 0 || i === a.length - 1) die('usage: run <branch> [--no-sync] [--db] [--redis] [--light] -- <command…>')
  const opts = a.slice(1, i)
  const branch = checkBranch(a[0])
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
async function ensureServices() {
  const state = name => docker(['inspect', '-f', '{{.State.Status}}', name]).stdout?.trim()
  const pgState = state(PG.name)
  if (!pgState) {
    fs.mkdirSync(`${ROOT}/pg`, { recursive: true })
    const r = docker(['run', '-d', '--name', PG.name, '--label', 'jeffi-runs=1', '--network', 'host', '--shm-size', '256m', '-m', '2g',
      '-e', 'POSTGRES_USER=jeffi', '-e', 'POSTGRES_PASSWORD=jeffi', '-e', 'POSTGRES_DB=postgres', '-v', `${ROOT}/pg:/var/lib/postgresql/data`, PG.image,
      'postgres', '-c', `port=${PG.port}`, '-c', 'listen_addresses=127.0.0.1', '-c', 'fsync=off', '-c', 'synchronous_commit=off', '-c', 'full_page_writes=off', '-c', 'max_connections=200'])
    if (r.status !== 0) die(`could not start ${PG.name}: ${r.stderr}`, 1)
  } else if (pgState !== 'running') docker(['start', PG.name])
  const rState = state(REDIS.name)
  if (!rState) {
    const r = docker(['run', '-d', '--name', REDIS.name, '--label', 'jeffi-runs=1', '--network', 'host', '-m', '256m', REDIS.image,
      'redis-server', '--port', String(REDIS.port), '--bind', '127.0.0.1', '--save', '', '--appendonly', 'no', '--maxmemory', '192mb'])
    if (r.status !== 0) die(`could not start ${REDIS.name}: ${r.stderr}`, 1)
  } else if (rState !== 'running') docker(['start', REDIS.name])
  for (let i = 0; i < 60; i++) {
    if (docker(['exec', PG.name, 'pg_isready', '-q', '-h', '127.0.0.1', '-p', String(PG.port), '-U', 'jeffi']).status === 0) return
    await sleep(1000)
  }
  die(`${PG.name} did not become ready`, 1)
}

const psql = (db, args, opts = {}) => sh('psql', ['-h', '127.0.0.1', '-p', String(PG.port), '-U', 'jeffi', '-d', db, '-X', ...args], { env: { ...process.env, PGPASSWORD: 'jeffi' }, ...opts })
const psqlOk = (db, sql) => { const r = psql(db, ['-v', 'ON_ERROR_STOP=1', '-qAtc', sql]); if (r.status !== 0) throw new Error(r.stderr.trim()); return r.stdout.trim() }

/** jeffi_test made fresh from a template of the branch's schema (CI's order: scripts/db-files.mjs, then the seed).
 *  The tests insist on that exact name, so DB runs take turns. */
async function freshTestDb(branch) {
  await ensureServices()
  const wt = wtOf(branch)
  const release = await lockOrSay('db', { wait: 5400 }, '… waiting: another branch is using jeffi_test')
  try {
    const files = ['platform', 'control-plane'].flatMap(set => ok('node', ['scripts/db-files.mjs', set], { cwd: wt }).split(/\s+/).filter(Boolean))
    const seed = 'scripts/seed-test-db.sql'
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
const TSC = {
  controller: 'npx tsc --noEmit -p controller-service/tsconfig.typecheck.json',
  storefront: 'npx tsc --noEmit -p storefront-service/tsconfig.typecheck.json',
  admin: 'npx tsc --noEmit -p admin-service/tsconfig.typecheck.json',
  business: 'npx tsc --noEmit -p business-service/tsconfig.typecheck.json',
  showcase: 'npx tsc --noEmit -p showcase-service/tsconfig.typecheck.json',
  'store-core': 'npx tsc --noEmit -p packages/store-core/tsconfig.typecheck.json',
  messaging: 'npm --prefix messaging-service run typecheck',
  documents: 'npm --prefix document-service run typecheck',
  'public-api': 'npm --prefix public-api-service run typecheck',
  mobile: 'npm --prefix mobile-service run typecheck',
  'ai-gateway': ['ai-platform', 'npm --prefix ai-platform run typecheck'],
  'mobile-app': ['mobile-service/client', 'npm --prefix mobile-service/client run typecheck'],
  cli: 'npx tsc --noEmit -p packages/cli/tsconfig.json',
}
const svcLint = dirs => `npx eslint --no-eslintrc -c .eslintrc.services.cjs --ext .ts ${dirs}`
const LINT = {
  controller: 'npx next lint controller-service --dir src',
  storefront: 'npx next lint storefront-service',
  admin: 'npx next lint admin-service',
  business: 'npx next lint business-service',
  showcase: 'npx next lint showcase-service',
  'store-core': 'npx next lint controller-service --dir ../packages/store-core/src',
  messaging: svcLint('messaging-service/src'),
  documents: svcLint('document-service/src'),
  'public-api': svcLint('public-api-service/src'),
  mobile: svcLint('mobile-service/src'),
  'ai-gateway': svcLint('ai-platform/gateway/src ai-platform/sdk'),
  'api-manifest': 'npm run cli:check',
  'api-test-mirror': 'node scripts/check-api-test-mirror.mjs',
}
const SERVICE_UNIT = {
  messaging: 'npm --prefix messaging-service test',
  documents: 'npm --prefix document-service test',
  'public-api': 'npm --prefix public-api-service test',
  mobile: 'npm --prefix mobile-service test',
  'ai-gateway': ['ai-platform', 'npm --prefix ai-platform test'],
}
const RTL_APPS = ['store-core', 'storefront', 'admin', 'business', 'controller', 'showcase']
const RATCHETS = 'npm run check:component-tests && npm run check:route-tests && npm run check:theme-classes && node scripts/component-owners.mjs --check && node scripts/component-anchors.mjs --check && npm run check:ai-routing'
const VITEST = 'npx vitest run --maxWorkers=4 --passWithNoTests'

function pick(table, list, what) {
  const names = !list || list === 'all' ? Object.keys(table) : list.split(',').map(s => s.trim()).filter(Boolean)
  for (const n of names) if (!table[n]) die(`unknown ${what} "${n}"; one of: ${Object.keys(table).join(', ')}`)
  return names
}
const projects = list => list.map(p => `--project ${p}`).join(' ')

async function cmdCheck(a) {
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
      case '--unit': if (!v) die('--unit needs files or folders, comma-separated'); steps.push({ name: 'unit', run: `${VITEST} ${v.split(',').join(' ')}` }); break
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
        if (f !== '--db') steps.push({ name: `integration (RTL)${apps.length ? ` ${apps}` : ''}`, run: `npx vitest run --config vitest.integration.config.ts --maxWorkers=4 --passWithNoTests ${projects(apps)}` })
        if (f !== '--rtl') steps.push({ name: `API tests (real DB)${apps.length ? ` ${apps}` : ''}`, db: true, run: `npx vitest run --config vitest.db.config.ts --passWithNoTests ${projects(apps)}`, env: { API_DB: '1' } })
        break
      }
      case '--conventions': steps.push({ name: 'conventions', run: 'node scripts/check-conventions.mjs', light: true }); break
      case '--i18n': steps.push({ name: 'i18n', run: 'node scripts/i18n-check.mjs', light: true }); break
      case '--ratchets': steps.push({ name: 'ratchets', run: RATCHETS, light: true }); break
      case '--ci':
        for (const n of Object.keys(TSC).filter(n => n !== 'mobile-app' && n !== 'ai-gateway')) steps.push({ name: `tsc ${n}`, run: TSC[n] })
        for (const n of Object.keys(LINT)) steps.push({ name: `lint ${n}`, run: LINT[n] })
        steps.push({ name: 'unit all', run: VITEST })
        steps.push({ name: 'integration (RTL)', run: 'npx vitest run --config vitest.integration.config.ts --maxWorkers=4 --passWithNoTests' })
        steps.push({ name: 'API tests (real DB)', db: true, run: 'npx vitest run --config vitest.db.config.ts --passWithNoTests', env: { API_DB: '1' } })
        steps.push({ name: 'conventions', run: 'node scripts/check-conventions.mjs', light: true }, { name: 'i18n', run: 'node scripts/i18n-check.mjs', light: true }, { name: 'ratchets', run: RATCHETS, light: true })
        break
      case '--quiet': if (v) i--; break
      case '--verbose': quiet = false; if (v) i--; break
      default: die(`unknown option ${f}`)
    }
  }
  if (!steps.length) die('nothing to check: give --tsc, --lint, --unit, --unit-project, --unit-all, --integration, --rtl, --db, --conventions, --i18n, --ratchets or --ci')
  const { sha } = await sync(branch, { quiet })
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
    try { code = await job(branch, s.run, { env, heavy: !s.light, logFile, quiet }) } finally { releaseDb() }
    results.push({ name: s.name, code, ms: Date.now() - t, logFile })
    if (quiet && code !== 0) {
      const lines = fs.readFileSync(logFile, 'utf8').trimEnd().split('\n')
      log(lines.slice(-120).join('\n').replace(/\x1b\[[0-9;]*m/g, ''))
    }
  }
  log(`\n━━ ${branch} @ ${sha.slice(0, 12)}`)
  for (const r of results) log(`${r.code === 0 ? 'PASS' : 'FAIL'}  ${r.name.padEnd(34)} ${mins(r.ms).padStart(7)}  ${r.code === 0 ? '' : r.logFile}`)
  return results.every(r => r.code === 0) ? 0 : 1
}

// ── the local edge: https for the test store's hosts on the box, as live's edge would, cert header included ─────────
function edgeTls() {
  const key = `${SECRET}/edge.key`, crt = `${SECRET}/edge.pem`
  if (!fs.existsSync(crt)) {
    ok('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', key, '-out', crt, '-days', '3650',
      '-subj', '/CN=jeffi-runs-edge', '-addext', `subjectAltName=DNS:*.${ROOT_DOMAIN},DNS:*.business.${ROOT_DOMAIN}`])
    fs.chmodSync(key, 0o600)
  }
  return { key: fs.readFileSync(key), cert: fs.readFileSync(crt) }
}

// The owner's client certificate, public part only, as the headers live's edge passes on. Read on the box, kept on the
// box (mode 600), never printed.
function ownerCertHeaders(refresh = false) {
  const f = `${SECRET}/owner-cert.json`
  const cached = readJson(f)
  if (cached && !refresh && Date.now() - cached.at < 86400000) return cached.headers
  const r = spawnSync('sudo', ['-n', '/usr/local/sbin/test-store', 'certificate'], { maxBuffer: 1 << 22 })
  const pass = /password:\s*(\S+)/.exec(r.stderr.toString())?.[1]
  if (r.status !== 0 || !pass || !r.stdout.length) throw new Error('could not read the owner certificate (sudo test-store certificate)')
  let pem = ''
  for (const extra of [[], ['-legacy']]) {
    const o = spawnSync('openssl', ['pkcs12', ...extra, '-nokeys', '-clcerts', '-passin', 'env:P12'], { input: r.stdout, env: { ...process.env, P12: pass } })
    if (o.status === 0) { pem = o.stdout.toString(); break }
  }
  if (!pem) throw new Error('could not open the owner certificate')
  const x = new crypto.X509Certificate(pem)
  const cn = /CN=([^\n,]+)/.exec(x.subject)?.[1] ?? OWNER
  const headers = {
    'x-forwarded-tls-client-cert': x.raw.toString('base64').replace(/\+/g, '%2B'),
    'x-forwarded-tls-client-cert-info': encodeURIComponent(`Subject="CN=${cn}";SerialNumber="${BigInt(`0x${x.serialNumber}`)}"`),
  }
  writeJson(f, { at: Date.now(), headers }, 0o600)
  return headers
}

/** https://<test store host> → the box's edge (or a preview's port), with the forwarded headers live's edge adds. */
async function startEdge({ routes = {}, onUse } = {}) {
  const certHeaders = ownerCertHeaders()
  const target = host => routes[host] ?? EDGE
  const fwd = (req, host) => {
    const h = { ...req.headers }
    for (const k of Object.keys(h)) if (k.startsWith('x-forwarded-') || k === 'x-real-ip') delete h[k]
    Object.assign(h, { 'x-forwarded-proto': 'https', 'x-forwarded-port': '443', 'x-forwarded-host': host, 'x-forwarded-for': '127.0.0.1', 'x-real-ip': '127.0.0.1' })
    if (CERT_HOSTS.has(host)) Object.assign(h, certHeaders)
    return h
  }
  const server = https.createServer(edgeTls(), (req, res) => {
    const host = (req.headers.host || '').split(':')[0]
    onUse?.(host)
    const up = http.request({ host: '127.0.0.1', port: target(host), method: req.method, path: req.url, headers: fwd(req, host) }, r => {
      const headers = { ...r.headers }
      for (const k of ['connection', 'keep-alive', 'transfer-encoding']) delete headers[k]
      res.writeHead(r.statusCode, headers)
      r.pipe(res)
    })
    up.on('error', e => { if (!res.headersSent) res.writeHead(502); res.end(`edge: ${e.message}`) })
    req.pipe(up)
  })
  server.on('upgrade', (req, socket, head) => {
    const host = (req.headers.host || '').split(':')[0]
    const up = net.connect(target(host), '127.0.0.1', () => {
      const h = fwd(req, host)
      up.write(`${req.method} ${req.url} HTTP/1.1\r\n${Object.entries(h).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n`)
      if (head?.length) up.write(head)
      socket.pipe(up).pipe(socket)
    })
    up.on('error', () => socket.destroy())
    socket.on('error', () => up.destroy())
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  return { port: server.address().port, close: () => server.close() }
}

// ── shots: Playwright on the box with the system Chrome ───────────────────────────────────────────────────────────
async function playwright() {
  const want = `${TOOLS}/node_modules/playwright-core/package.json`
  if (readJson(want)?.version !== PLAYWRIGHT) {
    const release = await lockOrSay('tools', { wait: 600 }, '… waiting for the tools install')
    try {
      fs.mkdirSync(TOOLS, { recursive: true })
      writeJson(`${TOOLS}/package.json`, { name: 'jeffi-runs-tools', private: true, dependencies: { 'playwright-core': PLAYWRIGHT } })
      const r = sh('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: TOOLS, env: { ...process.env, ...JOB_ENV } })
      if (r.status !== 0) die(`could not install playwright-core: ${r.stderr}`, 1)
    } finally { release() }
  }
  return createRequire(`${TOOLS}/`)('playwright-core')
}

const DEVICE = {
  375: { width: 375, height: 812, dpr: 3 },
  360: { width: 360, height: 780, dpr: 3 },
  390: { width: 390, height: 844, dpr: 3 },
  412: { width: 412, height: 915, dpr: 2.625 },
  768: { width: 768, height: 1024, dpr: 2 },
}
const UA = w => w < 600
  ? 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Mobile Safari/537.36'
  : 'Mozilla/5.0 (Linux; Android 14; Pixel Tablet) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36'

async function mailCode(email, since) {
  for (let i = 0; i < 60; i++) {
    const r = await fetch(`${MAILPIT}/api/v1/messages?limit=30`).then(x => x.json()).catch(() => null)
    const m = r?.messages?.find(m => m.To?.some(t => t.Address?.toLowerCase() === email.toLowerCase()) && Date.parse(m.Created) >= since - 2000 && /\b\d{6}\b/.test(m.Subject))
    if (m) return /\b(\d{6})\b/.exec(m.Subject)[1]
    await sleep(1000)
  }
  throw new Error(`no sign-in code for ${email} in the box's mailbox`)
}

function totp(secret, at = Date.now()) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = ''
  for (const c of secret.replace(/\s|=/g, '').toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, '0')
  const key = Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30000)))
  const h = crypto.createHmac('sha1', key).update(counter).digest()
  const o = h[h.length - 1] & 15
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1000000).padStart(6, '0')
}
async function freshWindow() { const left = 30 - (Math.floor(Date.now() / 1000) % 30); if (left < 6) await sleep((left + 1) * 1000) }
const mfaFile = `${SECRET}/mfa.json`
const mfaGet = key => readJson(mfaFile, {})[key]
const mfaSet = (key, secret) => writeJson(mfaFile, { ...readJson(mfaFile, {}), [key]: secret }, 0o600)

const runnerOwned = email => /@example\.com$/i.test(email)

/** The store admin's own form: email code from the box's mailbox, then a second factor: the TOTP this runner enrolled,
 *  else a code by email, else a new TOTP (its secret kept on the box). A passkey prompt is passed by "Try another way". */
async function adminSignIn(page, base, email) {
  const key = `${new URL(base).host}|${email}`
  const visible = loc => loc.first().isVisible().catch(() => false)
  const button = name => page.getByRole('button', { name }).filter({ visible: true }).first()
  await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded', timeout: 120000 })
  await page.locator('input[type=email]').fill(email)
  let since = Date.now()
  await page.locator('button[type=submit]').first().click()
  await page.waitForSelector('input[placeholder="000000"]', { timeout: 60000 })
  await page.locator('input[placeholder="000000"]').first().fill(await mailCode(email, since))
  await page.locator('button[type=submit]').first().click()
  let tried = ''
  for (let round = 0; round < 15; round++) {
    await sleep(1500)
    if (!/\/login/.test(new URL(page.url()).pathname)) return
    const text = await page.locator('body').innerText().catch(() => '')
    const enrol = page.locator('#enroll_code')
    if (!runnerOwned(email) && (await visible(enrol) || /choose how to secure your account/i.test(text))) throw new Error(`${email} has no second factor yet; the runner enrols one only on its own accounts (@example.com)`)
    if (await visible(enrol)) {
      const secret = (await page.locator('p:has-text("Enter this secret manually") span.font-mono').first().textContent()).trim()
      mfaSet(key, secret)
      await freshWindow()
      await enrol.fill(totp(secret))
      await button(/confirm and finish setup/i).click()
      await button(/continue to dashboard/i).click({ timeout: 30000 }).catch(() => {})
      continue
    }
    if (await visible(button(/use an authenticator app$/i))) { await button(/use an authenticator app$/i).click(); continue }
    const codeBox = page.locator('input[placeholder="000000"]:visible').first()
    if (await visible(codeBox) && /code sent to|email/i.test(text) && tried === 'email') {
      await codeBox.fill(await mailCode(email, since))
      await button(/verify|continue/i).click()
      tried = 'email-sent'
      continue
    }
    if (await visible(codeBox) && mfaGet(key) && tried !== 'totp') {
      await freshWindow()
      await codeBox.fill(totp(mfaGet(key)))
      await button(/verify|continue/i).click()
      tried = 'totp'
      continue
    }
    if (await visible(button(/try another way/i))) { await button(/try another way/i).click(); continue }
    if (!mfaGet(key) && await visible(button(/send a code to (your )?email/i)) && tried !== 'email') {
      since = Date.now()
      await button(/send a code to (your )?email/i).click()
      tried = 'email'
      continue
    }
    if (mfaGet(key) && await visible(button(/use authenticator code/i))) { await button(/use authenticator code/i).click(); continue }
    throw new Error(`no second factor this runner can use for ${email} (passkey only?); sign in as another member with --as <email>`)
  }
  throw new Error('admin sign-in did not finish')
}

/** The controller's form: email code, then a TOTP (enrolled on first use; its onboarding's other steps are filled or
 *  skipped). Recovery codes it shows are kept beside the TOTP secret. */
async function controllerSignIn(page, base, email) {
  const host = new URL(base).host
  const key = `${host}|${email}`
  await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded', timeout: 120000 })
  await page.locator('#email').fill(email)
  const since = Date.now()
  await page.locator('button[type=submit]').first().click()
  await page.waitForSelector('input[placeholder="000000"]', { timeout: 60000 })
  await page.locator('input[placeholder="000000"]').first().fill(await mailCode(email, since))
  await page.locator('button[type=submit]').first().click()
  for (let round = 0; round < 12; round++) {
    await page.waitForLoadState('domcontentloaded')
    await sleep(1500)
    if (!/^\/(login|controller-login)/.test(new URL(page.url()).pathname)) return
    const text = (await page.locator('main, body').first().innerText().catch(() => '')).toLowerCase()
    const secretEl = page.locator('.font-mono').filter({ hasText: /^[A-Z2-7 ]{16,}$/ }).first()
    const setUp = page.getByRole('button', { name: /set up.*(authenticator|app|totp)/i })
    if (!runnerOwned(email) && (await secretEl.isVisible().catch(() => false) || await setUp.isVisible().catch(() => false))) throw new Error(`${email} has no controller second factor yet; the runner enrols one only on its own accounts (@example.com)`)
    if (await secretEl.isVisible().catch(() => false)) {
      const secret = (await secretEl.textContent()).replace(/\s/g, '')
      mfaSet(key, secret)
      await freshWindow()
      await page.locator('input[placeholder="000000"]:visible').first().fill(totp(secret))
      await page.locator('button[type=submit]:visible').first().click()
      continue
    }
    if (await setUp.isVisible().catch(() => false)) { await setUp.click(); continue }
    const codeBox = page.locator('input[placeholder="000000"]:visible').first()
    if (await codeBox.isVisible().catch(() => false)) {
      const secret = mfaGet(key)
      if (!secret) throw new Error(`${email} already has a second factor on the controller this runner did not set up`)
      await freshWindow()
      await codeBox.fill(totp(secret))
      await page.locator('button[type=submit]:visible').first().click()
      continue
    }
    const name = page.locator('input#name:visible, input[name=name]:visible').first()
    if (await name.isVisible().catch(() => false)) { if (!(await name.inputValue())) await name.fill('Runner'); await page.locator('button[type=submit]:visible').first().click(); continue }
    const codes = page.locator('.font-mono').filter({ hasText: /^[A-Z0-9]{5}-[A-Z0-9]{5}$/ })
    if (await codes.count()) mfaSet(`${key}|recovery`, (await codes.allTextContents()).join(' '))
    const terms = page.locator('input[type=checkbox]:visible')
    for (const c of await terms.all()) await c.check().catch(() => {})
    const next = page.getByRole('button', { name: /skip|later|continue|accept|agree|done|finish|saved/i }).filter({ visible: true }).first()
    if (await next.isVisible().catch(() => false) && await next.isEnabled().catch(() => false)) { await next.click(); continue }
    throw new Error(`controller sign-in stuck at: ${text.slice(0, 200)}`)
  }
  throw new Error('controller sign-in did not finish')
}

const SIGN_IN = { admin: adminSignIn, controller: controllerSignIn }
const LOGIN_PATH = { admin: /^\/login/, controller: /^\/(login|controller-login)/ }

async function cmdShots(a) {
  const o = { widths: '375,360,412,768', dest: `x-${Date.now()}` }
  for (let i = 0; i < a.length; i++) {
    const k = a[i].replace(/^--/, '')
    if (['full', 'no-full', 'fresh-login'].includes(k)) o[k] = true
    else o[k] = a[++i]
  }
  const app = o.app
  if (!HOSTS[app]) die(`--app is one of: ${Object.keys(HOSTS).join(', ')}`)
  if (!o.paths) die('--paths /a,/b is needed')
  const widths = o.widths.split(',').map(Number)
  const paths = o.paths.split(',').map(p => (p.startsWith('/') ? p : `/${p}`))
  const email = o.as || (app === 'controller' ? 'admin@jeffistores.in' : OWNER)
  let base = `https://${HOSTS[app]}.${ROOT_DOMAIN}`
  const routes = {}
  if (o.base?.startsWith('preview:')) {
    const pv = readJson(`${ROOT}/previews/${slugOf(checkBranch(o.base.slice(8)))}-${app}.json`)
    if (!pv || !previewAlive(pv)) die(`no preview of ${o.base.slice(8)} for ${app}: start one with preview <branch> --app ${app}`, 1)
    routes[`${HOSTS[app]}.${ROOT_DOMAIN}`] = pv.port
    touchPreview(pv)
  } else if (o.base) base = o.base.replace(/\/$/, '')
  const dir = `${ROOT}/shots/${o.dest.replace(/[^A-Za-z0-9._-]/g, '')}`
  fs.mkdirSync(dir, { recursive: true })
  const edge = await startEdge({ routes, onUse: h => { const pv = routes[h] && readJson(`${ROOT}/previews/${slugOf(o.base.slice(8))}-${app}.json`); if (pv) touchPreview(pv) } })
  const pw = await playwright()
  const browser = await pw.chromium.launch({ channel: 'chrome', args: [`--host-resolver-rules=MAP *${SLUG}*.${ROOT_DOMAIN} 127.0.0.1:${edge.port}`, '--ignore-certificate-errors'] })
  const stateKey = `${SECRET}/state-${app}-${new URL(base).host}-${email.replace(/[^A-Za-z0-9]/g, '_')}.json`
  const results = []
  try {
    const signedIn = async () => {
      if (!SIGN_IN[app]) return undefined
      if (!o['fresh-login'] && fs.existsSync(stateKey)) return stateKey
      log(`… signing in to ${app} as ${email}`)
      const ctx = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 900 } })
      // No authenticator here: a passkey prompt is refused at once, as when a person cancels it.
      await ctx.addInitScript(() => { if (navigator.credentials) navigator.credentials.get = () => Promise.reject(new DOMException('The operation was cancelled.', 'NotAllowedError')) })
      const page = await ctx.newPage()
      try { await SIGN_IN[app](page, base, email) } catch (e) {
        // Kept on the box: the page may show a second-factor secret.
        const shot = `${ROOT}/logs/signin-${app}-${Date.now()}.png`
        await page.screenshot({ path: shot }).catch(() => {})
        const text = (await page.locator('body').innerText().catch(() => '')).replace(/\b[A-Z2-7]{16,}\b/g, '<secret>').replace(/\s+/g, ' ').slice(0, 600)
        log(`sign-in failed at ${page.url()}: ${text}\n(screenshot on the box: ${shot})`)
        throw e
      }
      await ctx.storageState({ path: stateKey })
      fs.chmodSync(stateKey, 0o600)
      await ctx.close()
      return stateKey
    }
    let storageState = await signedIn()
    for (const w of widths) {
      const d = DEVICE[w] ?? { width: w, height: Math.round(w * 2.16), dpr: 2 }
      const ctx = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: d.width, height: d.height }, deviceScaleFactor: d.dpr, isMobile: true, hasTouch: true, userAgent: UA(w), storageState })
      const page = await ctx.newPage()
      for (const p of paths) {
        const name = `${app}${p === '/' ? '_home' : p.replace(/[^A-Za-z0-9]+/g, '_').replace(/_$/, '')}-${w}.png`
        const t = Date.now()
        let res = null
        try {
          res = await page.goto(base + p, { waitUntil: 'load', timeout: o.base?.startsWith('preview:') ? 240000 : 90000 })
          if (SIGN_IN[app] && LOGIN_PATH[app].test(new URL(page.url()).pathname) && !LOGIN_PATH[app].test(p)) {
            log('… the saved session is gone; signing in again')
            fs.rmSync(stateKey, { force: true })
            storageState = await signedIn()
            await ctx.addCookies(JSON.parse(fs.readFileSync(stateKey, 'utf8')).cookies)
            res = await page.goto(base + p, { waitUntil: 'load', timeout: 90000 })
          }
          await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {})
          const info = await page.evaluate(async () => {
            // Lazy sections load as they scroll into view; then back to the top.
            const step = innerHeight * 0.8
            for (let y = 0; y < Math.min(document.documentElement.scrollHeight, 40000); y += step) { scrollTo(0, y); await new Promise(r => setTimeout(r, 60)) }
            scrollTo(0, 0)
            const vw = document.documentElement.clientWidth
            const wide = []
            // What sticks out past the viewport and is not clipped by an ancestor: the cause of a sideways scroll.
            const clipped = el => { for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) if (/(hidden|clip|auto|scroll)/.test(getComputedStyle(n).overflowX)) return true; return false }
            for (const el of document.documentElement.scrollWidth > vw ? document.querySelectorAll('body *') : []) {
              const r = el.getBoundingClientRect()
              if (r.width && (r.right > vw + 1 || r.left < -1) && getComputedStyle(el).position !== 'fixed' && !clipped(el)) {
                const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 3).join('.') : ''
                wide.push(`${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${cls ? `.${cls}` : ''} (${Math.round(r.left)}→${Math.round(r.right)})`)
                if (wide.length >= 8) break
              }
            }
            // Pages that scroll inside an element (the admin's <main>) are unclipped so a full-page shot has all of it.
            let unclipped = false
            if (document.documentElement.scrollHeight <= innerHeight + 2) {
              const inner = [...document.querySelectorAll('body *')].filter(el => { const s = getComputedStyle(el); return /(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 20 && el.clientHeight > innerHeight * 0.4 })
              for (const el of inner) {
                for (let n = el; n && n !== document.documentElement; n = n.parentElement) Object.assign(n.style, { overflow: 'visible', height: 'auto', maxHeight: 'none' })
                unclipped = true
              }
              if (unclipped) Object.assign(document.documentElement.style, { height: 'auto', overflow: 'visible' })
            }
            return { scrollWidth: document.documentElement.scrollWidth, vw, wide, unclipped, title: document.title }
          })
          await sleep(Number(o.wait || 400))
          await page.screenshot({ path: `${dir}/${name}`, fullPage: !o['no-full'], timeout: 120000 })
          const r = { file: name, path: p, width: w, status: res?.status() ?? null, url: page.url(), ms: Date.now() - t, overflowX: info.scrollWidth > info.vw ? `${info.scrollWidth} > ${info.vw}` : null, wide: info.wide, unclipped: info.unclipped }
          results.push(r)
          log(`${String(r.status).padEnd(4)} ${name.padEnd(46)} ${mins(r.ms).padStart(6)}${r.overflowX ? `  overflow-x ${r.overflowX}: ${info.wide.slice(0, 3).join(', ')}` : ''}${r.url !== base + p ? `  → ${r.url}` : ''}`)
        } catch (e) {
          results.push({ file: null, path: p, width: w, error: String(e.message || e).split('\n')[0] })
          log(`ERR  ${name}: ${String(e.message || e).split('\n')[0]}`)
        }
      }
      await ctx.close()
    }
  } finally {
    await browser.close().catch(() => {})
    edge.close()
    writeJson(`${dir}/shots.json`, { app, base, as: SIGN_IN[app] ? email : undefined, at: new Date().toISOString(), results })
  }
  return results.some(r => r.error) ? 1 : 0
}

// ── preview: the branch's own app (next dev) on the test store's network and settings ────────────────────────────
const PREVIEW_SERVICE = { storefront: 'storefront', admin: 'admin', business: 'business', controller: 'controller' }
const previewFile = (branch, app) => `${ROOT}/previews/${slugOf(branch)}-${app}.json`
const previewName = (branch, app) => `jeffi-runs-pv-${slugOf(branch).slice(0, 40)}-${app}`.toLowerCase()
function previewAlive(pv) { return docker(['inspect', '-f', '{{.State.Running}}', pv.container]).stdout?.trim() === 'true' }
function touchPreview(pv) { try { fs.utimesSync(pv.file, new Date(), new Date()) } catch {} }

function previews() {
  return fs.readdirSync(`${ROOT}/previews`).filter(f => f.endsWith('.json')).map(f => ({ ...readJson(`${ROOT}/previews/${f}`), file: `${ROOT}/previews/${f}`, idleMin: (Date.now() - fs.statSync(`${ROOT}/previews/${f}`).mtimeMs) / 60000 }))
}
function stopPreview(pv, why) {
  docker(['rm', '-f', pv.container])
  fs.rmSync(pv.file, { force: true })
  log(`stopped preview ${pv.branch} ${pv.app}${why ? ` (${why})` : ''}`)
}
function reapPreviews() {
  for (const pv of previews()) {
    if (!previewAlive(pv)) { fs.rmSync(pv.file, { force: true }); continue }
    if (pv.idleMin > PREVIEW_IDLE_MIN) stopPreview(pv, `idle ${Math.round(pv.idleMin)} min`)
  }
}

// The test store's env for that service, read on the box (root-only), passed to docker by path, never printed.
function storeEnvFile(app) {
  const cur = sh('sudo', ['-n', 'cat', '/data/jeffi-test/current']).stdout.trim()
  if (!/^[0-9a-f]{40}$/.test(cur)) die('the test store has no current release', 1)
  const f = `/data/jeffi-test/out/${cur}/${PREVIEW_SERVICE[app]}.env`
  if (sh('sudo', ['-n', 'test', '-s', f]).status !== 0) die(`the test store has no settings for ${app}`, 1)
  return f
}
function storeNetwork(app) {
  const r = docker(['inspect', '-f', '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}', `jeffi-test-${PREVIEW_SERVICE[app]}-1`])
  return r.stdout.trim().split(/\s+/)[0]
}

async function freePort() {
  const s = net.createServer()
  await new Promise(r => s.listen(0, '127.0.0.1', r))
  const p = s.address().port
  await new Promise(r => s.close(r))
  return p
}

async function cmdPreview(a) {
  layout()
  reapPreviews()
  if (a[0] === '--list' || a[0] === 'list') {
    for (const pv of previews()) log(`${pv.branch} ${pv.app} port ${pv.port} ${previewAlive(pv) ? 'running' : 'stopped'}, idle ${Math.round(pv.idleMin)} min`)
    return 0
  }
  const branch = checkBranch(a[0])
  const app = a[a.indexOf('--app') + 1]
  if (!PREVIEW_SERVICE[app] || a.indexOf('--app') < 0) die(`--app is one of: ${Object.keys(PREVIEW_SERVICE).join(', ')}`)
  const file = previewFile(branch, app)
  const existing = readJson(file)
  if (a.includes('--stop')) { if (existing) stopPreview({ ...existing, file }); else log('no such preview'); return 0 }
  if (existing && previewAlive(existing) && !a.includes('--restart')) {
    touchPreview({ file })
    await sync(branch)
    log(`preview of ${branch} (${app}) already up on 127.0.0.1:${existing.port}; synced, next dev picks the change up`)
    log(`shots: --app ${app} --base preview:${branch}`)
    return 0
  }
  if (existing) stopPreview({ ...existing, file })
  const live = previews().filter(previewAlive)
  if (live.length >= PREVIEW_MAX) die(`${PREVIEW_MAX} previews are running (${live.map(p => `${p.branch} ${p.app}`).join('; ')}); stop one with preview <branch> --app <app> --stop`, 1)
  if (memAvailableGb() < 7) die(`only ${memAvailableGb().toFixed(1)} GB free on the box; a preview needs about 5`, 1)
  const { wt, sha } = await sync(branch)
  const envFile = storeEnvFile(app)
  const network = storeNetwork(app)
  if (!network) die('the test store is not running', 1)
  const port = await freePort()
  const name = previewName(branch, app)
  docker(['rm', '-f', name])
  if (!docker(['image', 'inspect', PREVIEW_IMAGE]).stdout?.trim()) {
    log(`… pulling ${PREVIEW_IMAGE}`)
    if (docker(['pull', '-q', PREVIEW_IMAGE]).status !== 0) die(`could not pull ${PREVIEW_IMAGE}`, 1)
  }
  const r = docker(['run', '-d', '--name', name, '--label', 'jeffi-runs=1', '--label', `jeffi-runs.branch=${branch}`,
    '--network', network, '-p', `127.0.0.1:${port}:3000`, '-m', PREVIEW_MEM, '--cpus', '6', '--user', `${process.getuid()}:${process.getgid()}`,
    '--security-opt', 'no-new-privileges:true', '--cap-drop', 'ALL', '--init',
    '--env-file', envFile,
    '-e', 'NODE_ENV=development', '-e', 'PORT=3000', '-e', 'HOSTNAME=0.0.0.0', '-e', 'HOME=/tmp', '-e', 'NEXT_TELEMETRY_DISABLED=1',
    '-e', 'NODE_OPTIONS=--max-old-space-size=4096', '-e', 'IN_PROCESS_CRON=false', '-e', 'JEFFI_PREVIEW=1',
    '-v', `${wt}:/app`, '-v', '/etc/jeffi/test-store/tls/ca.pem:/run/test-store/ca.pem:ro', '-v', 'jeffi-test_tokens:/run/tokens:ro',
    '-w', '/app', PREVIEW_IMAGE, 'npx', 'next', 'dev', '--turbopack', '-H', '0.0.0.0', '-p', '3000', `${app}-service`])
  if (r.status !== 0) die(`could not start the preview: ${r.stderr.trim()}`, 1)
  const pv = { branch, app, sha, port, container: name, startedAt: new Date().toISOString() }
  writeJson(file, pv)
  startReaper()
  log(`… ${app} of ${branch} starting on 127.0.0.1:${port} (next dev)`)
  for (let i = 0; i < 180; i++) {
    if (!previewAlive({ container: name })) { log(docker(['logs', '--tail', '40', name]).stderr); die('the preview stopped', 1) }
    const code = await new Promise(res => http.get({ host: '127.0.0.1', port, path: '/api/ready', headers: { host: `${HOSTS[app]}.${ROOT_DOMAIN}`, 'x-forwarded-proto': 'https' }, timeout: 5000 }, x => { x.resume(); res(x.statusCode) }).on('error', () => res(0)).on('timeout', function () { this.destroy(); res(0) }))
    if (code && code < 500) { log(`preview ready: 127.0.0.1:${port} (/api/ready ${code}); stops after ${PREVIEW_IDLE_MIN} idle minutes`); log(`shots: --app ${app} --base preview:${branch}`); return 0 }
    await sleep(2000)
  }
  log(docker(['logs', '--tail', '40', name]).stdout)
  die('the preview did not answer in 6 minutes', 1)
}

function startReaper() {
  const pidFile = `${ROOT}/previews/.reaper.pid`
  const pid = Number(fs.existsSync(pidFile) ? fs.readFileSync(pidFile, 'utf8') : 0)
  if (pid) { try { process.kill(pid, 0); return } catch {} }
  const c = spawn(process.execPath, [process.argv[1], Buffer.from(JSON.stringify(['_reaper'])).toString('base64')], { detached: true, stdio: 'ignore' })
  fs.writeFileSync(pidFile, String(c.pid))
  c.unref()
}
async function reaper() {
  for (;;) {
    await sleep(60000)
    reapPreviews()
    if (!previews().length) { fs.rmSync(`${ROOT}/previews/.reaper.pid`, { force: true }); process.exit(0) }
  }
}

// ── status / clean ────────────────────────────────────────────────────────────────────────────────────────────────
function cmdStatus() {
  layout()
  reapPreviews()
  const df = p => sh('df', ['-h', '--output=avail,pcent', p]).stdout.trim().split('\n')[1]?.trim()
  log(`box: ${memAvailableGb().toFixed(1)} GB free memory, load ${os.loadavg().map(x => x.toFixed(1)).join(' ')}; / ${df('/')}, /data ${df('/data')}`)
  const busy = [...Array(SLOTS).keys()].filter(i => sh('flock', ['-n', '-E', '75', `${ROOT}/locks/slot-${i}.lock`, 'true']).status === 75).length
  log(`heavy slots in use: ${busy}/${SLOTS}`)
  for (const f of fs.readdirSync(`${ROOT}/state`).filter(f => f.endsWith('.json'))) {
    const s = readJson(`${ROOT}/state/${f}`, {})
    log(`copy  ${String(s.branch).padEnd(44)} ${String(s.sha).slice(0, 12)}  synced ${s.syncedAt?.slice(0, 16).replace('T', ' ')}`)
  }
  for (const pv of previews()) log(`preview ${pv.branch} ${pv.app} :${pv.port} ${previewAlive(pv) ? 'running' : 'stopped'}, idle ${Math.round(pv.idleMin)} min`)
  for (const c of [PG.name, REDIS.name]) log(`${c}: ${docker(['inspect', '-f', '{{.State.Status}}', c]).stdout?.trim() || 'not created'}`)
  return 0
}

async function cmdClean(a) {
  const branch = checkBranch(a[0])
  const release = await lockOrSay(`w-${slugOf(branch)}`, {}, `… waiting for ${branch}'s jobs to finish`)
  try {
    for (const app of Object.keys(PREVIEW_SERVICE)) { const pv = readJson(previewFile(branch, app)); if (pv) stopPreview({ ...pv, file: previewFile(branch, app) }) }
    const m = await lockOrSay('mirror', {}, '… waiting for the mirror')
    try { sh('git', ['-C', MIRROR, 'worktree', 'remove', '--force', wtOf(branch)]); sh('git', ['-C', MIRROR, 'worktree', 'prune']) } finally { m() }
    fs.rmSync(wtOf(branch), { recursive: true, force: true })
    fs.rmSync(stateFile(branch), { force: true })
    fs.rmSync(`${ROOT}/logs/${slugOf(branch)}`, { recursive: true, force: true })
    log(`removed ${branch}'s copy`)
  } finally { release() }
  return 0
}

function cmdLog(a) {
  const f = path.resolve(a[0] || '')
  if (!f.startsWith(`${ROOT}/logs/`) || !fs.existsSync(f)) die(`not a runner log: ${a[0]}`)
  let lines = fs.readFileSync(f, 'utf8').split('\n')
  const g = a.indexOf('--grep')
  if (g >= 0) { const re = new RegExp(a[g + 1]); lines = lines.filter(l => re.test(l)) }
  const t = a.indexOf('--tail')
  if (t >= 0) lines = lines.slice(-Number(a[t + 1]))
  process.stdout.write(lines.join('\n') + '\n')
  return 0
}

// ── main ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const argv = JSON.parse(Buffer.from(process.argv[2] || 'W10=', 'base64').toString())
const [cmd, ...rest] = argv
if (cmd !== '_reaper') watchLaptop()
const commands = {
  sync: async a => { await sync(checkBranch(a[0])); return 0 },
  run: cmdRun,
  check: cmdCheck,
  shots: cmdShots,
  preview: cmdPreview,
  status: cmdStatus,
  clean: cmdClean,
  log: cmdLog,
  _reaper: reaper,
}
if (!commands[cmd]) die(`unknown command ${cmd}`)
commands[cmd](rest).then(code => process.exit(code ?? 0), e => { log(String(e?.stack || e)); process.exit(1) })
