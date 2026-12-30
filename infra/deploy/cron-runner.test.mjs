// The cron runner on a clock of its own: every start made once, whatever happens to runners, controller or Redis.
// Run: node --test infra/deploy/cron-runner.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { controllerApi, createRunner, graceOf, offsetOf, redisClaims, schedule } from './cron-runner.mjs'

const MIN = 60_000
const JOBS = JSON.parse(fs.readFileSync(new URL('./cron-jobs.json', import.meta.url), 'utf8'))
const ist = s => Date.parse(`${s}+05:30`)
const flush = () => new Promise(r => setImmediate(r))

// The times a schedule means, worked out another way than the runner does.
const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hourCycle: 'h23', minute: 'numeric', hour: 'numeric', day: 'numeric', month: 'numeric', weekday: 'short' })
const clocks = new Map()
function clock(t) {
  if (!clocks.has(t)) {
    const p = Object.fromEntries(parts.formatToParts(t).map(x => [x.type, x.value]))
    clocks.set(t, [p.minute, p.hour, p.day, p.month, ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday)].map(Number))
  }
  return clocks.get(t)
}
function dueMinutes(expr, from, to) {
  const fields = expr.split(' ')
  const out = []
  for (let t = Math.ceil(from / MIN) * MIN; t < to; t += MIN) {
    const now = clock(t)
    if (fields.every((f, i) => f === '*' || (f.startsWith('*/') ? now[i] % Number(f.slice(2)) === 0 : now[i] === Number(f)))) out.push(t)
  }
  return out
}

/** A cluster with its own clock: runners come and go, the controller answers, is away, or cuts a run off. */
function cluster({ jobs = JOBS, start, takes = () => 2000, redis = true, runs = {}, answer = () => ({ ok: true }) }) {
  const w = { t: start, away: false, calls: [], records: [], logs: [], runs, lastRunsFails: false, runners: [] }
  let timers = []
  let joined = 0
  const wait = ms => new Promise((resolve, reject) => timers.push({ at: w.t + ms, resolve, reject }))
  const keys = new Map() // the claims, as the Lua scripts keep them
  const live = k => (keys.get(k)?.until > w.t ? keys.get(k).id : undefined)
  const dead = new Set()
  const names = (job, minute, late) => [...(late ? [`c:${job.id}:${minute}:late`] : []), `c:${job.id}:${minute}`]
  const claimsOf = id => ({
    async take(job, minute, late) {
      if (!redis) throw new Error('redis is away')
      const claims = names(job, minute, late)
      if (live(claims[0]) && live(claims[0]) !== id) return 'done'
      if (live(job.id) && live(job.id) !== id) return 'busy'
      for (const k of claims) keys.set(k, { id, until: w.t + job.grace + job.limit + 120_000 })
      keys.set(job.id, { id, until: w.t + job.limit + 2000 })
      return 'mine'
    },
    async free(job, minute, late) {
      if (!redis) throw new Error('redis is away')
      for (const k of [job.id, ...(minute === undefined ? [] : names(job, minute, late))]) if (live(k) === id) keys.delete(k)
    },
  })
  const never = () => Object.assign(new Error('connect ECONNREFUSED'), { reached: false, late: false })
  w.join = (behind = 0) => {
    const id = `runner-${joined++}`
    const api = {
      trouble: async () => (w.away ? 'connect ECONNREFUSED' : null),
      async call(job) {
        if (w.away) throw never()
        const call = { job: job.id, at: w.t, runner: id }
        w.calls.push(call)
        const how = answer(call, w)
        if (how instanceof Error) throw how
        const cut = new Promise((_, reject) => (call.cut = () => reject(Object.assign(new Error('socket hang up'), { reached: true, late: false }))))
        await Promise.race([cut, wait(Math.min(takes(call), job.limitS * 1000))])
        if (dead.has(id)) return new Promise(() => {})
        call.end = w.t
        return how
      },
      async record(jobId, outcome) {
        if (w.away) throw never()
        w.records.push({ job: jobId, at: w.t, ...outcome })
        w.runs[jobId] = new Date(w.t).toISOString()
        return { failed: !outcome.ok, error: outcome.error }
      },
      async lastRuns() {
        if (w.away || w.lastRunsFails) throw new Error('HTTP 405')
        return w.runs
      },
    }
    const runner = createRunner({ jobs, claims: claimsOf(id), api, now: () => w.t - behind, log: (level, msg, f) => w.logs.push({ level, msg, ...f }) })
    w.runners.push(runner)
    runner.id = id
    return runner
  }
  w.leave = runner => (w.runners = w.runners.filter(r => r !== runner))
  /** Gone from one second to the next: its runs are never recorded, its claims stay. */
  w.kill = runner => (dead.add(runner.id), w.leave(runner))
  w.until = async (to, each) => {
    while (w.t < to) {
      w.t += 1000
      const ripe = timers.filter(x => x.at <= w.t)
      timers = timers.filter(x => x.at > w.t)
      ripe.forEach(x => x.resolve())
      await flush()
      await each?.()
      for (const r of w.runners) await r.tick()
      await flush()
    }
  }
  w.of = job => w.calls.filter(c => c.job === job)
  return w
}
const job = (id, sched, everyS, limitS = Math.min(Math.max(50, everyS - 30), 290)) => ({ id, schedule: sched, method: 'GET', path: `/api/cron/${id}`, limitS, everyS })
const at = (calls, clock) => calls.map(c => new Date(c.at + 330 * MIN).toISOString().slice(11, clock ? 19 : 16))

