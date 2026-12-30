// The Razer box's half of the runner (README.md). run.mjs ships this file by its hash and runs it over ssh, so a
// laptop's copy is always the one that runs. Everything lives under /data/jeffi-runs: the root disk is near kubelet's
// image-cleanup line. Never touches the test store's containers or databases, nor anything this runner did not start.
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { ROOT, MIRROR, SECRET, PG, REDIS, ROOT_DOMAIN, HOSTS, PREVIEW_MAX, PREVIEW_MEM, PREVIEW_IMAGE, PREVIEW_SLICE, PREVIEW_TOTAL, PREVIEW_TOTAL_GB, BUDGET_GB, CMD_SLICE, KINDS, usedGb, applyBudget, inBudget, canSudo, scopeArgs, noRoom, waitFor, slotsBusy, guardMemory, tombOf, log, die, sleep, sh, git, docker, slugOf, wtOf, stateFile, readJson, writeJson, memAvailableGb, checkBranch, layout, lockOrSay, watchLaptop, sync, PREVIEW_SERVICE, previewFile, previewName, previewAlive, previewHeld, touchPreview, previews, stopPreview, reapPreviews, BG, BG_SLICE, bgJobs, bgLive, LARGE_PREVIEW, exitFlushed, previewGb, idleMinOf, IDLE_RULE } from './box-lib.mjs'
import { cmdRun, cmdCheck } from './box-check.mjs'
import { bgLines, superviseBackground } from './box-bg.mjs'
import { cmdShots } from './box-shots.mjs'

