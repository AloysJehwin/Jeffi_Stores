import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue } from '@controller/lib/outreach/guard'
import { loadConnection } from '@controller/lib/outreach/workflows/connections'
import { testConnection } from '@controller/lib/outreach/workflows/nodes/http'
import { failure, UUID, type IdCtx } from '../../../_shared'

export const dynamic = 'force-dynamic'

const Body = z.object({ url: z.string().max(2000).optional() }).strict()

// POST { url? } → { ok, status, ms, bodyExcerpt, error? }: a GET to the URL (or the base URL) with the auth applied. The URL is vetted
// like an http.request node's (https, public addresses); the excerpt is redacted.
export async function POST(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: 'Invalid connection id' }, { status: 400 })
  const parsed = Body.safeParse(await req.json().catch(() => ({})))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  try {
    const conn = await loadConnection(id)
    if (!conn) return NextResponse.json({ error: 'Connection not found' }, { status: 404 })
    if (!parsed.data.url && !conn.settings.baseUrl) return NextResponse.json({ error: 'Give a test URL: the connection has no base URL' }, { status: 400 })
    return NextResponse.json(await testConnection(conn, parsed.data.url))
  } catch (e) {
    return failure(e)
  }
}
