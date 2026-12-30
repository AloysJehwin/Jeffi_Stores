// JSON log lines with trace ids and redaction. Coroot collects them from stdout/stderr.
import { currentRequest, currentTrace } from './context'
import { redactString, redactValue } from './redact'

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'
export type LogFields = Record<string, unknown>

export interface Logger {
  debug(msg: string, fields?: LogFields): void
  info(msg: string, fields?: LogFields): void
  warn(msg: string, fields?: LogFields): void
  error(msg: string, fields?: LogFields): void
  child(bindings: LogFields): Logger
}

const ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 }

const IDENTITY = Symbol.for('jeffi.telemetry.identity')
interface Identity {
  service: string
  tenant: string | null
}
const globals = globalThis as { [IDENTITY]?: Identity }

export function setLogIdentity(identity: Identity): void {
  globals[IDENTITY] = identity
}

export function logIdentity(): Identity {
  return globals[IDENTITY] ?? { service: process.env.OTEL_SERVICE_NAME || 'jeffi', tenant: process.env.SERVICE_TENANT_SLUG || null }
}

/** trace_id, span_id, request_id and tenant of whatever is running now. */
export function logContext(): Record<string, string> {
  const request = currentRequest()
  const tenant = request?.tenant || logIdentity().tenant
  return {
    ...currentTrace(),
    ...(request?.requestId ? { request_id: request.requestId } : {}),
    ...(tenant ? { tenant } : {}),
  }
}

export function logRecord(level: LogLevel, msg: string, fields?: LogFields): Record<string, unknown> {
  const record: Record<string, unknown> = {
    level,
    time: new Date().toISOString(),
    service: logIdentity().service,
    msg: redactString(msg),
    ...logContext(),
  }
  const clean = fields ? (redactValue(fields) as LogFields) : {}
  for (const [k, v] of Object.entries(clean)) record[k in record ? `field_${k}` : k] = v
  return record
}

// Readable text outside production unless LOG_FORMAT says otherwise.
const asJson = () => (process.env.LOG_FORMAT || (process.env.NODE_ENV === 'production' ? 'json' : 'text')) === 'json'

function write(level: LogLevel, msg: string, fields?: LogFields): void {
  if (ORDER[level] < (ORDER[process.env.LOG_LEVEL as LogLevel] ?? ORDER.info)) return
  const record = logRecord(level, msg, fields)
  let line: string
  if (asJson()) line = JSON.stringify(record)
  else {
    const { level: _l, time: _t, service: _s, msg: text, ...rest } = record
    line = `${level.toUpperCase()} ${text}${Object.keys(rest).length ? ` ${JSON.stringify(rest)}` : ''}`
  }
  // Not console: that may be wrapped by installJsonConsole.
  const stream = ORDER[level] >= ORDER.warn ? process.stderr : process.stdout
  stream.write(`${line}\n`)
}

export function createLogger(bindings: LogFields = {}): Logger {
  const at = (level: LogLevel) => (msg: string, fields?: LogFields) => write(level, msg, { ...bindings, ...fields })
  return {
    debug: at('debug'),
    info: at('info'),
    warn: at('warn'),
    error: at('error'),
    child: more => createLogger({ ...bindings, ...more }),
  }
}

export const log = createLogger()

// A single line that is already JSON with a msg (a library's own logger) keeps its fields.
function structured(args: unknown[]): LogFields | undefined {
  const [line] = args
  if (args.length !== 1 || typeof line !== 'string' || !line.startsWith('{')) return undefined
  try {
    const parsed = JSON.parse(line) as LogFields
    return typeof parsed.msg === 'string' ? parsed : undefined
  } catch {
    return undefined
  }
}

export function consoleRecord(level: LogLevel, args: unknown[]): Record<string, unknown> {
  const own = structured(args)
  if (own) {
    const { msg, level: _l, ...fields } = own
    return logRecord(level, String(msg), fields)
  }
  const text: string[] = []
  const data: unknown[] = []
  let err: Error | undefined
  for (const a of args) {
    if (a instanceof Error && !err) err = a
    else if (a !== null && typeof a === 'object') data.push(a)
    else text.push(String(a))
  }
  return logRecord(level, text.join(' ') || err?.message || '', {
    ...(err ? { err } : {}),
    ...(data.length ? { data: data.length === 1 ? data[0] : data } : {}),
  })
}

type ConsoleLike = Pick<Console, 'debug' | 'log' | 'info' | 'warn' | 'error'>
const CONSOLE_LEVELS = { debug: 'debug', log: 'info', info: 'info', warn: 'warn', error: 'error' } as const
const WRAPPED = Symbol.for('jeffi.telemetry.console')

/** Existing console calls become the same redacted JSON lines, without rewriting them. */
export function installJsonConsole(target: ConsoleLike = console): void {
  const t = target as ConsoleLike & { [WRAPPED]?: boolean }
  if (t[WRAPPED]) return
  for (const [method, level] of Object.entries(CONSOLE_LEVELS) as [keyof ConsoleLike, LogLevel][]) {
    const original = t[method].bind(t)
    t[method] = (...args: unknown[]) => original(JSON.stringify(consoleRecord(level, args)))
  }
  t[WRAPPED] = true
}
