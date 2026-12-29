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
export const PG = { name: 'jeffi-runs-pg', port: 15432, image: 'pgvector/pgvector:pg16' }
export const REDIS = { name: 'jeffi-runs-redis', port: 16379, image: 'redis:7-alpine' }
export const PG_URL = db => `postgresql://jeffi:jeffi@127.0.0.1:${PG.port}/${db}`
export const EDGE = 13000 // the test store's Traefik on the box
export const ROOT_DOMAIN = 'jeffistores.in'
export const SLUG = 'teststore'
export const ABROAD = `${SLUG}-de` // the German store, up only while it is tested (sudo test-store abroad up)
// portal: the shop owners' own site (ecom), which the controller app serves by its address alone.
export const hostsOf = slug => ({ storefront: slug, admin: `admin-${slug}`, business: `${slug}.business`, controller: `controller-${SLUG}`, portal: `ecom.${SLUG}` })
export const HOSTS = hostsOf(SLUG)
export const MAILPIT = 'http://127.0.0.1:13025'
export const OWNER = 'owner@example.com'
export const RUNNER = 'runner@example.com' // the runner's own made-up member (infra/deploy/test-store/settings.ts TEAM)
export const PLAYWRIGHT = '1.65.1'
export const GRAPHIFY = { version: '0.8.41', dir: `${TOOLS}/graphify` } // PyPI graphifyy, as on the laptop
// Runner commands find the pinned graphify first (infra/scripts/graphify.mjs runs `graphify` and reads its Python).
process.env.PATH = `${GRAPHIFY.dir}/bin:${process.env.PATH}`
export const PREVIEW_IDLE_MIN = 30
// One memory budget for everything the runner starts. The founder's jobs, k3s and the test store hold about 15 GB of
// the box's 31. On 22 Dec previews, a video batch and shots took the rest: the box thrashed swap and stopped answering
// for 20 minutes. Every slice below sits under BUDGET_SLICE (systemd nests jeffi-runs-x.slice in jeffi-runs.slice).
export const BUDGET_SLICE = 'jeffi-runs.slice'
export const BUDGET_GB = 12
export const CMD_SLICE = 'jeffi-runs-cmd.slice' // box.mjs itself: sync, npm ci, shots' Chrome
export const JOBS_SLICE = 'jeffi-runs-jobs.slice'
export const SERVICES_SLICE = 'jeffi-runs-services.slice' // Postgres, Redis
export const PREVIEW_SLICE = 'jeffi-runs-previews.slice'
export const PREVIEW_TOTAL_GB = 10 // all previews together; a new one starts with 3 of it free
export const PREVIEW_TOTAL = `${PREVIEW_TOTAL_GB}G`
export const PREVIEW_MEM = '10g' // each; next dev (Turbopack) took 4.7 GB for the storefront's home, 8 for the admin, over 8 for the console's Support
export const PREVIEW_MAX = 2
// Turbopack admin or controller dev takes about 4 GB, so either fills the previews' share with any second one: they run
// alone. Two small ones (storefront, business, showcase) may run together.
export const LARGE_PREVIEW = new Set(['admin', 'controller'])
// While a large one runs most checks wait for it, so it stops sooner when idle.
export const idleMinOf = app => LARGE_PREVIEW.has(app) ? 10 : PREVIEW_IDLE_MIN
export const IDLE_RULE = `${idleMinOf('admin')} idle minutes for admin and controller, ${PREVIEW_IDLE_MIN} for others`
// run --background (box-bg.mjs): one long job at a time (a video render), its own cap, a low CPU weight, no heavy slot.
// It gives way first: to the memory guard, and to work waiting for room. It starts again once there is room.
export const BG_SLICE = 'jeffi-runs-bg.slice'
export const BG = { gb: Number(process.env.JEFFI_BG_GB) || 4, mem: '4G', cpuWeight: 10, restartMin: Number(process.env.JEFFI_BG_RESTART_MIN) || 5 } // the variables: tests only
// What queues for what: n at once, each starting only with gb left in the budget (and gb + GUARD_MIN_GB free on the box).
export const KINDS = { job: { n: 1, gb: 4, lock: 'slot' }, shots: { n: 2, gb: 2, lock: 'shots' }, preview: { n: PREVIEW_MAX, gb: 4 } }
export const GUARD_MIN_GB = Number(process.env.JEFFI_GUARD_MIN_GB) || 3 // under this, the memory guard gives memory back (the variable: tests only)
export const JOB_MEM = '8G' // per heavy job, a hard cap (its own cgroup)
// What a heavy job reserves before it starts: its measured peak (each job's log ends with its own), else KINDS.job.gb.
// A job that starts on less room than it then takes wakes the memory guard.
// Matched against the step's name and its command. Measured 22 Dec; tsc and lint for the other apps stay under 2.2 GB.
export const RESERVE = [
  [/\bgraphify\b/, 7, 'a graph update peaks near 7 GB'],
  [/tsc .*admin-service\//, 5, 'tsc admin peaks near 4.4 GB'],
  [/tsc .*controller-service\//, 3, 'tsc controller peaks near 1.8 GB'],
  [/^(unit all|integration \(RTL\)|API tests \(real DB\))$/m, 8, 'a whole-suite vitest run is not measured yet, so it reserves its 8 GB cap'],
]
// What a preview holds once its pages compile: the storefront's home about 5 GB; a controller reached 7.6 GB (22 Dec)
// and 8.7 with Support (25 Dec), and admin is about as large, under either bundler.
export const previewGb = (app, bundler) => app === 'controller' ? 8.5 : LARGE_PREVIEW.has(app) || bundler === 'webpack' ? 7.5 : { storefront: 5 }[app] ?? KINDS.preview.gb
export function reserveFor(text) {
  const r = RESERVE.find(([re]) => re.test(text)), min = Number(process.env.JEFFI_JOB_GB) || 0 // the variable: measuring runs only
  const gb = Math.max(r ? r[1] : KINDS.job.gb, min)
  return { gb, why: r && gb === r[1] ? r[2] : gb > KINDS.job.gb ? `a measuring run reserves ${gb} GB` : '' }
}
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
// process.exit drops what a pipe has not taken yet (a 3 MB `git diff` came back cut): exit once both streams are flushed.
export function exitFlushed(code) {
  let n = 2
  const done = () => { if (--n === 0) process.exit(code) }
  process.stdout.write('', done)
  process.stderr.write('', done)
}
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
  for (const d of ['locks', 'logs', 'w', 'tmp', 'npm-cache', 'cache', 'state', 'shots', 'previews', 'bg']) fs.mkdirSync(`${ROOT}/${d}`, { recursive: true })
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

// ── the memory budget ─────────────────────────────────────────────────────────────────────────────────────────────
const cgroupOf = slice => `/sys/fs/cgroup/jeffi.slice/${BUDGET_SLICE}${slice === BUDGET_SLICE ? '' : `/${slice}`}`
// What a slice holds that it cannot give back: page cache is left out, the kernel reclaims it before any OOM kill.
export function usedGb(slice = BUDGET_SLICE) {
  try {
    const st = Object.fromEntries(fs.readFileSync(`${cgroupOf(slice)}/memory.stat`, 'utf8').trim().split('\n').map(l => l.split(' ')))
    return (Number(st.anon || 0) + Number(st.kernel || 0) + Number(st.shmem || 0)) / 1073741824
  } catch { return 0 }
}
// The caps are runtime-only (/run): a reboot clears them, and the next runner command sets them again.
export function applyBudget() {
  let cur = ''
  try { cur = fs.readFileSync(`${cgroupOf(BUDGET_SLICE)}/memory.max`, 'utf8').trim() } catch {}
  if (cur === String(BUDGET_GB * 1073741824)) return true
  return sh('sudo', ['-n', 'systemctl', 'set-property', '--runtime', BUDGET_SLICE, `MemoryMax=${BUDGET_GB}G`, 'MemorySwapMax=0']).status === 0
}
export const inBudget = () => { try { return fs.readFileSync('/proc/self/cgroup', 'utf8').includes(`/${BUDGET_SLICE}/`) } catch { return false } }
let sudoOk
export const canSudo = () => (sudoOk ??= sh('sudo', ['-n', 'true']).status === 0)
// A command in its own scope under a runner slice, as the login user, its environment kept.
export const scopeArgs = (slice, mem) => ['sudo', '-n', '-E', 'systemd-run', '--scope', '-q', `--slice=${slice}`, `--uid=${process.getuid()}`, `--gid=${process.getgid()}`,
  ...(mem ? ['-p', `MemoryMax=${mem}`] : []), '-p', 'MemorySwapMax=0', '--', 'env', `PATH=${process.env.PATH}`]

// Why new work of gb must wait, or null when the budget and the box have room for it. A background job in the way is
// asked to make room.
// Room that running work has reserved and not yet taken. It grows into it (a preview as its pages compile, a job as it
// goes), so nothing new may start in it: room checked only at the start let a preview fill what a job had found free.
export function heldGb() {
  const job = readJson(`${ROOT}/locks/${KINDS.job.lock}-0.json`)
  const jobs = job?.gb && pidAlive(job.pid) ? Math.max(0, job.gb - usedGb(JOBS_SLICE)) : 0
  const pvs = previews().filter(previewHeld).reduce((s, p) => s + previewGb(p.app, p.bundler), 0)
  return jobs + Math.max(0, pvs - usedGb(PREVIEW_SLICE))
}
export function noRoom(gb, { yieldBg = true } = {}) {
  // Counted to the memory guard's line (the runner over BUDGET_GB - 1), not the cap: work that fits the cap wakes it.
  const held = heldGb(), left = BUDGET_GB - 1 - usedGb() - held, free = memAvailableGb() - held
  const of = held >= 0.1 ? ` after ${held.toFixed(1)} GB that running work has reserved` : ''
  const why = left < gb ? `the runner has ${Math.max(left, 0).toFixed(1)} GB left under the memory guard's ${BUDGET_GB - 1} GB line${of}, this starts with ${gb}`
    : free < gb + GUARD_MIN_GB ? `the box has ${Math.max(free, 0).toFixed(1)} GB free${of ? ` (${of.trim()})` : ''}` : null
  if (why && yieldBg && yieldBackground(`other work was waiting for room (${why})`)) return `${why}; the background job is making room`
  return why
}

export const bgFile = id => `${ROOT}/bg/${id}.json`
export const bgJobs = () => { try { return fs.readdirSync(`${ROOT}/bg`).filter(f => f.endsWith('.json')).map(f => readJson(`${ROOT}/bg/${f}`)).filter(Boolean) } catch { return [] } }
export const pidAlive = pid => { try { return !!pid && process.kill(pid, 0) } catch { return false } }
export const bgLive = j => ['queued', 'waiting', 'running', 'stopped'].includes(j.state) && pidAlive(j.pid)
// Asks the running background job to stop and start again later; false when none holds memory worth giving back.
export function yieldBackground(why) {
  const j = bgJobs().find(j => j.state === 'running' && pidAlive(j.pid))
  if (!j || j.pid === process.pid || usedGb(BG_SLICE) < 0.5) return false
  if (!j.stopWhy) writeJson(bgFile(j.id), { ...j, stopWhy: why })
  try { process.kill(j.pid, 'SIGUSR2'); return true } catch { return false }
}
// Waits while check() gives a reason, saying so now and every 2 minutes: the work is queued, never refused.
// After 10 minutes queued while a large preview runs, say whose it is, so the main session can nudge its session.
export function behindLarge(since) {
  const min = (Date.now() - since) / 60000
  const pv = min > 10 && previews().filter(previewHeld).find(p => LARGE_PREVIEW.has(p.app))
  return pv ? `; queued ${Math.round(min)} min behind ${pv.branch}'s ${pv.app} preview (idle ${Math.round(pv.idleMin)} min; it stops at ${idleMinOf(pv.app)}, or on --stop)` : ''
}
export async function waitFor(check) {
  for (let said = 0; ; await sleep(5000)) {
    const why = await check()
    if (!why) return
    if (Date.now() - said > 120000) { log(`… queued: ${why}`); said = Date.now() }
  }
}
// Heavy jobs and shots runs take one of KINDS[kind].n slots, queueing for a slot and for room in the budget (gb, and
// what it is for, from reserveFor).
export async function slot(what = '', kind = 'job', reserve = { gb: KINDS[kind].gb, why: '' }) {
  const k = KINDS[kind], since = Date.now()
  let release
  await waitFor(async () => {
    const why = noRoom(reserve.gb)
    if (why) return (reserve.why ? `${why} (${reserve.why})` : why) + behindLarge(since)
    for (let i = 0; i < k.n && !release; i++) {
      release = await lock(`${k.lock}-${i}`, { tryOnly: true })
      if (release) {
        const info = `${ROOT}/locks/${k.lock}-${i}.json`
        writeJson(info, { pid: process.pid, since: Date.now(), what, gb: reserve.gb })
        const held = release
        release = () => { fs.rmSync(info, { force: true }); held() }
      }
    }
    return release ? null : k.n === 1 ? `another ${kind === 'job' ? 'heavy job' : kind} is running` : `${k.n} ${kind} runs are going`
  })
  return release
}
export const slotsBusy = kind => [...Array(KINDS[kind].n).keys()].filter(i => sh('flock', ['-n', '-E', '75', `${ROOT}/locks/${KINDS[kind].lock}-${i}.lock`, 'true']).status === 75).length

// The laptop holds our stdin open; when its ssh goes away we get EOF and stop what we started.
export const children = new Set()
export let stopping = false
export function watchLaptop() {
  // The memory guard (in another runner process) asks us to give our heavy job's memory back.
  process.on('SIGUSR2', () => {
    log(`memory guard: memory ran short (the box ${memAvailableGb().toFixed(1)} GB free, the runner ${usedGb().toFixed(1)} of ${BUDGET_GB} GB), so this job was stopped; run it again and it queues until there is room`)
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
  const cap = !nice ? [] : canSudo() ? scopeArgs(JOBS_SLICE, JOB_MEM) : canScope() ? ['systemd-run', '--user', '--scope', '-q', '-p', `MemoryMax=${JOB_MEM}`, '-p', 'MemorySwapMax=0', '--'] : []
  const argv = nice ? [...cap, 'nice', '-n', '10', 'ionice', '-c2', '-n7', 'bash', '-c', script] : ['bash', '-c', script]
  const child = spawn(argv[0], argv.slice(1), { cwd, env: { ...process.env, ...JOB_ENV, ...env }, stdio: ['ignore', 'pipe', 'pipe'], detached: true })
  children.add(child)
  const out = logFile ? fs.createWriteStream(logFile) : null
  const pass = (stream, to) => stream.on('data', d => { out?.write(d); if (!quiet) to.write(d) })
  pass(child.stdout, process.stdout)
  pass(child.stderr, process.stderr)
  return new Promise(resolve => child.on('close', code => { children.delete(child); out?.end(); resolve(code ?? 1) }))
}

// graphify for `npm run graphify…`: a venv under /data, made on first use.
export async function ensureGraphify() {
  const stamp = `${GRAPHIFY.dir}/.version`
  if (fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8') === GRAPHIFY.version) return
  const release = await lockOrSay('tools-graphify', { wait: 900 }, '… waiting: graphify is being installed')
  try {
    if (fs.existsSync(stamp) && fs.readFileSync(stamp, 'utf8') === GRAPHIFY.version) return
    log(`… installing graphify ${GRAPHIFY.version} in ${GRAPHIFY.dir}`)
    const python = sh('python3.12', ['--version']).status === 0 ? 'python3.12' : 'python3'
    const env = { ...process.env, ...JOB_ENV }
    fs.rmSync(GRAPHIFY.dir, { recursive: true, force: true })
    ok(python, ['-m', 'venv', GRAPHIFY.dir], { env })
    ok(`${GRAPHIFY.dir}/bin/pip`, ['install', '--quiet', '--disable-pip-version-check', `graphifyy==${GRAPHIFY.version}`], { env })
    fs.writeFileSync(stamp, GRAPHIFY.version)
  } finally { release() }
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
// copy 'bg': the background lane's own copy of the branch, so the branch's checks and syncs go on during a long job.
export async function sync(branch, { quiet = false, copy = '' } = {}) {
  layout()
  const at = copy ? `@${copy}` : ''
  const wt = `${wtOf(branch)}${at}`
  const sf = `${ROOT}/state/${slugOf(branch)}${at}.json`
  const release = await lockOrSay(`w-${slugOf(branch)}${at}`, { wait: 3600 }, `… waiting: a job is running in ${branch}'s copy`)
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
    const st = readJson(sf, {})
    const lockHash = hashFile(`${wt}/package-lock.json`)
    let ci = 'up to date'
    if (st.lockHash !== lockHash || !fs.existsSync(`${wt}/node_modules/.package-lock.json`)) {
      writeJson(sf, { ...st, branch, copy, lockHash: null })
      // npm ci empties node_modules under a running next dev: stop the branch's previews first.
      for (const f of copy ? [] : fs.readdirSync(`${ROOT}/previews`).filter(f => f.startsWith(`${slugOf(branch)}-`) && f.endsWith('.json'))) {
        const pv = readJson(`${ROOT}/previews/${f}`)
        if (pv?.branch === branch) stopPreview({ ...pv, file: `${ROOT}/previews/${f}` }, 'its packages changed; start it again')
      }
      ci = `ran in ${mins(await npmCi(wt, '', { quiet }))}`
    }
    writeJson(sf, { ...st, branch, copy, sha, lockHash, syncedAt: new Date().toISOString() })
    log(`synced ${branch}${at} @ ${sha.slice(0, 12)} → ${wt} (npm ci ${ci})`)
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
/** Running, or being restarted by a live runner: it keeps its place and its share of the budget meanwhile. */
export const previewHeld = pv => previewAlive(pv) || pidAlive(Number(pv.restarting))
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

// The memory guard, run every 10 s by each runner process and the reaper. Before the box runs out of memory, or the
// kernel stops something at the budget's cap, it gives memory back: the background job first, then the newest preview,
// else the newest heavy job, each told why. One action per 30 s across processes.
const memFull10 = () => { try { return Number(/full avg10=([\d.]+)/.exec(fs.readFileSync('/proc/pressure/memory', 'utf8'))?.[1] ?? 0) } catch { return 0 } }
export async function guardMemory() {
  const free = memAvailableGb(), used = usedGb()
  const short = free < GUARD_MIN_GB || (memFull10() > 20 && free < 2 * GUARD_MIN_GB)
  if (!short && used <= BUDGET_GB - 1) return
  const release = await lock('guard', { tryOnly: true })
  if (!release) return
  try {
    const at = `${ROOT}/locks/guard.at`
    if (fs.existsSync(at) && Date.now() - fs.statSync(at).mtimeMs < 30000) return
    fs.writeFileSync(at, '')
    const why = short ? `the box had ${free.toFixed(1)} GB free` : `the runner held ${used.toFixed(1)} of its ${BUDGET_GB} GB`
    if (yieldBackground(`the memory guard: ${why}`)) return log(`memory guard: ${why}; stopping the background job`)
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
    if (!previewHeld(pv)) { log(`preview ${pv.branch} ${pv.app} had stopped${previewDied(pv)}`); docker(['rm', '-f', pv.container]); fs.rmSync(pv.file, { force: true }); continue }
    if (pv.idleMin > idleMinOf(pv.app)) stopPreview(pv, `idle ${Math.round(pv.idleMin)} min`)
  }
}
