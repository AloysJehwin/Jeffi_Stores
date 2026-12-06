import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue } from '@controller/lib/outreach/guard'
import { publishWorkflow } from '@controller/lib/outreach/workflows/store'
import { failure, UUID, type IdCtx } from '../../_shared'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

const Body = z.object({ note: z.string().trim().max(200).optional() })

// POST { note? } → { workflow, version, unchanged? }: freezes the draft as the next version (201); a draft equal to the current version returns it with unchanged: true (200). An invalid graph is refused with the issues.
export async function POST(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: await controllerApi('invalidWorkflowId') }, { status: 400 })
  const parsed = Body.safeParse((await req.json().catch(() => null)) ?? {})
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  try {
    const out = await publishWorkflow(id, admin, parsed.data)
    return NextResponse.json(out, { status: out.unchanged ? 200 : 201 })
  } catch (e) {
    return failure(e)
  }
}
