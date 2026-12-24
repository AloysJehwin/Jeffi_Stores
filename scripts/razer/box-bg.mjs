// run --background: one long job at a time (a video render), detached from the laptop. A supervisor in its own
// systemd service under BG_SLICE (BG.mem, low CPU weight) syncs the branch's background copy, waits for room, runs the
// command, and when the memory guard or waiting work stops it, waits BG.restartMin and for room, then runs it again.
// It never takes the heavy slot. Later background jobs queue behind the running one.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import { ROOT, BG, BG_SLICE, JOB_ENV, log, die, sleep, sh, readJson, writeJson, slugOf, lock, noRoom, waitFor, sync, canSudo, layout, bgFile, bgJobs, bgLive } from './box-lib.mjs'

const stamp = () => new Date().toISOString().slice(0, 16).replace('T', ' ')

export async function startBackground(branch, script, opts) {
  if (opts.some(o => ['--db', '--redis', '--light'].includes(o))) die('--background goes alone: no --db, --redis or --light')
  if (!canSudo()) die('the background lane needs sudo -n on the box')
  layout()
  const id = `${slugOf(branch)}-${Date.now().toString(36)}`
  const unit = `jeffi-runs-bg-${Date.now().toString(36)}`
  const j = { id, branch, script, unit, log: `${ROOT}/logs/bg-${id}.log`, state: 'queued', since: Date.now(), restarts: 0 }
  writeJson(bgFile(id), j)
  const ahead = bgJobs().filter(o => o.id !== id && bgLive(o))
  const payload = Buffer.from(JSON.stringify(['_bg', id])).toString('base64')
  // The lane's cap and weights sit on its slice: they hold the supervisor and its job's scope together.
  sh('sudo', ['-n', 'systemctl', 'set-property', '--runtime', BG_SLICE, `MemoryMax=${BG.mem}`, 'MemorySwapMax=0', `CPUWeight=${BG.cpuWeight}`, 'IOWeight=10'])
  const r = sh('sudo', ['-n', 'systemd-run', '-q', '--collect', `--unit=${unit}`, `--slice=${BG_SLICE}`, `--uid=${process.getuid()}`, `--gid=${process.getgid()}`,
    '--', 'env', `PATH=${process.env.PATH}`, `HOME=${process.env.HOME}`, ...Object.entries(process.env).filter(([k]) => k.startsWith('JEFFI_')).map(([k, v]) => `${k}=${v}`),
    process.execPath, process.argv[1], payload])
  if (r.status !== 0) { fs.rmSync(bgFile(id), { force: true }); die(`could not start the background job: ${(r.stderr || '').trim()}`) }
  log(`background job ${id}: ${ahead.length ? `queued behind ${ahead.map(o => o.id).join(', ')}` : `runs once ${BG.gb} GB of the budget is free`} (${BG.mem} cap, low CPU weight)`)
  log(`its log: ${j.log}   (run.mjs log ${j.log} --tail 40; status; run ${branch} --background --stop)`)
  return 0
}

export function stopBackground(branch) {
  const live = bgJobs().filter(j => j.branch === branch && bgLive(j))
  if (!live.length) die(`no background job of ${branch} is running`)
  for (const j of live) {
    sh('sudo', ['-n', 'systemctl', 'stop', j.unit])
    sh('sudo', ['-n', 'systemctl', 'stop', `${j.unit}-job-*.scope`]) // every run's scope, should one outlive its run
    sh('sudo', ['-n', 'systemctl', 'reset-failed', `${j.unit}*`]) // a killed scope stays listed as failed until then
    log(`stopped background job ${j.id}`)
  }
  return 0
}

export const bgLines = () => bgJobs().filter(j => bgLive(j) || Date.now() - (j.ended ?? j.since) < 86400000).sort((a, b) => a.since - b.since)
  .map(j => `background ${j.id} ${bgLive(j) ? j.state : j.state === 'running' ? 'lost' : j.state}${j.restarts ? `, restarted ${j.restarts}×` : ''}: ${j.script.slice(0, 70)}  (${j.log})`)

