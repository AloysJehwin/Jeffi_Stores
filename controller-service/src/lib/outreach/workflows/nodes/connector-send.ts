import https from 'node:https'
import { currentRunLog } from '../run-log'
import { redactString } from '../redact'
import { listSecretNames, resolveSecrets } from '../secrets'
import { secretNames, SECRET_REF } from './connector-hosts'
import type { NodeResult } from '../types'

// Transport and secret handling for the chat and sheet connectors. The hosts are fixed by each app's allow-list, so there is
// no address vetting here; everything else matches http.request: https only, 10 s, 64 KB answer, no redirects, nothing logged.

export const CONNECTOR_TIMEOUT_MS = 10_000
const errText = (e: unknown): string => ((e as Error)?.message || 'error').slice(0, 300)
const MAX_ANSWER = 64 * 1024

export class ConnectorRefused extends Error {
  constructor(public code: string, message: string) {
    super(message)
    this.name = 'ConnectorRefused'
  }
}

export interface Answer {
  status: number
  body: string
}

/** One request to an allow-listed https URL. A timeout, a reset or a dropped answer rejects; a 3xx is just the answer. */
export function send(method: string, url: string, body: string | null, headers: Record<string, string> = {}, signal?: AbortSignal, maxAnswer: number = MAX_ANSWER): Promise<Answer> {
  return new Promise((resolve, reject) => {
    let u: URL
    try {
      u = new URL(url)
    } catch {
      return reject(new ConnectorRefused('bad_url', 'Not a valid URL'))
    }
    if (u.protocol !== 'https:') return reject(new ConnectorRefused('not_https', 'Only https URLs are allowed'))
    const req = https.request(
      {
        method,
        hostname: u.hostname,
        port: u.port || 443,
        path: `${u.pathname}${u.search}`,
        headers: { 'user-agent': 'JeffiStores-Workflow/1', accept: 'application/json', ...(body !== null ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } : {}), ...headers },
        timeout: CONNECTOR_TIMEOUT_MS,
        ...(signal ? { signal } : {}),
      },
      res => {
        const chunks: Buffer[] = []
        let size = 0
        res.on('data', (c: Buffer) => {
          size += c.length
          if (size > maxAnswer) {
            chunks.push(c.subarray(0, c.length - (size - maxAnswer)))
            res.destroy()
            return
          }
          chunks.push(c)
        })
        const done = () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') })
        res.on('close', done)
        res.on('error', done)
      }
    )
    req.on('timeout', () => req.destroy(new ConnectorRefused('timeout', 'The request timed out')))
    req.on('error', reject)
    if (body !== null) req.write(body)
    req.end()
  })
}

/** One POST to an allow-listed https URL. */
export const post = (url: string, body: string, headers: Record<string, string> = {}, signal?: AbortSignal): Promise<Answer> => send('POST', url, body, headers, signal)

/** The field with every {{secrets.NAME}} replaced from WORKFLOW_SECRET_NAME; the values go into `found` for scrubbing. */
export function resolveField(raw: unknown, found: string[]): string {
  const s = typeof raw === 'string' ? raw.trim() : ''
  const names = [...new Set(secretNames(s))]
  if (!names.length) return s
  const values = resolveSecrets(names)
  const missing = names.find(n => typeof values[n] !== 'string')
  if (missing) throw new ConnectorRefused(`missing_secret:${missing}`, `The secret ${missing} is not set: add WORKFLOW_SECRET_${missing} to the platform secrets`)
  found.push(...Object.values(values))
  return s.replace(SECRET_REF, (_m, n: string) => values[n])
}

/** Plain text field: a string or a number; anything else is empty. Secret references never reach a message. */
export const textOf = (v: unknown): string => (typeof v === 'string' ? v.replace(SECRET_REF, '') : typeof v === 'number' ? String(v) : '').trim()

// Every platform workflow secret too: an answer can echo a value this node never used (another node's token).
const pathOf = (v: string): string[] => {
  try {
    const p = new URL(v).pathname
    return p.length >= 8 ? [p] : []
  } catch {
    return []
  }
}
const allSecrets = (own: string[]): string[] => {
  const platform = Object.values(resolveSecrets(listSecretNames())).filter(v => v.length >= 8)
  return [...own, ...platform, ...platform.flatMap(pathOf)]
}
export const scrub = (s: string, secrets: string[]): string => redactString(s, { secrets: allSecrets(secrets) })

/** A short, scrubbed look at an answer body for the error text. */
export const excerpt = (body: string, secrets: string[]): string => scrub(body, secrets).replace(/\s+/g, ' ').trim().slice(0, 160)

/** One log line that names the host and the status; never a path, a token or a body. */
export function logSend(label: string, host: string, status: number | null, error: string | null, started: number, secrets: string[]): void {
  const log = currentRunLog()
  if (!log) return
  try {
    log.addSecrets(secrets)
    log.add({
      level: error ? 'error' : 'info',
      kind: 'http',
      message: error ? `${label} to ${host} failed: ${scrub(error, secrets)}` : `${label} to ${host} → ${status}`,
      durationMs: Date.now() - started,
      data: { host, status, ...(error ? { error: scrub(error, secrets) } : {}) },
    })
  } catch {
    /* logging never breaks a run */
  }
}

/** The error exit: the code (and a scrubbed detail) is all that leaves the node. */
export function failed(e: unknown, secrets: string[]): { result: NodeResult; error: string } {
  const error = scrub(e instanceof ConnectorRefused ? e.code : errText(e), secrets)
  return { result: { kind: 'next', port: 'error', output: { ok: false, error } }, error }
}