test('schedules are read in IST', () => {
  const due = (expr, when) => schedule(expr)(ist(when) / MIN)
  assert.equal(due('30 10 * * *', '2026-12-29T10:30:00'), true)
  assert.equal(due('30 10 * * *', '2026-12-29T16:00:00'), false) // 10:30 in UTC
  assert.equal(due('0 9 * * 1', '2026-12-28T09:00:00'), true) // a Monday
  assert.equal(due('0 9 * * 1', '2026-12-29T09:00:00'), false)
  assert.equal(due('30 3 * * 0', '2026-12-27T03:30:00'), true) // Sunday in India, still Saturday in UTC
  assert.equal(due('30 3 * * 7', '2026-12-27T03:30:00'), true)
  assert.equal(due('8 */6 * * *', '2026-12-29T18:08:00'), true)
  assert.equal(due('0-10/5,30 1 1 1 *', '2027-01-01T01:05:00'), true)
  assert.equal(due('0 0 13 * 5', '2026-12-13T00:00:00'), true) // day of month or weekday, when both are given
  for (const bad of ['* * * *', '60 * * * *', '* 24 * * *', '*/0 * * * *', '5-1 * * * *', 'x * * * *', '']) assert.throws(() => schedule(bad), bad)
})

test('every job starts once at each of its times, from Sunday to Monday, and the full hour is spread out', async () => {
  const start = ist('2026-12-27T03:00:10')
  const end = ist('2026-12-28T09:30:00')
  const w = cluster({ start })
  w.join()
  await w.until(end)
  const from = ist('2026-12-27T03:01:00')
  for (const [i, j] of JOBS.entries()) {
    const want = dueMinutes(j.schedule, from, end)
    const got = w.of(j.id).map(c => c.at)
    assert.ok(want.length > 0, j.id)
    assert.deepEqual(got.map(t => Math.floor(t / MIN) * MIN), want, j.id)
    for (const t of got) assert.ok((t % MIN) - offsetOf(i) < 1000 && (t % MIN) - offsetOf(i) >= 0, `${j.id} at its own second`)
  }
  assert.ok(w.calls.length > 25_000)
  const perSecond = new Map()
  for (const c of w.calls) perSecond.set(c.at, (perSecond.get(c.at) ?? 0) + 1)
  assert.ok(Math.max(...perSecond.values()) <= 3, 'no more than 3 starts in one second')
  assert.equal(w.runners[0].status().skipped, 0)
  assert.equal(w.records.length, w.calls.length)
})

