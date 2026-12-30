// The platform's scheduler: one process starts every job of cron-jobs.json at its time and records the run. It took
// over from one CronJob per job (21,000 pods a day). Deployment: infra/deploy/k8s/platform/45-cron-runner.yaml; back to the
// CronJobs: infra/deploy/k8s/bootstrap/cron-mode.sh.
//   - schedules are read in IST; each job has its own second inside the minute, so a full hour is not 51 calls at once
//   - during a release two runners overlap: every start is claimed in Redis (without it, each minds its own starts)
//   - a start missed while no runner was up, or lost with one, is made up once the records show that nobody did it
import http from 'node:http'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { text } from 'node:stream/consumers'
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

const SEC = 1000
const MIN = 60 * SEC
const IST = 330 // minutes ahead of UTC, the same all year
const LONGEST_GRACE = 360 * MIN
const REPEATS = 3

function field(expr, min, max) {
  const out = new Set()
  for (const part of expr.split(',')) {
    const m = /^(?:\*|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(part)
    if (!m) throw new Error(`bad cron field: ${expr}`)
    const step = m[3] === undefined ? 1 : Number(m[3])
    const from = m[1] === undefined ? min : Number(m[1])
    const to = m[2] !== undefined ? Number(m[2]) : m[1] === undefined || m[3] !== undefined ? max : from
    if (from < min || to > max || from > to || step < 1) throw new Error(`bad cron field: ${expr}`)
    for (let v = from; v <= to; v += step) out.add(v)
  }
  return out
}

/** A five-field cron expression as a test for one minute (minutes since the epoch), read in IST. */
export function schedule(expr) {
  const f = expr.trim().split(/\s+/)
  if (f.length !== 5) throw new Error(`bad cron expression: ${expr}`)
  const minutes = field(f[0], 0, 59)
  const hours = field(f[1], 0, 23)
  const days = field(f[2], 1, 31)
  const months = field(f[3], 1, 12)
  const weekdays = field(f[4], 0, 7)
  if (weekdays.has(7)) weekdays.add(0)
  const both = f[2] === '*' || f[4] === '*'
  return minute => {
    const d = new Date((minute + IST) * MIN)
    if (!minutes.has(d.getUTCMinutes()) || !hours.has(d.getUTCHours()) || !months.has(d.getUTCMonth() + 1)) return false
    const day = days.has(d.getUTCDate())
    const weekday = weekdays.has(d.getUTCDay())
    return both ? day && weekday : day || weekday
  }
}

/** The ms inside the minute at which the i-th job starts: spread over 50 s, the same after every restart. */
export const offsetOf = i => Math.floor((((i + 1) * 0.6180339887498949) % 1) * 50 * SEC)

/** How late a start may still be made: half the interval, between 2 minutes and 6 hours. */
export const graceOf = everyS => Math.min(Math.max((everyS * SEC) / 2, 2 * MIN), LONGEST_GRACE)

const iso = minute => new Date(minute * MIN).toISOString()

/**
 * The scheduler without its clock and network: tick() once a second does what is due.
 * claims: take(job, minute, late) → 'mine' | 'done' | 'busy', free(job, minute?, late); a rejection means nobody knows.
 * api: trouble() → why it can't be used or null, call(job) → { ok, error, detail }, record(id, outcome) → { failed, error },
 * lastRuns() → { id: iso }.
 */
export function createRunner({ jobs, claims, api, now = Date.now, log = () => {} }) {
  const plan = jobs.map((job, i) => ({
    ...job, due: schedule(job.schedule), offset: offsetOf(i), grace: graceOf(job.everyS), limit: job.limitS * SEC,
  }))
  const pending = new Map() // job id → its newest start still to be made
  const running = new Map() // job id → { minute, since }
  const streaks = new Map() // job id → failures in a row
  const calls = new Set()
  const count = { runs: 0, failed: 0, skipped: 0, madeUp: 0 }
  let missed = [] // starts that another runner had, still to be looked up
  let planned = null // the newest minute whose starts are planned
  let first = null
  let up = false // the controller answers
  let trouble = null // why not
  let stopping = false
  let lastTick = now()

  const reach = yes => {
    if (up !== yes) log(yes ? 'info' : 'warn', yes ? 'the controller answers' : 'the controller is away: starts wait')
    up = yes
  }
  const skip = (s, why) => {
    count.skipped++
    if (up) log('warn', 'cron start skipped', { job: s.job.id, due: iso(s.minute), why })
  }

  // A start that another runner had, begun at `began`, is looked up once its run would have ended, so one still going is
  // not started twice; a job that comes round sooner than that just waits.
  function watch(job, minute, began) {
    const from = began + job.limit + 30 * SEC
    if (from < minute * MIN + job.grace) missed.push({ job, minute, from })
  }

  // The newest start of each job from before this process.
  function lookBack(t) {
    for (const job of plan) {
      let m = planned
      while (m * MIN + job.grace >= t && !job.due(m)) m--
      if (m * MIN + job.grace >= t) watch(job, m, m * MIN + job.offset)
    }
  }

  async function lookUp(t) {
    const ripe = missed.filter(s => s.from <= t)
    if (!ripe.length) return
    missed = missed.filter(s => s.from > t)
    const runs = await api.lastRuns().catch(() => null)
    for (const s of ripe) {
      if (t - s.minute * MIN >= s.job.grace) continue
      if (!runs) {
        missed.push({ ...s, from: t + 10 * SEC })
        continue
      }
      // Never recorded: a new job, which waits for its own time.
      const last = Date.parse(runs[s.job.id] ?? '')
      if (!last || last >= s.minute * MIN || pending.has(s.job.id) || running.has(s.job.id)) continue
      count.madeUp++
      log('info', 'making up a missed cron start', { job: s.job.id, due: iso(s.minute) })
      pending.set(s.job.id, { job: s.job, minute: s.minute, at: t, lost: 0, late: true })
    }
  }

  async function finish(job, outcome) {
    const recorded = await api.record(job.id, outcome).catch(err => {
      log('warn', 'cron run not recorded', { job: job.id, error: err.message })
      return { failed: !outcome.ok, error: outcome.error }
    })
    if (!recorded.failed) return void streaks.delete(job.id)
    count.failed++
    const inARow = (streaks.get(job.id) ?? 0) + 1
    streaks.set(job.id, inARow)
    log(inARow === 3 ? 'error' : 'warn', inARow === 3 ? 'cron job keeps failing' : 'cron job failed', { job: job.id, error: recorded.error, inARow })
  }

  async function start(s) {
    const { job, minute, late } = s
    running.set(job.id, { minute, since: now() })
    let again = false
    try {
      const claim = await claims.take(job, minute, late).catch(() => 'mine')
      if (claim === 'busy' && !late) return void (again = true)
      // Another runner has this start, and may yet be lost with it; or runs the job just as this one makes it up.
      if (claim === 'busy' || (claim === 'done' && !late)) return watch(job, minute, now())
      if (claim === 'done') return
      const outcome = await api.call(job).catch(err => {
        // Nothing got there: the start waits until the controller is back. A run that was cut off is made again; a release
        // takes the controller's pods one after the other, so that may happen more than once.
        again = !err.reached || (!err.late && s.lost++ < REPEATS)
        return { ok: false, error: err.message }
      })
      await claims.free(job, again ? minute : undefined, late).catch(() => {})
      if (again) return reach(false)
      count.runs++
      await finish(job, outcome)
    } finally {
      running.delete(job.id)
      if (again && stopping) log('warn', 'cron start left to the next runner', { job: job.id, due: iso(minute) })
      else if (again) pending.has(job.id) ? skip(s, 'the next one is due') : pending.set(job.id, s)
    }
  }

  async function tick() {
    if (!stopping && !up) {
      const why = await api.trouble()
      if (why && why !== trouble) log('warn', 'waiting for the controller', { why })
      trouble = why
      if (!why) reach(true)
    }
    const t = now()
    const minute = Math.floor(t / MIN)
    if (planned === null && up) {
      // At least 30 s ahead: at the switch-over the next minute's CronJobs may not be suspended yet.
      planned = Math.floor((t + 30 * SEC) / MIN)
      first = planned + 1
      lookBack(t)
      log('info', 'cron runner started', { jobs: plan.length, from: iso(first) })
    }
    if (planned !== null && !stopping) {
      for (let m = Math.max(planned + 1, minute - LONGEST_GRACE / MIN); m <= minute; m++) {
        for (const job of plan) {
          if (!job.due(m)) continue
          if (pending.has(job.id)) skip(pending.get(job.id), 'the next one is due')
          pending.set(job.id, { job, minute: m, at: m * MIN + job.offset, lost: 0 })
        }
      }
      planned = Math.max(planned, minute)
      if (up) await lookUp(t)
      let room = 4 // starts per tick, so what piled up goes out one after the other
      for (const s of [...pending.values()].filter(p => p.at <= t).sort((a, b) => a.at - b.at)) {
        if (t - s.minute * MIN - s.job.offset > s.job.grace) {
          pending.delete(s.job.id)
          skip(s, 'too late')
        } else if (up && room > 0 && !stopping && !running.has(s.job.id)) {
          room--
          pending.delete(s.job.id)
          const run = start(s).catch(err => log('error', 'cron start broke', { job: s.job.id, error: err.message }))
          calls.add(run)
          run.finally(() => calls.delete(run))
        }
      }
    }
    lastTick = now()
  }

  return {
    tick,
    /** Starts nothing more; resolves when the runs under way have ended. */
    async stop() {
      stopping = true
      pending.clear()
      while (calls.size) await Promise.all(calls)
    },
    status: () => ({
      ready: first !== null && !stopping && now() >= first * MIN,
      alive: now() - lastTick < 150 * SEC,
      controller: up,
      trouble: up ? null : trouble,
      jobs: plan.length,
      ...count,
      waiting: pending.size,
      running: [...running].map(([job, r]) => ({ job, due: iso(r.minute), seconds: Math.round((now() - r.since) / SEC) })),
      failing: [...streaks].filter(([, n]) => n >= 3).map(([job, inARow]) => ({ job, inARow })),
    }),
  }
}

const TAKE = `
local owner = redis.call('get', KEYS[1])
if owner and owner ~= ARGV[1] then return 'done' end
local busy = redis.call('get', KEYS[2])
if busy and busy ~= ARGV[1] then return 'busy' end
redis.call('set', KEYS[1], ARGV[1], 'EX', ARGV[2])
redis.call('set', KEYS[2], ARGV[1], 'PX', ARGV[3])
if KEYS[3] then redis.call('set', KEYS[3], ARGV[1], 'EX', ARGV[2]) end
return 'mine'`
const FREE = `
for _, key in ipairs(KEYS) do
  if redis.call('get', key) == ARGV[1] then redis.call('del', key) end
end`

/** Who makes which start, shared by the runners: a start stays claimed, a job is busy while its run lasts. */
export function redisClaims(redis, id = randomUUID()) {
  const busy = job => `cron:running:${job.id}`
  // A start made up has a claim of its own, as the first one may be a dead runner's. It takes that one over as well: a
  // runner still waiting with this start leaves it.
  const claims = (job, minute, late) => [...(late ? [`cron:claim:${job.id}:${minute}:late`] : []), `cron:claim:${job.id}:${minute}`]
  const run = (script, keys, ...args) => redis.eval(script, keys.length, ...keys, id, ...args)
  return {
    take(job, minute, late) {
      const [own, ...first] = claims(job, minute, late)
      return run(TAKE, [own, busy(job), ...first], Math.ceil((job.grace + job.limit) / SEC) + 120, job.limit + 2 * SEC)
    },
    /** The run has ended; with its minute, the start was not made and may be taken again. */
    free: (job, minute, late) => run(FREE, [busy(job), ...(minute === undefined ? [] : claims(job, minute, late))]),
  }
}

/** One HTTP call on a connection of its own. Rejects with `reached` (a connection was made) and `late` (time is up). */
function request(url, { method = 'GET', headers = {}, body, timeoutMs }) {
  return new Promise((resolve, reject) => {
    let reached = false
    let late = false
    const send = body === undefined ? headers : { ...headers, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }
    const req = http.request(url, { method, agent: false, headers: send })
    const limit = setTimeout(() => {
      late = reached
      req.destroy(new Error(reached ? `no answer within ${timeoutMs / SEC} s` : 'no connection'))
    }, timeoutMs)
    const connecting = setTimeout(() => reached || req.destroy(new Error('no connection')), Math.min(10 * SEC, timeoutMs))
    const done = () => {
      clearTimeout(limit)
      clearTimeout(connecting)
    }
    const fail = err => {
      done()
      reject(Object.assign(new Error(err.message || err.code || 'request failed'), { reached, late }))
    }
    req.on('socket', socket => socket.once('connect', () => (reached = true)))
    req.on('error', fail)
    req.on('response', res =>
      text(res).then(answer => {
        done()
        resolve({ status: res.statusCode, ok: res.statusCode >= 200 && res.statusCode < 300, text: answer })
      }, fail)
    )
    req.end(body)
  })
}

const json = s => {
  try {
    return JSON.parse(s)
  } catch {
    return undefined
  }
}

/** The controller's routes. `secret` is read at each call, so a new one needs no restart. */
export function controllerApi(base, secret) {
  const auth = () => ({ Authorization: `Bearer ${secret()}` })
  const records = `${base}/api/internal/cron-record`
  return {
    /** Asks the route every run is recorded through: it wants the same secret as the jobs, and the database. */
    trouble: () => request(records, { headers: auth(), timeoutMs: 5 * SEC }).then(r => (r.ok ? null : `HTTP ${r.status}`), err => err.message),
    async call(job) {
      const res = await request(base + job.path, { method: job.method, headers: auth(), body: job.body, timeoutMs: job.limitS * SEC })
      const detail = json(res.text)
      if (res.ok) return { ok: true, detail }
      const reason = typeof detail?.error === 'string' ? `: ${detail.error}` : ''
      return { ok: false, error: `HTTP ${res.status}${reason}`.slice(0, 500), detail }
    },
    async record(jobId, { ok, error, detail }) {
      const body = JSON.stringify({ jobId, ok, errorMsg: error, detail })
      for (let attempt = 1; ; attempt++) {
        const res = await request(records, { method: 'POST', headers: auth(), body, timeoutMs: 15 * SEC }).catch(err => ({ status: 0, why: err.message }))
        if (res.ok) {
          const answer = json(res.text)
          return { failed: answer?.failed ?? !ok, error: answer?.error ?? error }
        }
        if (attempt === 3 || (res.status >= 400 && res.status < 500)) throw new Error(res.why ?? `HTTP ${res.status}`)
        await sleep(attempt * 2 * SEC)
      }
    },
    async lastRuns() {
      const res = await request(records, { headers: auth(), timeoutMs: 5 * SEC })
      const runs = res.ok && json(res.text)?.runs
      if (!runs) throw new Error(`HTTP ${res.status}`)
      return runs
    },
  }
}

async function main() {
  const log = (level, msg, fields = {}) =>
    console.log(JSON.stringify({ level, time: new Date().toISOString(), service: 'jeffi-stores-cron-runner', msg, ...fields }))
  const secret = () => (process.env.CRON_SECRET_FILE ? readFileSync(process.env.CRON_SECRET_FILE, 'utf8').trim() : process.env.CRON_SECRET)
  if (!secret()) throw new Error('CRON_SECRET_FILE or CRON_SECRET is needed')

  const { default: Redis } = await import('ioredis')
  const redis = new Redis(process.env.REDIS_URL, {
    enableOfflineQueue: false, maxRetriesPerRequest: 0, connectTimeout: 3 * SEC, commandTimeout: 2 * SEC, retryStrategy: n => Math.min(n * 500, 5 * SEC),
  })
  let away = false
  redis.on('ready', () => {
    if (away) log('info', 'redis is back')
    away = false
  })
  redis.on('error', err => {
    if (!away) log('warn', 'redis is away: this runner minds its own starts only', { error: err.message })
    away = true
  })

  const jobs = JSON.parse(readFileSync(new URL('./cron-jobs.json', import.meta.url), 'utf8'))
  const base = process.env.CONTROLLER_URL || 'http://jeffi-stores-controller-service.jeffi.svc.cluster.local:3000'
  const runner = createRunner({ jobs, claims: redisClaims(redis), api: controllerApi(base, secret), log })

  http
    .createServer((req, res) => {
      const status = { ...runner.status(), redis: redis.status }
      const ok = req.url === '/healthz' ? status.alive : req.url === '/readyz' ? status.ready : req.url === '/status'
      res.writeHead(ok ? 200 : 503, { 'Content-Type': 'application/json' }).end(JSON.stringify(status))
    })
    .listen(Number(process.env.PORT || 8080))

  let stopping = false
  const stop = async signal => {
    if (stopping) return
    stopping = true
    log('info', 'cron runner stops', { signal, running: runner.status().running.map(r => r.job) })
    await runner.stop()
    process.exit(0)
  }
  process.on('SIGTERM', () => stop('SIGTERM'))
  process.on('SIGINT', () => stop('SIGINT'))
  setInterval(() => {
    const { runs, failed, skipped, madeUp } = runner.status()
    log('info', 'cron runner', { runs, failed, skipped, madeUp })
  }, 60 * MIN).unref()

  for (;;) {
    await runner.tick().catch(err => log('error', 'cron tick broke', { error: err.message }))
    await sleep(SEC - (Date.now() % SEC))
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