// The test store's env for that service, read on the box (root-only), passed to docker by path, never printed.
function storeEnvFile(app) {
  const cur = sh('sudo', ['-n', 'cat', '/data/jeffi-test/current']).stdout.trim()
  if (!/^[0-9a-f]{40}$/.test(cur)) die('the test store has no current release', 1)
  const f = `/data/jeffi-test/out/${cur}/${PREVIEW_SERVICE[app]}.env`
  if (sh('sudo', ['-n', 'test', '-s', f]).status !== 0) die(`the test store has no settings for ${app}`, 1)
  return f
}
// App output shown to the laptop: the settings' secret-looking values, credentials in URLs and long tokens blanked.
function maskSecrets(text, envFile) {
  const env = sh('sudo', ['-n', 'cat', envFile]).stdout || ''
  const vals = env.split('\n').map(l => l.match(/^([A-Z0-9_]+)=(.{6,})$/)).filter(m => m && /PASS|SECRET|TOKEN|KEY|AUTH|PRIVATE|SALT|CREDENTIAL|SMTP_USER/.test(m[1])).map(m => m[2])
  for (const v of vals) text = text.split(v).join('***')
  return text.replace(/(\/\/[^:/\s@]+:)[^@\s]+@/g, '$1***@').replace(/[A-Za-z0-9+/_=-]{40,}/g, '***')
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
    for (const pv of previews()) log(`${pv.branch} ${pv.app} port ${pv.port} ${previewAlive(pv) ? 'running' : previewHeld(pv) ? 'restarting' : 'stopped'}, idle ${Math.round(pv.idleMin)} min`)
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
  const bundler = a.includes('--webpack') ? 'webpack' : 'turbopack'
  // --set A=on,B=1: switches of this preview alone, over the store's own. Plain words only: the values are in the command line.
  const set = a.includes('--set') ? String(a[a.indexOf('--set') + 1] ?? '').split(',') : []
  if (set.some(x => !/^[A-Z][A-Z0-9_]*=[a-z0-9.-]{0,20}$/.test(x) || /PASS|SECRET|TOKEN|KEY/.test(x))) die('--set takes switches, as in --set SHOWCASE_CUSTOM_DESIGN=on')
  // A restart keeps its place and its share of the budget (previewHeld), so a queued preview does not take them
  // meanwhile; it skips the queue, whose lock that preview may hold. A larger bundler queues again.
  const keep = existing && previewAlive(existing) && a.includes('--restart') && previewGb(app, bundler) <= previewGb(app, existing.bundler)
  if (keep) { docker(['rm', '-f', existing.container]); writeJson(file, { ...existing, restarting: process.pid }) }
  else if (existing) stopPreview({ ...existing, file })
  fs.rmSync(tombOf(file), { force: true })
  // One preview starts at a time; it queues for a place (PREVIEW_MAX) and for room in the budget.
  const starting = keep ? () => {} : await lockOrSay('preview-start', { wait: 86400 }, '… queued: another preview is starting')
  if (!keep) await waitFor(() => {
    const live = previews().filter(previewHeld)
    const running = `(${live.map(p => `${p.branch} ${p.app}`).join('; ')}); yours starts when one stops (--stop, or ${IDLE_RULE})`
    if (live.length >= PREVIEW_MAX) return `${PREVIEW_MAX} previews are running ${running}`
    const large = live.find(p => LARGE_PREVIEW.has(p.app))
    if (large) return `${large.app === 'admin' ? 'an' : 'a'} ${large.app} preview runs alone: admin and controller previews fill the previews' ${PREVIEW_TOTAL_GB} GB ${running}`
    if (live.length && LARGE_PREVIEW.has(app)) return `${app === 'admin' ? 'an' : 'a'} ${app} preview runs alone: admin and controller previews fill the previews' ${PREVIEW_TOTAL_GB} GB, and one is running ${running}`
    // Two previews share PREVIEW_TOTAL; past it the kernel stops the larger, so a new one waits for 3 GB of it.
    const left = PREVIEW_TOTAL_GB - usedGb(PREVIEW_SLICE)
    if (left < 3) return `the previews' ${PREVIEW_TOTAL_GB} GB has ${left.toFixed(1)} GB left ${running}`
    return noRoom(previewGb(app, bundler))
  })
  const { wt, sha } = await sync(branch)
  // Turbopack dev can hold a stale module ("resolveSession is not a function"), so every start compiles from a fresh
  // .next. If that still fails, --webpack runs webpack dev (Next 15: no --turbopack).
  const copy = await lockOrSay(`w-${slugOf(branch)}`, { wait: 3600 }, `… waiting: a job is running in ${branch}'s copy`)
  fs.rmSync(`${wt}/${app}-service/.next`, { recursive: true, force: true })
  copy()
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
    '--security-opt', 'no-new-privileges:true', '--cap-drop', 'ALL', '--init', '--oom-score-adj', '1000', '--cgroup-parent', PREVIEW_SLICE,
    '--env-file', envFile,
    // The store's loader fetches the vault secrets as in its container (SM_ENV: NODE_ENV stays development), then starts next dev.
    '-e', 'SM_ENV=production', '-e', 'SPAWN_APP=1', '-e', 'APP_ENTRY=node_modules/next/dist/bin/next', '-e', 'APP_CWD=.',
    '-e', `APP_ARGS=dev${bundler === 'turbopack' ? ' --turbopack' : ''} -H 0.0.0.0 -p 3000 ${app}-service`,
    '-e', 'NODE_ENV=development', '-e', 'PORT=3000', '-e', 'HOSTNAME=0.0.0.0', '-e', 'HOME=/tmp', '-e', 'NEXT_TELEMETRY_DISABLED=1',
    // webpack restarts itself near its heap cap; an admin page is 22k modules
    '-e', `NODE_OPTIONS=--max-old-space-size=${bundler === 'webpack' ? 6144 : 4096}`,
    '-e', 'IN_PROCESS_CRON=false', '-e', 'WEB_CONCURRENCY=1', '-e', 'JEFFI_PREVIEW=1', '-e', `NEXT_PUBLIC_GIT_SHA=${sha}`, '-e', 'NEXT_PUBLIC_APP_VERSION=preview',
    ...set.flatMap(x => ['-e', x]),
    '-v', `${wt}:/app`, '-v', '/etc/jeffi/test-store/tls/ca.pem:/run/test-store/ca.pem:ro', '-v', 'jeffi-test_tokens:/run/tokens:ro',
    '-w', '/app', PREVIEW_IMAGE, 'node', 'infra/deploy/load-secrets.mjs'])
  if (r.status !== 0) die(`could not start the preview: ${r.stderr.trim()}`, 1)
  // The slice exists once a container is in it; its cap is runtime-only (/run), gone after a reboot.
  const cap = sh('sudo', ['-n', 'systemctl', 'set-property', '--runtime', PREVIEW_SLICE, `MemoryMax=${PREVIEW_TOTAL}`, 'MemorySwapMax=0'])
  if (cap.status !== 0) log(`warning: could not cap the previews together at ${PREVIEW_TOTAL}: ${cap.stderr.trim()}`)
  const pv = { branch, app, sha, port, bundler, container: name, startedAt: new Date().toISOString() }
  writeJson(file, pv)
  starting()
  startReaper()
  log(`… ${app} of ${branch} starting on 127.0.0.1:${port} (next dev, ${bundler}, fresh .next)`)
  const tail = () => { const l = docker(['logs', '--tail', '40', name]); return maskSecrets(`${l.stdout}${l.stderr}`, envFile) }
  for (let i = 0; i < 180; i++) {
    if (!previewAlive({ container: name })) { log(tail()); die('the preview stopped', 1) }
    const code = await new Promise(res => http.get({ host: '127.0.0.1', port, path: '/api/ready', headers: { host: `${HOSTS[app]}.${ROOT_DOMAIN}`, 'x-forwarded-proto': 'https' }, timeout: 5000 }, x => { x.resume(); res(x.statusCode) }).on('error', () => res(0)).on('timeout', function () { this.destroy(); res(0) }))
    if (code && code < 500) { log(`preview ready: 127.0.0.1:${port} (/api/ready ${code}); stops after ${idleMinOf(app)} idle minutes`); log(`shots: --app ${app} --base preview:${branch}`); return 0 }
    await sleep(2000)
  }
  log(tail())
  die('the preview did not answer in 6 minutes', 1)
}

