import { NextResponse, type NextRequest } from 'next/server'
import { TeamError } from '../errors'
import type { Signed } from './devices'
import { devCredentialsEnabled } from './sets'

const MAX_BODY = 4096

export const requestIp = (req: Pick<Request, 'headers'>) => req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || null

export interface TerminalCall {
  body: Record<string, unknown>
  signed: Signed
  authorization: string | null
  ip: string | null
  userAgent: string | null
}

/** A terminal's API call: JSON, signed, no cookies, never cached; refusals as { error }. */
export async function terminalRoute(req: NextRequest, fn: (c: TerminalCall) => Promise<unknown>): Promise<NextResponse> {
  const reply = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
  if (!devCredentialsEnabled()) return reply({ error: 'Dev credentials are not switched on for this controller.' }, 503)
  try {
    const raw = await req.text()
    if (raw.length > MAX_BODY) return reply({ error: 'Request too large.' }, 413)
    let body: Record<string, unknown> = {}
    try {
      body = (raw ? JSON.parse(raw) : {}) || {}
    } catch {
      return reply({ error: 'Send JSON.' }, 400)
    }
    const signed = { method: req.method, path: req.nextUrl.pathname, body: raw, timestamp: req.headers.get('x-jeffi-timestamp'), signature: req.headers.get('x-jeffi-signature') }
    return reply(await fn({ body, signed, authorization: req.headers.get('authorization'), ip: requestIp(req), userAgent: req.headers.get('user-agent') }))
  } catch (err) {
    if (err instanceof TeamError) return reply({ error: err.message }, err.status)
    console.error('[dev-cli]', req.nextUrl.pathname, (err as Error)?.message)
    return reply({ error: 'Internal server error' }, 500)
  }
}
