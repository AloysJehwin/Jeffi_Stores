import { NextResponse } from 'next/server'
import type { ZodType } from 'zod'
import { GoogleApiError } from '@/lib/google/oauth'
import { TeamHubError } from './types'

// Shared by the Team hub routes: errors as JSON and zod-checked bodies.

export function teamError(err: unknown, label = 'team-hub'): NextResponse {
  if (err instanceof TeamHubError) return NextResponse.json({ error: err.message }, { status: err.status })
  if (err instanceof GoogleApiError) {
    const status = err.status === 401 || err.status === 403 ? 409 : err.status === 400 || err.status === 503 ? err.status : 502
    return NextResponse.json({ error: err.message || 'Google refused the request', code: err.code }, { status })
  }
  console.error(`[${label}]`, err)
  return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
}

export async function parseBody<T>(request: Request, schema: ZodType<T>): Promise<{ ok: true; data: T } | { ok: false; res: NextResponse }> {
  const raw = await request.json().catch(() => null)
  const r = schema.safeParse(raw)
  if (!r.success) return { ok: false, res: NextResponse.json({ error: r.error.issues[0]?.message || 'Invalid request' }, { status: 400 }) }
  return { ok: true, data: r.data }
}