// The supervisor (box.mjs _bg <id>), inside the job's service.
export async function superviseBackground([id]) {
  const f = bgFile(id)
  const set = patch => { const j = { ...readJson(f, {}), ...patch }; writeJson(f, j); return j }
  let j = set({ pid: process.pid })
  const say = m => fs.appendFileSync(j.log, `[${stamp()} UTC] ${m}\n`)
  let child = null, stopWhy = null, cancelled = false, scope = ''
  // The job runs in its own scope: stopping it stops every process in its cgroup, even those that left its process
  // group (22 Dec: a render's Chrome outlived the group's SIGKILL and kept failing items for 12 minutes).
  const kill = () => {
    if (!child) return
    const s = scope
    sh('sudo', ['-n', 'systemctl', 'kill', '-s', 'SIGTERM', s])
    setTimeout(() => sh('sudo', ['-n', 'systemctl', 'kill', '-s', 'SIGKILL', s]), 10000).unref()
  }
  // The scope's last process, not its first, ends a run. The first can die of SIGTERM while one that handles it lives
  // on (22 Dec: Playwright's SIGTERM handler kept render.mjs looping on a closed browser; 11 restarts, 11 copies).
  const endScope = async () => {
    const active = () => sh('systemctl', ['is-active', '--quiet', scope]).status === 0
    for (let i = 0; i < 24 && active(); i++) await sleep(500)
    if (active()) { say('a process of the run outlived it; killed'); sh('sudo', ['-n', 'systemctl', 'kill', '-s', 'SIGKILL', scope]) }
    for (let i = 0; i < 20 && active(); i++) await sleep(500)
    if (active()) sh('sudo', ['-n', 'systemctl', 'stop', scope])
    sh('sudo', ['-n', 'systemctl', 'reset-failed', scope])
  }
  process.on('SIGUSR2', () => { if (child && !stopWhy) { stopWhy = readJson(f, {}).stopWhy || 'memory ran short'; kill() } })
  process.on('SIGTERM', () => {
    cancelled = true
    say('stopped by request (run --background --stop)')
    set({ state: 'cancelled', ended: Date.now() })
    if (scope) sh('sudo', ['-n', 'systemctl', 'stop', scope])
    process.exit(0)
  })
  say(`queued: ${j.script} in ${j.branch}`)
  const lane = await lock(process.env.JEFFI_BG_LANE || 'bg', { wait: 30 * 86400 }) // one at a time; later ones wait here (the variable: tests only)
  if (!lane || cancelled) return 0
  try {
    let wt
    for (;;) {
      set({ state: 'waiting' })
      let said = false
      await waitFor(() => { const why = noRoom(BG.gb, { yieldBg: false }); if (why && !said) { say(`waiting for room: ${why}`); said = true } return why })
      if (cancelled) return 0
      // Synced once, after the first wait (npm ci needs room too): a restart runs the same code.
      if (!wt) { ({ wt } = await sync(j.branch, { quiet: true, copy: 'bg' })); say(`synced ${j.branch} into its background copy ${wt}`) }
      j = set({ state: 'running', stopWhy: null, startedAt: Date.now() })
      say(j.restarts ? `starting again (${j.restarts}× so far)` : 'starting')
      const out = fs.openSync(j.log, 'a')
      scope = `${j.unit}-job-${(j.restarts || 0) + 1}.scope`
      j = set({ jobUnit: scope })
      const env = { ...process.env, ...JOB_ENV, NODE_OPTIONS: '--max-old-space-size=3072' }
      child = spawn('sudo', ['-n', 'systemd-run', '--scope', '-q', `--unit=${scope}`, `--slice=${BG_SLICE}`, `--uid=${process.getuid()}`, `--gid=${process.getgid()}`,
        '--', 'env', ...Object.entries(env).filter(([k]) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(k)).map(([k, v]) => `${k}=${v}`),
        'nice', '-n', '19', 'ionice', '-c3', 'bash', '-c', j.script], { cwd: wt, stdio: ['ignore', out, out] })
      const code = await new Promise(resolve => child.on('close', c => resolve(c ?? 1)))
      fs.closeSync(out)
      await endScope()
      child = null
      if (cancelled) return 0
      if (stopWhy) {
        say(`stopped: ${stopWhy}. It starts again in ${BG.restartMin} min, once there is room; a --skip-existing run loses only the file in progress.`)
        j = set({ state: 'stopped', restarts: (j.restarts || 0) + 1, stopWhy: null })
        stopWhy = null
        await sleep(BG.restartMin * 60000)
        continue
      }
      say(code === 0 ? 'done' : `failed (exit ${code}); not restarted`)
      set({ state: code === 0 ? 'done' : 'failed', exit: code, ended: Date.now() })
      return code
    }
  } catch (e) {
    say(`supervisor error: ${e?.message || e}`)
    set({ state: 'failed', ended: Date.now() })
    return 1
  } finally { lane() }
}

