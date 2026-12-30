// Entry for each Next app's image (infra/deploy/next-app.Dockerfile copies it beside the app's standalone server.js).
//
// Shutdown: Next's own SIGTERM handler stops accepting connections, lets requests and after() work finish, then
// exits. It never fails readiness, has no deadline and closes no pools; installDrain adds those. Next's handler
// stays on (no NEXT_MANUAL_SIG_HANDLE) because after() work can only be awaited from inside Next.
const cluster = require('cluster')
const http = require('http')
const os = require('os')

const STOP_MS = 1000
const CLOSE_MS = 3000

function graceMs(env = process.env) {
  const n = Number(env.SHUTDOWN_GRACE_MS)
  return env.SHUTDOWN_GRACE_MS && Number.isFinite(n) && n >= 0 ? n : 20_000
}

// The state infra/shared/tenancy/src/lifecycle.ts keeps: keep the shape in step.
function lifecycle() {
  return (globalThis[Symbol.for('jeffi.lifecycle')] ??= { draining: false, stop: [], close: [], work: 0, tracked: false })
}

function runHooks(hooks, ms) {
  let timer
  return Promise.race([
    Promise.allSettled(hooks.map(async hook => hook())),
    new Promise(resolve => { timer = setTimeout(resolve, ms) }),
  ]).then(() => clearTimeout(timer))
}

/** Call before requiring server.js, so this signal listener runs ahead of Next's. */
function installDrain({ proc = process, httpModule = http, grace = graceMs() } = {}) {
  lifecycle().handled = true // instrumentation's `next start` drain then stays out
  const servers = new Set()
  const createServer = httpModule.createServer
  httpModule.createServer = (...args) => {
    const server = createServer.apply(httpModule, args)
    servers.add(server)
    return server
  }

  const realExit = proc.exit
  let exiting
  // Pools and clients close before the process goes, whoever asks for the exit.
  const exit = code => {
    exiting ??= runHooks(lifecycle().close.splice(0), CLOSE_MS).then(() => realExit.call(proc, code))
  }

  const onSignal = () => {
    const state = lifecycle()
    if (state.draining) return
    state.draining = true // /api/ready answers 503 from here on
    proc.exit = exit
    void runHooks(state.stop.splice(0), STOP_MS)
    // Not listening yet: nothing to drain.
    if (![...servers].some(s => s.listening)) return exit(0)
    // close() drops only the keep-alive sockets idle at that moment.
    setInterval(() => servers.forEach(s => s.closeIdleConnections()), 250).unref()
    // At the deadline cut what is left, so Next's close completes, and don't wait on after() for ever.
    setTimeout(() => servers.forEach(s => s.closeAllConnections()), grace).unref()
    setTimeout(() => exit(0), grace + 1000).unref()
  }
  proc.on('SIGTERM', onSignal)
  proc.on('SIGINT', onSignal)
}

function main() {
  const WORKERS = process.env.WEB_CONCURRENCY ? parseInt(process.env.WEB_CONCURRENCY) : Math.max(2, os.cpus().length)

  // One worker (k8s pods scale by replicas): run the server in-process, no fork/IPC layer.
  if (WORKERS <= 1 || !cluster.isPrimary) {
    installDrain()
    require('./server.js')
    return
  }

  let shuttingDown = false

  for (let i = 0; i < WORKERS; i++) {
    cluster.fork()
  }

  cluster.on('exit', () => {
    if (!shuttingDown) cluster.fork()
  })

  const shutdown = signal => {
    if (shuttingDown) return
    shuttingDown = true
    for (const w of Object.values(cluster.workers)) w?.process.kill(signal)
    // Each worker ends itself within its grace period; this only catches one that is stuck.
    setTimeout(() => process.exit(0), graceMs() + CLOSE_MS + 2000).unref()
    cluster.on('exit', () => {
      if (Object.keys(cluster.workers).length === 0) process.exit(0)
    })
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'))
  process.on('SIGINT', () => shutdown('SIGINT'))
}

if (require.main === module) main()

module.exports = { installDrain, graceMs }
