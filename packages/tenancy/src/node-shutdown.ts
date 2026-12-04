import { drain } from './lifecycle'

/** The parts of a Fastify instance (or anything like it) a drain needs. */
export interface DrainableServer {
  close: () => unknown
  server?: { closeIdleConnections?: () => void }
  log?: { info: (msg: string) => void }
}

/** SIGTERM or SIGINT drains the process, then exits 0. Repeats are ignored: the deadline bounds the wait. */
export function shutdownOnSignals(app: DrainableServer) {
  let started = false
  const handle = (signal: string) => {
    if (started) return
    started = true
    app.log?.info(`${signal}: draining`)
    // close() only drops the keep-alive sockets idle at that moment: keep dropping those that finish later.
    let sweep: ReturnType<typeof setInterval> | undefined
    const close = async () => {
      sweep = setInterval(() => app.server?.closeIdleConnections?.(), 250)
      await app.close()
    }
    drain({ close })
      .then(clean => app.log?.info(clean ? 'drained' : 'drain deadline reached'))
      .finally(() => {
        clearInterval(sweep)
        process.exit(0)
      })
  }
  process.on('SIGTERM', handle)
  process.on('SIGINT', handle)
}