function startReaper() {
  const pidFile = `${ROOT}/previews/.reaper.pid`
  // "<pid> <script>": a reaper of an older runner gets a successor (the guard is new); it exits once previews are gone.
  const [pid, script] = (fs.existsSync(pidFile) ? fs.readFileSync(pidFile, 'utf8') : '').trim().split(' ')
  if (Number(pid) && script === process.argv[1]) { try { process.kill(Number(pid), 0); return } catch {} }
  const c = spawn(process.execPath, [process.argv[1], Buffer.from(JSON.stringify(['_reaper'])).toString('base64')], { detached: true, stdio: 'ignore' })
  fs.writeFileSync(pidFile, `${c.pid} ${process.argv[1]}`)
  c.unref()
}
async function reaper() {
  for (let i = 1; ; i++) {
    await sleep(10000)
    await guardMemory().catch(() => {})
    if (i % 6) continue
    reapPreviews()
    if (!previews().length) {
      const pidFile = `${ROOT}/previews/.reaper.pid`
      if (fs.existsSync(pidFile) && fs.readFileSync(pidFile, 'utf8').startsWith(`${process.pid} `)) fs.rmSync(pidFile, { force: true })
      process.exit(0)
    }
  }
}

// ── status / clean ────────────────────────────────────────────────────────────────────────────────────────────────
function cmdStatus() {
  layout()
  reapPreviews()
  const df = p => sh('df', ['-h', '--output=avail,pcent', p]).stdout.trim().split('\n')[1]?.trim()
  log(`box: ${memAvailableGb().toFixed(1)} GB free memory, load ${os.loadavg().map(x => x.toFixed(1)).join(' ')}; / ${df('/')}, /data ${df('/data')}`)
  log(`runner: ${usedGb().toFixed(1)} of its ${BUDGET_GB} GB (previews ${usedGb(PREVIEW_SLICE).toFixed(1)} of ${PREVIEW_TOTAL}); heavy jobs ${slotsBusy('job')}/${KINDS.job.n}, shots ${slotsBusy('shots')}/${KINDS.shots.n}, background ${usedGb(BG_SLICE).toFixed(1)} of ${BG.mem}`)
  for (const f of fs.readdirSync(`${ROOT}/state`).filter(f => f.endsWith('.json'))) {
    const s = readJson(`${ROOT}/state/${f}`, {})
    log(`copy  ${String(s.branch ?? f.slice(0, -5)).padEnd(44)} ${s.sha ? `${s.sha.slice(0, 12)}  synced ${s.syncedAt?.slice(0, 16).replace('T', ' ')}` : 'first sync running'}`)
  }
  for (const pv of previews()) log(`preview ${pv.branch} ${pv.app} :${pv.port} ${previewAlive(pv) ? 'running' : previewHeld(pv) ? 'restarting' : 'stopped'}, idle ${Math.round(pv.idleMin)} min`)
  for (const l of bgLines()) log(l)
  for (const c of [PG.name, REDIS.name]) log(`${c}: ${docker(['inspect', '-f', '{{.State.Status}}', c]).stdout?.trim() || 'not created'}`)
  return 0
}