test('a release: the next runner joins, the old one stops; nothing is left out or made twice', async () => {
  const hour = ist('2026-12-29T03:00:00') // the busiest minute: every step and the daily default
  for (let k = 0; k < 24; k++) {
    const start = hour - 6 * MIN
    const end = hour + 6 * MIN
    // Long runs too, so the old runner still works on a job when the new one wants it.
    const w = cluster({ start, takes: c => 1000 * ((c.at / 1000) % 45) })
    const old = w.join()
    const joins = hour - 95_000 + k * 7000
    let next
    let ready
    let leaves
    await w.until(end, async () => {
      if (!next && w.t >= joins) next = w.join(3000) // its clock is 3 s behind
      if (next?.status().ready) ready ??= w.t
      if (!leaves && w.t >= ready + (k % 5) * 13_000) {
        leaves = old.stop().then(() => w.leave(old))
        assert.equal(old.status().ready, false)
      }
    })
    assert.ok(leaves, 'the old runner was told to stop')
    for (const j of JOBS) {
      const want = dueMinutes(j.schedule, hour - 5 * MIN, end - MIN)
      const got = w.of(j.id).map(c => Math.floor(c.at / MIN) * MIN).filter(t => t >= hour - 5 * MIN && t < end - MIN)
      assert.deepEqual(got, want, `${j.id}, second runner ${(joins - hour) / 1000} s from the hour`)
    }
    assert.equal(new Set(w.calls.map(c => c.runner)).size, 2)
  }
})

test("a start waits while another runner's run of the job goes on, and is not lost when that runner leaves", async () => {
  const w = cluster({ jobs: [job('minutely', '* * * * *', 60, 55)], start: ist('2026-12-29T10:00:10'), takes: () => 55_000 })
  const old = w.join()
  w.join()
  // Away until 10:01:50, so 10:01's run starts late and is still going when 10:02's is due.
  await w.until(ist('2026-12-29T10:06:00'), () => {
    w.away = w.t >= ist('2026-12-29T10:01:00') && w.t < ist('2026-12-29T10:01:50')
    if (w.t === ist('2026-12-29T10:01:55')) old.stop()
  })
  const calls = w.of('minutely')
  assert.deepEqual(at(calls, true).slice(0, 3), ['10:01:50', '10:02:45', '10:03:40'])
  assert.deepEqual(calls.slice(0, 2).map(c => c.runner), ['runner-0', 'runner-1'])
  for (let i = 1; i < calls.length; i++) assert.ok(calls[i].at >= calls[i - 1].end, 'the one before has ended')
})

test('without Redis one runner still makes each start once', async () => {
  const start = ist('2026-12-29T09:00:10')
  const w = cluster({ start, redis: false })
  w.join()
  await w.until(ist('2026-12-29T11:00:00'))
  for (const j of JOBS) assert.equal(w.of(j.id).length, dueMinutes(j.schedule, start, w.t).length, j.id)
})

test('a start missed while no runner was up is made up once, unless it was done or is new', async () => {
  const jobs = [
    job('daily', '30 10 * * *', 86_400), job('by_hand', '30 10 * * *', 86_400), job('brand_new', '30 10 * * *', 86_400),
    job('hourly', '35 * * * *', 3600), job('minutely', '* * * * *', 60, 55), job('long_ago', '0 3 * * *', 86_400),
  ]
  const yesterday = new Date(ist('2026-12-28T10:30:40')).toISOString()
  const w = cluster({
    jobs, start: ist('2026-12-29T10:50:00'),
    runs: { daily: yesterday, by_hand: new Date(ist('2026-12-29T10:41:00')).toISOString(), hourly: new Date(ist('2026-12-29T09:35:20')).toISOString(), minutely: yesterday, long_ago: yesterday },
  })
  w.lastRunsFails = true
  w.join()
  await w.until(ist('2026-12-29T10:50:30'))
  assert.equal(w.calls.length, 0, 'not known yet: nothing is started twice on a guess')
  w.lastRunsFails = false
  await w.until(ist('2026-12-29T11:20:00'))
  assert.deepEqual(at(w.of('daily')), ['10:50'])
  assert.deepEqual(at(w.of('hourly')), ['10:50'])
  for (const id of ['by_hand', 'brand_new', 'long_ago']) assert.equal(w.of(id).length, 0, id)
  assert.deepEqual(at(w.of('minutely')).slice(0, 2), ['10:51', '10:52'])
  assert.equal(w.runners[0].status().madeUp, 2)
})

