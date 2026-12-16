import { NextRequest, NextResponse } from 'next/server'
import { parseUserAgent } from '@/lib/traffic/user-agent'
import { clientIp } from '@/lib/edge/client-ip'
import { visitorGeo } from '@controller/lib/marketing/ecom-traffic/geo'
import { Beacon, recordBeacon, visitorKey } from '@controller/lib/marketing/ecom-traffic/track'

export const dynamic = 'force-dynamic'

// The ecom tracker's beacon (app/(ecom)/ecom/EcomVisitTracker.tsx): one JSON event per call, sent with sendBeacon. Only
// from the ecom host's own pages, no bots or prefetches. The middleware rate-limits /api/ per client. Always answers
// without a body: the tracker never reads it.

const MAX_BODY = 4 * 1024

const done = (status = 204) => new NextResponse(null, { status })

/** The body as text, or null past MAX_BODY (a chunked body has no content-length to refuse up front). */
async function readCapped(req: NextRequest): Promise<string | null> {
  const reader = req.body?.getReader()
  if (!reader) return ''
  const chunks: Uint8Array[] = []
  let size = 0
  for (let r = await reader.read(); !r.done; r = await reader.read()) {
    size += r.value.byteLength
    if (size > MAX_BODY) {
      reader.cancel().catch(() => {})
      return null
    }
    chunks.push(r.value)
  }
  return Buffer.concat(chunks).toString('utf8')
}

export async function POST(req: NextRequest) {
  const host = req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? ''
  if (!host.startsWith('ecom.')) return done(404)
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return done(413)
  const origin = req.headers.get('origin')
  if (origin && origin !== 'null') {
    let from = ''
    try {
      from = new URL(origin).host
    } catch {}
    if (from !== host) return done(403)
  }
  const purpose = `${req.headers.get('sec-purpose') ?? ''} ${req.headers.get('purpose') ?? ''}`
  if (/prefetch|prerender/i.test(purpose)) return done()
  const ua = req.headers.get('user-agent') ?? ''
  const parsed = parseUserAgent(ua)
  if (!ua || parsed.device === 'Bot') return done()

  let body: unknown
  try {
    const raw = await readCapped(req)
    if (raw == null) return done(413)
    body = JSON.parse(raw)
  } catch {
    return done(400)
  }
  const b = Beacon.safeParse(body)
  if (!b.success) return done(400)

  try {
    await recordBeacon(b.data, {
      visitorKey: visitorKey(clientIp(req.headers), ua),
      ua: parsed,
      geo: visitorGeo(req.headers, b.data.tz, b.data.lang),
    })
  } catch (e: any) {
    console.error('[ecom-track]', e?.message || e)
  }
  return done()
}