async function cmdClean(a) {
  const branch = checkBranch(a[0])
  const release = await lockOrSay(`w-${slugOf(branch)}`, {}, `… waiting for ${branch}'s jobs to finish`)
  try {
    for (const app of Object.keys(PREVIEW_SERVICE)) { const pv = readJson(previewFile(branch, app)); if (pv) stopPreview({ ...pv, file: previewFile(branch, app) }) }
    const m = await lockOrSay('mirror', {}, '… waiting for the mirror')
    // The background copy goes too, unless a background job of the branch still runs in it.
    const bgCopy = !bgJobs().some(j => j.branch === branch && bgLive(j))
    try {
      sh('git', ['-C', MIRROR, 'worktree', 'remove', '--force', wtOf(branch)])
      if (bgCopy) sh('git', ['-C', MIRROR, 'worktree', 'remove', '--force', `${wtOf(branch)}@bg`])
      sh('git', ['-C', MIRROR, 'worktree', 'prune'])
    } finally { m() }
    if (bgCopy) { fs.rmSync(`${wtOf(branch)}@bg`, { recursive: true, force: true }); fs.rmSync(`${ROOT}/state/${slugOf(branch)}@bg.json`, { force: true }) }
    fs.rmSync(wtOf(branch), { recursive: true, force: true })
    fs.rmSync(stateFile(branch), { force: true })
    fs.rmSync(`${ROOT}/logs/${slugOf(branch)}`, { recursive: true, force: true })
    log(`removed ${branch}'s copy`)
  } finally { release() }
  return 0
}

// --grep without a regular expression: `|` separates alternatives, `*` (or `.*`) is anything in between, the rest is text.
const textMatcher = pat => {
  const alts = pat.split('|').map(x => x.split(/\.?\*/))
  return l => alts.some(parts => { let i = 0; for (const t of parts) { const j = l.indexOf(t, i); if (j < 0) return false; i = j + t.length } return true })
}

function cmdLog(a) {
  const f = path.resolve(a[0] || '')
  if (!f.startsWith(`${ROOT}/logs/`) || !fs.existsSync(f)) die(`not a runner log: ${a[0]}`)
  let lines = fs.readFileSync(f, 'utf8').split('\n')
  const g = a.indexOf('--grep')
  if (g >= 0) { const has = textMatcher(a[g + 1] || ''); lines = lines.filter(has) }
  const t = a.indexOf('--tail')
  if (t >= 0) lines = lines.slice(-Number(a[t + 1]))
  process.stdout.write(lines.join('\n') + '\n')
  return 0
}

// ── main ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const argv = JSON.parse(Buffer.from(process.argv[2] || 'W10=', 'base64').toString())
const [cmd, ...rest] = argv
// Everything the runner does counts against its memory budget: this process first moves into the runner's slice.
if (!inBudget() && canSudo()) {
  if (!applyBudget()) log(`warning: could not cap the runner at ${BUDGET_GB} GB`)
  const r = spawnSync(scopeArgs(CMD_SLICE)[0], [...scopeArgs(CMD_SLICE).slice(1), process.execPath, ...process.argv.slice(1)], { stdio: 'inherit' })
  process.exit(r.status ?? 130)
}
if (!cmd.startsWith('_')) { watchLaptop(); setInterval(() => guardMemory().catch(() => {}), 10000).unref() }
// Our jobs go first if the box runs out of memory, never the founder's.
try { fs.writeFileSync('/proc/self/oom_score_adj', '1000') } catch {}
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
  _bg: superviseBackground,
}
if (!commands[cmd]) die(`unknown command ${cmd}`)
Promise.resolve().then(() => commands[cmd](rest)).then(code => exitFlushed(code ?? 0), e => { log(String(e?.stack || e)); exitFlushed(1) })
