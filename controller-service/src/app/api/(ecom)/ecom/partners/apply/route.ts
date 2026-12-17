import { NextRequest, NextResponse } from 'next/server'
import { clientIp } from '@/lib/edge/client-ip'
import { ApplicationBody, applicationRateLimited, saveApplication } from '@controller/lib/partners/apply'

export const dynamic = 'force-dynamic'

// The /partners application form: body { name, email, phone, firm, partnerType, city, state, clientCount, website?, message?, hp }.
// Public, so: only ecom's own pages post here, a per-IP limit (this route's, on top of the middleware's /api/ limit),
// a honeypot (`hp` filled = a bot: answer ok, store nothing). One open application per email; a resubmission updates it.
// Errors: 400 { error, field? }, 429.

const MAX_BODY = 8 * 1024

export async function POST(req: NextRequest) {
  const origin = req.headers.get('origin')
  if (origin && origin !== 'null') {
    let from = ''
    try {
      from = new URL(origin).host
    } catch {}
    const hosts = [req.headers.get('x-forwarded-host'), req.headers.get('host')].filter(Boolean)
    if (!hosts.includes(from)) return NextResponse.json({ error: 'Not allowed' }, { status: 403 })
  }
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return NextResponse.json({ error: 'Too large' }, { status: 413 })

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  }
  const parsed = ApplicationBody.safeParse(body)
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? '')
    return NextResponse.json({ error: 'invalid', field }, { status: 400 })
  }
  if (parsed.data.hp) return NextResponse.json({ ok: true })
  if (applicationRateLimited(clientIp(req.headers))) return NextResponse.json({ error: 'rate_limited' }, { status: 429, headers: { 'Retry-After': '3600' } })

  try {
    await saveApplication(parsed.data)
    return NextResponse.json({ ok: true })
  } catch (e: any) {
    console.error('[ecom-partners] apply failed:', e?.message || e)
    return NextResponse.json({ error: 'failed' }, { status: 500 })
  }
}