test('a runner killed in the middle of a run: the next one makes that start up, once', async () => {
  const daily = { daily: new Date(ist('2026-12-28T10:30:40')).toISOString() }
  const w = cluster({ jobs: [job('daily', '30 10 * * *', 86_400)], start: ist('2026-12-29T10:28:00'), runs: daily, takes: () => 200_000 })
  const old = w.join()
  await w.until(ist('2026-12-29T10:31:30'))
  assert.equal(w.of('daily').length, 1)
  w.kill(old)
  // Two of them, as when a release follows at once: only one makes it up.
  w.join()
  w.join()
  await w.until(ist('2026-12-29T17:00:00'))
  assert.deepEqual(at(w.of('daily')), ['10:30', '10:35'])
  assert.deepEqual(w.records.map(r => r.ok), [true])
})

test('a run that is cut while its runner stops is made up by the next one, whichever of the two had the start', async () => {
  for (const joins of ['2026-12-29T10:29:05', '2026-12-29T10:30:50']) {
    const daily = { daily: new Date(ist('2026-12-28T10:30:40')).toISOString() }
    const w = cluster({ jobs: [job('daily', '30 10 * * *', 86_400)], start: ist('2026-12-29T10:20:00'), runs: daily, takes: c => (w.calls.length > 1 ? 5000 : c && 120_000) })
    const old = w.join()
    await w.until(ist('2026-12-29T12:00:00'), () => {
      if (w.t === ist(joins)) w.join()
      if (w.t === ist('2026-12-29T10:31:10')) old.stop().then(() => w.leave(old))
      if (w.t === ist('2026-12-29T10:31:20')) w.calls[0].cut()
    })
    assert.deepEqual(w.of('daily').map(c => c.runner), ['runner-0', 'runner-1'], joins)
    assert.deepEqual(w.records.map(r => r.ok), [true], joins)
    assert.equal(w.logs.filter(l => /left to the next runner/.test(l.msg)).length, 1)
  }
})

test('the switch-over: a run that a CronJob has just begun is not started a second time', async () => {
  const jobs = [job('daily', '30 10 * * *', 86_400), job('killed', '30 10 * * *', 86_400)]
  const before = new Date(ist('2026-12-28T10:30:40')).toISOString()
  const w = cluster({ jobs, start: ist('2026-12-29T10:30:20'), runs: { daily: before, killed: before } })
  w.join()
  await w.until(ist('2026-12-29T10:34:00'))
  w.runs.daily = new Date(w.t).toISOString() // the CronJob's run ends and is recorded; the other never is
  await w.until(ist('2026-12-29T11:00:00'))
  assert.equal(w.of('daily').length, 0)
  assert.equal(w.of('killed').length, 1)
})

test('while the controller is away the starts wait; the newest of each job goes out when it is back', async () => {
  const jobs = [job('daily', '30 10 * * *', 86_400), job('minutely', '* * * * *', 60, 55)]
  const w = cluster({ jobs, start: ist('2026-12-29T10:20:10'), runs: {} })
  w.join()
  await w.until(ist('2026-12-29T10:41:00'), () => {
    w.away = w.t >= ist('2026-12-29T10:29:00') && w.t < ist('2026-12-29T10:39:30')
  })
  assert.deepEqual(at(w.of('daily')), ['10:39'])
  assert.deepEqual(at(w.of('minutely')).slice(-3), ['10:28', '10:39', '10:40'])
  assert.equal(w.records.filter(r => !r.ok).length, 0)
  assert.equal(w.logs.filter(l => /controller is away/.test(l.msg)).length, 1, 'one line for the outage')
  assert.equal(w.runners[0].status().controller, true)
})

