import type { RejectReason } from './errors'

export type BreakerState = 'closed' | 'open' | 'half_open'

export type DependencyEvent =
  | { kind: 'call'; target: string; ok: boolean; durationMs: number; status?: number; error?: string }
  | { kind: 'state_change'; target: string; from: BreakerState; to: BreakerState }
  | { kind: 'retry'; target: string; attempt: number; delayMs: number; reason: string }
  | { kind: 'timeout'; target: string; timeoutMs: number }
  | { kind: 'reject'; target: string; reason: RejectReason }

type Of<K extends DependencyEvent['kind']> = Extract<DependencyEvent, { kind: K }>

export interface ResilienceHooks {
  onStateChange?: (e: Of<'state_change'>) => void
  onRetry?: (e: Of<'retry'>) => void
  onTimeout?: (e: Of<'timeout'>) => void
  onReject?: (e: Of<'reject'>) => void
}

type Logger = (line: string) => void

interface Registry {
  hooks: ResilienceHooks
  logger?: Logger
  recorder?: ((e: DependencyEvent) => void) | null
}

// On globalThis: Next compiles instrumentation.ts and the routes separately, and a recorder
// registered at startup has to be the one the routes' copy of this module sees.
const KEY = Symbol.for('jeffi.resilience.hooks')
const registry = (): Registry => ((globalThis as { [KEY]?: Registry })[KEY] ??= { hooks: {} })

export function setResilienceHooks(hooks: ResilienceHooks): void {
  registry().hooks = hooks
}

/** Where the default log lines go (console.warn unless a service passes its own logger). */
export function setResilienceLogger(logger: Logger | undefined): void {
  registry().logger = logger
}

/** The plug-in point for dependency metrics: every call and every breaker, retry, timeout and reject event. */
export function setDependencyRecorder(recorder: ((e: DependencyEvent) => void) | null): void {
  registry().recorder = recorder
}

// One line per target and kind per second: a dead dependency must not flood the logs.
const lastLogged = new Map<string, number>()
function log(e: DependencyEvent) {
  if (e.kind !== 'state_change') {
    const key = `${e.target}:${e.kind}`
    const now = Date.now()
    if (now - (lastLogged.get(key) ?? 0) < 1000) return
    lastLogged.set(key, now)
  }
  const line = JSON.stringify({ level: 'warn', msg: `dependency_${e.kind}`, ...e, kind: undefined })
  const { logger } = registry()
  if (logger) logger(line)
  else console.warn(line)
}

const HOOK = { state_change: 'onStateChange', retry: 'onRetry', timeout: 'onTimeout', reject: 'onReject' } as const

export function emit(e: DependencyEvent): void {
  const { hooks, recorder } = registry()
  // Observers never change the outcome of a call.
  try {
    if (e.kind !== 'call') {
      log(e)
      ;(hooks[HOOK[e.kind]] as ((x: DependencyEvent) => void) | undefined)?.(e)
    }
    recorder?.(e)
  } catch (err) {
    console.error('[resilience] event hook failed', err)
  }
}

export function resetEvents(): void {
  const r = registry()
  r.hooks = {}
  r.logger = undefined
  r.recorder = null
  lastLogged.clear()
}
