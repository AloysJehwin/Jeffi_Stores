import { NextRequest, NextResponse } from 'next/server'
import { clientIp } from '@/lib/edge/client-ip'

// POST /api/client-errors: a browser's fault (lib/client/fault-report.ts) as one log line, under the reference the person
// was shown, so a reference read out on a call is found in the logs. Open to every visitor, signed in or not (a fault page
// can be anyone's); what is checked is the size, the shape and the rate. Nothing is stored but the log line.

const MAX_BYTES = 8 * 1024
const WINDOW_MS = 60_000
const PER_WINDOW = 20
const KINDS = new Set(['boundary', 'global', 'window', 'rejection', 'release'])
const REF_RE = /^(?:C-[A-Z0-9]{4,16}|\d{1,20}(?:@E\d{1,6})?)$/

const hits = new Map<string, { n: number; until: number }>()

/** Within the rate for this address; old windows are dropped as they pass. */
export function withinRate(ip: string, now = Date.now()): boolean {
  if (hits.size > 5000) for (const [k, v] of hits) if (v.until <= now) hits.delete(k)
  const h = hits.get(ip)
  if (!h || h.until <= now) {
    hits.set(ip, { n: 1, until: now + WINDOW_MS })
    return true
  }
  return ++h.n <= PER_WINDOW
}

const text = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v.trim() ? v.slice(0, max) : undefined)

/** The fields a report may carry, cut to size; null when it is not a report. */
export function readReport(body: unknown): Record<string, string | undefined> | null {
  if (!body || typeof body !== 'object') return null
  const b = body as Record<string, unknown>
  const ref = text(b.ref, 32)
  const kind = text(b.kind, 16)
  if (!ref || !REF_RE.test(ref) || !kind || !KINDS.has(kind)) return null
  return {
    ref,
    kind,
    digest: text(b.digest, 64),
    name: text(b.name, 80),
    message: text(b.message, 500),
    stack: text(b.stack, 3000),
    path: text(b.path, 300)?.split(/[?#]/)[0],
    app: text(b.app, 20),
    release: text(b.release, 64),
  }
}

/** The body as text, or null past MAX_BYTES (counted while it streams: a chunked body declares no length). */
async function capped(req: NextRequest): Promise<string | null> {
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BYTES) return null
  const reader = req.body?.getReader()
  if (!reader) return ''
  const chunks: Uint8Array[] = []
  let size = 0
  for (let r = await reader.read(); !r.done; r = await reader.read()) {
    size += r.value.byteLength
    if (size > MAX_BYTES) {
      reader.cancel().catch(() => {})
      return null
    }
    chunks.push(r.value)
  }
  return Buffer.concat(chunks).toString('utf8')
}

export async function POST(req: NextRequest) {
  if (!withinRate(clientIp(req.headers))) return new NextResponse(null, { status: 429 })
  const raw = await capped(req).catch(() => '')
  if (raw === null) return new NextResponse(null, { status: 413 })
  let body: unknown = null
  try {
    body = JSON.parse(raw)
  } catch {
    /* not JSON */
  }
  const report = readReport(body)
  if (!report) return new NextResponse(null, { status: 400 })
  // A JSON line with a msg keeps its fields through the JSON console (telemetry); its strings are redacted there.
  console.error(JSON.stringify({ msg: 'client error', ...report, host: req.headers.get('host') ?? undefined, ua: text(req.headers.get('user-agent'), 200) }))
  return new NextResponse(null, { status: 204 })
}