test('a run that is cut off is made again, three times at most; a run out of time is not repeated', async () => {
  const cut = Object.assign(new Error('socket hang up'), { reached: true, late: false })
  const late = Object.assign(new Error('no answer within 290 s'), { reached: true, late: true })
  const jobs = [job('cut', '30 10 * * *', 86_400), job('late', '31 10 * * *', 86_400)]
  const w = cluster({ jobs, start: ist('2026-12-29T10:28:00'), answer: c => (c.job === 'cut' ? cut : late) })
  w.join()
  await w.until(ist('2026-12-29T10:50:00'))
  assert.equal(w.of('cut').length, 4)
  assert.equal(w.of('late').length, 1)
  assert.deepEqual(w.records.map(r => [r.job, r.ok, r.error]), [['cut', false, 'socket hang up'], ['late', false, 'no answer within 290 s']])
})

test('the third failure in a row is an error in the log, a good run starts the count again', async () => {
  let bad = true
  const w = cluster({ jobs: [job('minutely', '* * * * *', 60, 55)], start: ist('2026-12-29T10:00:10'), answer: () => (bad ? { ok: false, error: 'HTTP 500: no such key' } : { ok: true }) })
  w.join()
  await w.until(ist('2026-12-29T10:06:00'))
  assert.deepEqual(w.logs.filter(l => l.error).map(l => l.level), ['warn', 'warn', 'error', 'warn', 'warn'])
  assert.deepEqual(w.runners[0].status().failing, [{ job: 'minutely', inARow: 5 }])
  bad = false
  await w.until(ist('2026-12-29T10:07:00'))
  assert.deepEqual(w.runners[0].status().failing, [])
})

test('stop starts nothing more and waits for the runs under way', async () => {
  const w = cluster({ jobs: [job('long', '30 10 * * *', 86_400), job('minutely', '* * * * *', 60, 55)], start: ist('2026-12-29T10:28:30'), takes: c => (c.job === 'long' ? 200_000 : 1000) })
  const runner = w.join()
  await w.until(ist('2026-12-29T10:31:00'))
  let stopped = false
  runner.stop().then(() => (stopped = true))
  const calls = w.calls.length
  await w.until(ist('2026-12-29T10:33:00'))
  assert.equal(stopped, false)
  assert.equal(w.calls.length, calls)
  await w.until(ist('2026-12-29T10:35:00'))
  assert.equal(stopped, true)
  assert.equal(w.records.filter(r => r.job === 'long').length, 1, 'its run is recorded')
})

test('ready from its first minute on, alive while it ticks', async () => {
  const w = cluster({ jobs: [job('minutely', '* * * * *', 60, 55)], start: ist('2026-12-29T10:00:40') })
  w.away = true
  const runner = w.join()
  await w.until(ist('2026-12-29T10:01:35'))
  assert.equal(runner.status().ready, false)
  w.away = false
  await w.until(ist('2026-12-29T10:02:59'))
  assert.equal(runner.status().ready, false) // back at 10:01:36, so from 10:03 on
  await w.until(ist('2026-12-29T10:03:00'))
  assert.equal(runner.status().ready, true)
  assert.equal(runner.status().alive, true)
  w.t += 151_000
  assert.equal(runner.status().alive, false)
})

test('a start may be late by half the interval, 2 minutes to 6 hours', () => {
  assert.deepEqual([60, 600, 3600, 86_400, 604_800].map(s => graceOf(s) / MIN), [2, 5, 30, 360, 360])
})

