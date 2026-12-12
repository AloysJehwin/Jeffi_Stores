import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue } from '@controller/lib/outreach/guard'
import { importN8n, N8nImportError } from '@controller/lib/outreach/workflows/items/n8n'
import { failure } from '../../_shared'

export const dynamic = 'force-dynamic'

const Body = z.object({ json: z.unknown().refine(v => v !== undefined && v !== null, 'json is required') })

// POST { json } → ImportN8nResponse (items/api-types.ts): an n8n workflow export or clipboard paste as a graph plus warnings. Nothing is saved.
export async function POST(req: NextRequest) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const raw = await req.text()
  if (raw.length > 2 * 1024 * 1024) return NextResponse.json({ error: 'The request is over 2 MB' }, { status: 413 })
  let body: unknown
  try {
    body = JSON.parse(raw || '{}')
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  const parsed = Body.safeParse(body)
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  try {
    return NextResponse.json(importN8n(parsed.data.json))
  } catch (e) {
    if (e instanceof N8nImportError) return NextResponse.json({ error: e.message }, { status: 400 })
    return failure(e)
  }
}
