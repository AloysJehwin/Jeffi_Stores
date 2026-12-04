import { NextRequest, NextResponse } from 'next/server'
import { outreachGuard } from '@controller/lib/outreach/guard'
import { createConnection, listConnections } from '@controller/lib/outreach/workflows/connections'
import { failure } from '../_shared'

export const dynamic = 'force-dynamic'

// Connections (WP4.1): named HTTP auth for http.request. Answers carry the secret NAMES and whether each is set, never a value.

// GET → { connections }.
export async function GET(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json({ connections: await listConnections() })
  } catch (e) {
    return failure(e)
  }
}

// POST { name, kind, secretNames, settings? } → 201 { connection }.
export async function POST(req: NextRequest) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const body = await req.json().catch(() => null)
  if (!body || typeof body !== 'object' || Array.isArray(body)) return NextResponse.json({ error: 'Send the connection as JSON' }, { status: 400 })
  try {
    return NextResponse.json({ connection: await createConnection(body, admin) }, { status: 201 })
  } catch (e) {
    return failure(e)
  }
}
