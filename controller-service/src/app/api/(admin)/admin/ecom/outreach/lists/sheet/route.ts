import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue, serverError } from '@controller/lib/outreach/guard'
import { ImportError } from '@controller/lib/outreach/import'
import { checkSheet, sheetConnection } from '@controller/lib/outreach/list-sync'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

const Body = z.object({ agentId: z.string().uuid().nullable().optional(), sheetUrl: z.string().trim().min(1).max(500), sheetTitle: z.string().trim().max(120).optional() })

// GET → the platform's Google Sheets connection: { connected, kind: 'service_account' | 'oauth', serviceAccountEmail (share the sheet with it as Editor), canCreate (OAuth: we can create the template sheet) }
export async function GET(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json(await sheetConnection())
  } catch (e) {
    return serverError(e)
  }
}

// POST { agentId?, sheetUrl, sheetTitle? } → checks we can read the sheet: { check: { spreadsheetId, title, tabs, headers, mapping, missing, serviceAccountEmail } }. 4xx with a message when it is not shared.
export async function POST(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const body = Body.safeParse(await req.json().catch(() => null))
  if (!body.success) return NextResponse.json({ error: firstIssue(body.error) }, { status: 400 })
  try {
    return NextResponse.json({ check: await checkSheet(body.data.agentId ?? null, body.data.sheetUrl, body.data.sheetTitle) })
  } catch (e) {
    if (e instanceof ImportError) {
      const serviceAccountEmail = await sheetConnection().then(c => c.serviceAccountEmail, () => null)
      return NextResponse.json({ error: e.message, serviceAccountEmail }, { status: e.status })
    }
    return serverError(e)
  }
}
