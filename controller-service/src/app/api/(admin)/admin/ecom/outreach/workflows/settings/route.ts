import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue } from '@controller/lib/outreach/guard'
import { getGlobalSettings, updateGlobalSettings } from '@controller/lib/outreach/workflows/retention'
import { failure } from '../_shared'

export const dynamic = 'force-dynamic'

// GET → { settings }: the platform's workflow settings (retention, failure alerts, default error workflow, last cleanup).
export async function GET(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json({ settings: await getGlobalSettings() })
  } catch (e) {
    return failure(e)
  }
}

const Put = z
  .object({ retentionDays: z.number().int().min(1).max(3650).optional(), alertOnFailure: z.boolean().optional(), errorWorkflowId: z.string().uuid().nullable().optional() })
  .refine(v => Object.keys(v).length > 0, 'Nothing to update')

// PUT { retentionDays?, alertOnFailure?, errorWorkflowId? (null clears it) } → { settings }.
export async function PUT(req: NextRequest) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const parsed = Put.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  try {
    return NextResponse.json({ settings: await updateGlobalSettings(parsed.data, admin) })
  } catch (e) {
    return failure(e)
  }
}