test('the calls to the controller', async t => {
  const seen = []
  let mode = 'ok'
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', c => (body += c))
    req.on('end', () => {
      seen.push({ url: req.url, method: req.method, auth: req.headers.authorization, connection: req.headers.connection, body })
      if (mode === 'hang') return
      if (mode === 'cut') return req.socket.destroy()
      if (mode === 'half') return void (res.writeHead(200), res.write('{"a":'), setTimeout(() => req.socket.destroy(), 20))
      if (mode === '500') return res.writeHead(500, { 'Content-Type': 'application/json' }).end('{"error":"no such table"}')
      if (req.url === '/api/internal/cron-record') return res.end(req.method === 'GET' ? '{"runs":{"a":"2026-12-29T05:00:00Z"}}' : '{"ok":true,"failed":true,"error":"1 of 2 stores failed"}')
      res.end('{"ran":1}')
    })
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  t.after(() => server.closeAllConnections() ?? server.close())
  let secret = 'one'
  const api = controllerApi(`http://127.0.0.1:${server.address().port}`, () => secret)
  const j = { id: 'a', method: 'POST', path: '/api/cron/fanout', body: '{"jobId":"a"}', limitS: 0.3 }

  assert.deepEqual(await api.call(j), { ok: true, detail: { ran: 1 } })
  secret = 'two'
  await api.call({ ...j, method: 'GET', path: '/api/cron/a', body: undefined })
  assert.deepEqual(seen, [
    { url: '/api/cron/fanout', method: 'POST', auth: 'Bearer one', connection: 'close', body: '{"jobId":"a"}' },
    { url: '/api/cron/a', method: 'GET', auth: 'Bearer two', connection: 'close', body: '' },
  ])
  assert.deepEqual(await api.record('a', { ok: true, detail: {} }), { failed: true, error: '1 of 2 stores failed' })
  assert.deepEqual(await api.lastRuns(), { a: '2026-12-29T05:00:00Z' })
  assert.equal(await api.trouble(), null)
  assert.deepEqual([seen.at(-1).url, seen.at(-1).auth], ['/api/internal/cron-record', 'Bearer two'])

  mode = '500'
  assert.deepEqual(await api.call(j), { ok: false, error: 'HTTP 500: no such table', detail: { error: 'no such table' } })
  assert.equal(await api.trouble(), 'HTTP 500')
  await assert.rejects(api.lastRuns(), /HTTP 500/)
  mode = 'cut'
  await assert.rejects(api.call(j), { reached: true, late: false })
  mode = 'half'
  await assert.rejects(api.call(j), { reached: true, late: false })
  mode = 'hang'
  await assert.rejects(api.call(j), { reached: true, late: true, message: 'no answer within 0.3 s' })
  await assert.rejects(controllerApi('http://127.0.0.1:1', () => secret).call(j), { reached: false, late: false })
})

test('the process: up without Redis, waits while its secret is refused, not ready before its first minute, gone on SIGTERM', async t => {
  if (!(await import('ioredis').then(() => true, () => false))) return t.skip('needs ioredis')
  const listen = server => new Promise(r => server.listen(0, '127.0.0.1', () => r(server.address().port)))
  let secret = 'another'
  const known = req => req.url === '/api/internal/cron-record' && req.headers.authorization === `Bearer ${secret}`
  const controller = http.createServer((req, res) => res.writeHead(known(req) ? 200 : 401).end('{}'))
  const free = http.createServer()
  const [target, port] = [await listen(controller), await listen(free)]
  await new Promise(r => free.close(r))
  const env = { ...process.env, PORT: String(port), CRON_SECRET: 's', CRON_SECRET_FILE: '', REDIS_URL: 'redis://127.0.0.1:1', CONTROLLER_URL: `http://127.0.0.1:${target}` }
  const child = spawn(process.execPath, [fileURLToPath(new URL('./cron-runner.mjs', import.meta.url))], { env })
  t.after(() => {
    child.kill('SIGKILL')
    controller.close()
  })
  let out = ''
  child.stdout.on('data', d => (out += d))
  child.stderr.on('data', d => (out += d))
  const gone = new Promise(r => child.on('exit', (code, signal) => r({ code, signal })))
  const ask = p => fetch(`http://127.0.0.1:${port}${p}`).then(async r => ({ code: r.status, ...(await r.json()) }), () => null)
  let status
  const until = async good => {
    for (let i = 0; i < 100 && !(status && good(status)); i++) status = await ask('/status').then(s => (s && good(s) ? s : new Promise(r => setTimeout(r, 100, s))))
    return status
  }
  assert.equal((await until(s => s.trouble))?.trouble, 'HTTP 401', out)
  assert.equal(status.controller, false)
  secret = 's'
  await until(s => s.controller)
  assert.equal(status.controller, true, out)
  assert.equal(status.jobs, JOBS.length)
  assert.equal(status.ready, false)
  assert.notEqual(status.redis, 'ready')
  assert.equal((await ask('/healthz')).code, 200)
  assert.equal((await ask('/readyz')).code, 503)
  child.kill('SIGTERM')
  assert.deepEqual(await gone, { code: 0, signal: null })
  assert.match(out, /redis is away/)
})

