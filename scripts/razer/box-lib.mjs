// The box's shared pieces: paths, locks, jobs, the per-branch copies and the previews' state (box.mjs).
import { spawn, spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import https from 'node:https'

export const ROOT = '/data/jeffi-runs'
export const MIRROR = `${ROOT}/mirror.git`
export const REPO = 'https://github.com/AloysJehwin/Jeffi_Stores.git'
export const SECRET = `${ROOT}/secret`
export const TOOLS = `${ROOT}/tools`
export const SLOTS = 3
export const PG = { name: 'jeffi-runs-pg', port: 15432, image: 'pgvector/pgvector:pg16' }
export const REDIS = { name: 'jeffi-runs-redis', port: 16379, image: 'redis:7-alpine' }
export const PG_URL = db => `postgresql://jeffi:jeffi@127.0.0.1:${PG.port}/${db}`
export const EDGE = 13000 // the test store's Traefik on the box
export const ROOT_DOMAIN = 'jeffistores.in'
export const SLUG = 'teststore'
export const HOSTS = { storefront: SLUG, admin: `admin-${SLUG}`, business: `${SLUG}.business`, controller: `controller-${SLUG}` }
export const CERT_HOSTS = new Set([HOSTS.admin, HOSTS.controller].map(h => `${h}.${ROOT_DOMAIN}`))
export const MAILPIT = 'http://127.0.0.1:13025'
export const OWNER = 'owner@example.com'
export const RUNNER = 'runner@example.com' // the runner's own made-up member (deploy/test-store/settings.ts TEAM)
export const PLAYWRIGHT = '1.65.1'
export const PREVIEW_IDLE_MIN = 30
// The founder's jobs and the test store hold about 13 GB of the box's 31. On 22 Dec two 8 GB previews, a video batch
// and shots took the rest: the box thrashed swap and stopped answering for 20 minutes, with no OOM kill.
export const PREVIEW_MAX = 2
export const PREVIEW_MEM = '8g' // each; next dev (Turbopack) took 4.7 GB for the storefront's home alone
export const PREVIEW_SLICE = 'jeffi-runs-previews.slice' // all previews together: at most PREVIEW_TOTAL
export const PREVIEW_TOTAL = '12G'
export const PREVIEW_START_GB = 8 // free memory a preview needs to start
export const GUARD_MIN_GB = Number(process.env.JEFFI_GUARD_MIN_GB) || 3 // under this, the memory guard gives memory back (the variable: tests only)
export const JOB_MEM = '8G' // per heavy job, a hard cap (its own cgroup)
export const PREVIEW_IMAGE = 'node:22-bookworm-slim'
export const APP_PORT = { storefront: 3010, admin: 3011, business: 3012, controller: 3013, showcase: 3014 }

export const JOB_ENV = {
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
export const log = (...a) => console.error(...a)
export const die = (msg, code = 2) => { log(msg); process.exit(code) }
export const sleep = ms => new Promise(r => setTimeout(r, ms))
export const sh = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', ...opts })
export const ok = (cmd, args, opts) => { const r = sh(cmd, args, opts); if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')}: ${(r.stderr || r.stdout || '').trim().slice(-800)}`); return (r.stdout || '').trim() }
export const git = (args, opts) => ok('git', args, opts)
export const docker = args => sh('sudo', ['-n', 'docker', ...args])
export const slugOf = b => b.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '')
export const wtOf = b => `${ROOT}/w/${slugOf(b)}`
export const stateFile = b => `${ROOT}/state/${slugOf(b)}.json`
export const readJson = (f, d = null) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')) } catch { return d } }
export const writeJson = (f, v, mode) => { fs.writeFileSync(`${f}.tmp${process.pid}`, JSON.stringify(v, null, 1), { mode }); fs.renameSync(`${f}.tmp${process.pid}`, f) }
export const hashFile = f => fs.existsSync(f) ? crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex') : null
export const mins = ms => (ms < 60000 ? `${Math.round(ms / 1000)}s` : `${Math.floor(ms / 60000)}m${String(Math.round((ms % 60000) / 1000)).padStart(2, '0')}s`)
export const memAvailableGb = () => Number(/MemAvailable:\s+(\d+)/.exec(fs.readFileSync('/proc/meminfo', 'utf8'))?.[1] ?? 0) / 1048576

export function checkBranch(b) {
  if (!b) die('a branch is needed')
  b = b.replace(/^origin\//, '').replace(/^refs\/heads\//, '')
  if (!/^[A-Za-z0-9._/-]+$/.test(b) || b.includes('..') || b.startsWith('-')) die(`not a branch name: ${b}`)
  return b
}

export function layout() {
  for (const d of ['locks', 'logs', 'w', 'tmp', 'npm-cache', 'cache', 'state', 'shots', 'previews']) fs.mkdirSync(`${ROOT}/${d}`, { recursive: true })
  fs.mkdirSync(SECRET, { recursive: true, mode: 0o700 })
  fs.chmodSync(SECRET, 0o700)
}

// ── locks: flock held by a child that lives as long as our pipe to it, so a dead runner never keeps one ───────────
export function lock(name, { shared = false, wait = 3600, tryOnly = false } = {}) {
  const args = [shared ? '-s' : '-x', ...(tryOnly ? ['-n', '-E', '75'] : ['-w', String(wait), '-E', '75']), `${ROOT}/locks/${name}.lock`, 'sh', '-c', 'echo locked; exec cat >/dev/null']
  const p = spawn('flock', args, { stdio: ['pipe', 'pipe', 'ignore'] })
  return new Promise(resolve => {
    p.stdout.once('data', () => resolve(() => p.stdin.end()))
    p.once('exit', () => resolve(null))
  })
}

export async function lockOrSay(name, opts, waiting) {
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

// A heavy job takes one of SLOTS slots, and waits while the box has under 6 GB free.
export async function slot(what = '') {
  let said = false
  for (;;) {
    if (memAvailableGb() >= 6) {
      for (let i = 0; i < SLOTS; i++) {
        const release = await lock(`slot-${i}`, { tryOnly: true })
        if (!release) continue
        const info = `${ROOT}/locks/slot-${i}.json`
        writeJson(info, { pid: process.pid, since: Date.now(), what })
        return () => { fs.rmSync(info, { force: true }); release() }
      }
    }
    if (!said) { log(`… waiting: ${SLOTS} heavy jobs are running or under 6 GB is free (${memAvailableGb().toFixed(1)} GB)`); said = true }
    await sleep(5000)
  }
}

// The laptop holds our stdin open; when its ssh goes away we get EOF and stop what we started.
export const children = new Set()
export let stopping = false
export function watchLaptop() {
  // The memory guard (in another runner process) asks us to give our heavy job's memory back.
  process.on('SIGUSR2', () => {
    log(`memory guard: the box ran short of memory (${memAvailableGb().toFixed(1)} GB free), so this job was stopped; run it again when the box has room`)
    for (const c of children) { try { process.kill(-c.pid, 'SIGTERM') } catch {} }
  })
  process.stdin.on('data', () => {})
  process.stdin.on('end', () => stopAll('the laptop went away'))
  process.stdin.on('error', () => stopAll('the laptop went away'))
  for (const s of ['SIGTERM', 'SIGHUP', 'SIGINT']) process.on(s, () => stopAll(s))
}
export function stopAll(why) {
  if (stopping) return
  stopping = true
  if (children.size) log(`stopping (${why})`)
  for (const c of children) { try { process.kill(-c.pid, 'SIGTERM') } catch {} }
  setTimeout(() => { for (const c of children) { try { process.kill(-c.pid, 'SIGKILL') } catch {} } process.exit(130) }, 8000).unref()
  if (!children.size) process.exit(130)
}

// Runs a shell command in its own process group; tees to a log when asked; resolves to its exit code.
export let scopes
export const canScope = () => (scopes ??= sh('systemd-run', ['--user', '--scope', '-q', '-p', 'MemoryMax=64M', 'true']).status === 0)
export function exec(script, { cwd, env = {}, logFile, quiet = false, nice = true } = {}) {
  const cap = nice && canScope() ? ['systemd-run', '--user', '--scope', '-q', '-p', `MemoryMax=${JOB_MEM}`, '-p', 'MemorySwapMax=0', '--'] : []
  const argv = nice ? [cap[0] || 'nice', [...cap.slice(1), ...(cap.length ? ['nice'] : []), '-n', '10', 'ionice', '-c2', '-n7', 'bash', '-c', script]] : ['bash', ['-c', script]]
  const child = spawn(argv[0], argv[1], { cwd, env: { ...process.env, ...JOB_ENV, ...env }, stdio: ['ignore', 'pipe', 'pipe'], detached: true })
  children.add(child)
  const out = logFile ? fs.createWriteStream(logFile) : null
  const pass = (stream, to) => stream.on('data', d => { out?.write(d); if (!quiet) to.write(d) })
  pass(child.stdout, process.stdout)
  pass(child.stderr, process.stderr)
  return new Promise(resolve => child.on('close', code => { children.delete(child); out?.end(); resolve(code ?? 1) }))
}

// ── sync: bare mirror + one worktree per branch, reset to origin/<branch> ─────────────────────────────────────────
export function ensureMirror() {
  if (fs.existsSync(`${MIRROR}/HEAD`)) return
  git(['init', '-q', '--bare', MIRROR])
  git(['-C', MIRROR, 'remote', 'add', 'origin', REPO])
  git(['-C', MIRROR, 'config', 'remote.origin.fetch', '+refs/heads/*:refs/remotes/origin/*'])
  git(['-C', MIRROR, 'config', 'gc.auto', '0'])
}

export async function fetchBranch(branch) {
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

export async function npmCi(dir, label, { quiet } = {}) {
  const t = Date.now()
  log(`… npm ci${label ? ` (${label})` : ''}`)
  const code = await exec('npm ci --no-audit --no-fund --prefer-offline --loglevel=error', { cwd: dir, quiet, nice: true })
  if (code !== 0) die(`npm ci failed in ${dir}`, 1)
  return Date.now() - t
}

/** Brings the branch's copy to origin/<branch>; npm ci only when its package-lock.json changed. */
export async function sync(branch, { quiet = false } = {}) {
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
      writeJson(stateFile(branch), { ...st, branch, lockHash: null })
      // npm ci empties node_modules under a running next dev: stop the branch's previews first.
      for (const f of fs.readdirSync(`${ROOT}/previews`).filter(f => f.startsWith(`${slugOf(branch)}-`) && f.endsWith('.json'))) {
        const pv = readJson(`${ROOT}/previews/${f}`)
        if (pv?.branch === branch) stopPreview({ ...pv, file: `${ROOT}/previews/${f}` }, 'its packages changed; start it again')
      }
      ci = `ran in ${mins(await npmCi(wt, '', { quiet }))}`
    }
    writeJson(stateFile(branch), { ...st, branch, sha, lockHash, syncedAt: new Date().toISOString() })
    log(`synced ${branch} @ ${sha.slice(0, 12)} → ${wt} (npm ci ${ci})`)
    return { wt, sha }
  } finally { release() }
}

// A nested lock file (ai-platform, mobile-service/client) gets its own npm ci, again only when it changed.
export async function subInstall(branch, sub) {
  const wt = wtOf(branch)
  const st = readJson(stateFile(branch), {})
  const h = hashFile(`${wt}/${sub}/package-lock.json`)
  if (st.sub?.[sub] === h && fs.existsSync(`${wt}/${sub}/node_modules`)) return
  await npmCi(`${wt}/${sub}`, sub)
  writeJson(stateFile(branch), { ...readJson(stateFile(branch), {}), sub: { ...(st.sub || {}), [sub]: h } })
}


// ── preview: the branch's own app (next dev) on the test store's network and settings ────────────────────────────
export const PREVIEW_SERVICE = { storefront: 'storefront', admin: 'admin', business: 'business', controller: 'controller' }
export const previewFile = (branch, app) => `${ROOT}/previews/${slugOf(branch)}-${app}.json`
export const previewName = (branch, app) => `jeffi-runs-pv-${slugOf(branch).slice(0, 40)}-${app}`.toLowerCase()
export function previewAlive(pv) { return docker(['inspect', '-f', '{{.State.Running}}', pv.container]).stdout?.trim() === 'true' }
export function touchPreview(pv) { try { fs.utimesSync(pv.file, new Date(), new Date()) } catch {} }

export function previews() {
  return fs.readdirSync(`${ROOT}/previews`).filter(f => f.endsWith('.json')).map(f => ({ ...readJson(`${ROOT}/previews/${f}`), file: `${ROOT}/previews/${f}`, idleMin: (Date.now() - fs.statSync(`${ROOT}/previews/${f}`).mtimeMs) / 60000 }))
}
export const tombOf = file => file.replace(/\.json$/, '.stopped')
export function stopPreview(pv, why, { tomb = false } = {}) {
  docker(['rm', '-f', pv.container])
  fs.rmSync(pv.file, { force: true })
  // Left for the preview's owner, who did not stop it: shots and preview say why it is gone.
  if (tomb) fs.writeFileSync(tombOf(pv.file), `stopped by the memory guard at ${new Date().toISOString().slice(11, 16)} UTC (${why})`)
  log(`stopped preview ${pv.branch} ${pv.app}${why ? ` (${why})` : ''}`)
}

// The memory guard, run every 10 s by each runner process and the reaper. Before the box runs out of memory it gives
// the runner's back: the newest preview first, else the newest heavy job. One action per 30 s across processes.
const memFull10 = () => { try { return Number(/full avg10=([\d.]+)/.exec(fs.readFileSync('/proc/pressure/memory', 'utf8'))?.[1] ?? 0) } catch { return 0 } }
export async function guardMemory() {
  const free = memAvailableGb()
  if (free >= GUARD_MIN_GB && !(memFull10() > 20 && free < 2 * GUARD_MIN_GB)) return
  const release = await lock('guard', { tryOnly: true })
  if (!release) return
  try {
    const at = `${ROOT}/locks/guard.at`
    if (fs.existsSync(at) && Date.now() - fs.statSync(at).mtimeMs < 30000) return
    fs.writeFileSync(at, '')
    const why = `the box had ${free.toFixed(1)} GB free`
    const pv = previews().filter(previewAlive).sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)))[0]
    if (pv) return stopPreview(pv, why, { tomb: true })
    const held = fs.readdirSync(`${ROOT}/locks`).filter(f => /^slot-\d+\.json$/.test(f)).map(f => readJson(`${ROOT}/locks/${f}`, {}))
    const job = held.filter(j => j.pid && j.pid !== process.pid).sort((a, b) => b.since - a.since)[0]
    if (job) { log(`memory guard: ${why}; stopping ${job.what || 'a heavy job'}`); try { process.kill(job.pid, 'SIGUSR2') } catch {} }
  } finally { release() }
}
export const previewDied = pv => (docker(['inspect', '-f', '{{.State.OOMKilled}}', pv.container]).stdout?.trim() === 'true' ? ` (out of memory: over its ${PREVIEW_MEM} cap)` : '')
export function reapPreviews() {
  for (const pv of previews()) {
    if (!previewAlive(pv)) { log(`preview ${pv.branch} ${pv.app} had stopped${previewDied(pv)}`); docker(['rm', '-f', pv.container]); fs.rmSync(pv.file, { force: true }); continue }
    if (pv.idleMin > PREVIEW_IDLE_MIN) stopPreview(pv, `idle ${Math.round(pv.idleMin)} min`)
  }
}