test('the runner listens where the kubelet and smoke.sh ask it, whatever port its image sets for the web app', () => {
  const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8')
  const deployment = read('./k8s/platform/45-cron-runner.yaml')
  const inImage = /^ENV PORT=(\d+)$/m.exec(read('./next-app.Dockerfile'))?.[1]
  const port = /\{ name: PORT, value: '(\d+)' \}/.exec(deployment)?.[1] ?? inImage ?? '8080'
  assert.equal(port, /containerPort: (\d+)/.exec(deployment)[1])
  assert.equal(port, /127\.0\.0\.1:(\d+)\/status/.exec(read('./k8s/bootstrap/smoke.sh'))[1])
})

test('the claims in a real Redis', async t => {
  const Redis = await import('ioredis').then(m => m.default, () => null)
  if (!Redis || spawnSync('redis-server', ['--version']).status !== 0) return t.skip('needs ioredis and redis-server')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cron-claims-'))
  const socket = path.join(dir, 's')
  const server = spawn('redis-server', ['--port', '0', '--unixsocket', socket, '--save', '', '--appendonly', 'no', '--dir', dir], { stdio: 'ignore' })
  const redis = new Redis(socket, { retryStrategy: () => 100 })
  redis.on('error', () => {})
  t.after(() => {
    redis.disconnect()
    server.kill()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  const [a, b] = [redisClaims(redis, 'a'), redisClaims(redis, 'b')]
  const j = { id: 'x', grace: 120_000, limit: 55_000 }
  assert.equal(await a.take(j, 100), 'mine')
  assert.equal(await a.take(j, 100), 'mine')
  assert.equal(await b.take(j, 100), 'done')
  assert.equal(await b.take(j, 101), 'busy')
  await b.free(j)
  assert.equal(await b.take(j, 101), 'busy', "another runner's run is not freed")
  assert.ok((await redis.pttl('cron:running:x')) <= 57_000)
  assert.equal(await redis.ttl('cron:claim:x:100'), 295)
  await a.free(j)
  assert.equal(await b.take(j, 100), 'done', 'made stays made')
  assert.equal(await b.take(j, 101), 'mine')
  await b.free(j, 101)
  assert.equal(await a.take(j, 101), 'mine', 'given back')
  await a.free(j)
  // 102 was a's, which died with it: b makes it up and holds both claims, a third runner leaves it alone.
  assert.equal(await a.take(j, 102), 'mine')
  assert.equal(await b.take(j, 102, true), 'busy', 'its run may still go on')
  await redis.del('cron:running:x')
  assert.equal(await b.take(j, 102, true), 'mine')
  await b.free(j)
  assert.equal(await redisClaims(redis, 'c').take(j, 102, true), 'done')
  assert.equal(await a.take(j, 102), 'done')
  assert.equal(typeof redisClaims(redis).take, 'function')
})
