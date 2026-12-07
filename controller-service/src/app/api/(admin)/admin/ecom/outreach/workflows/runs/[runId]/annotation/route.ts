import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { outreachGuard, firstIssue } from '@controller/lib/outreach/guard'
import { setRunAnnotation } from '@controller/lib/outreach/workflows/runs'
import { failure, UUID } from '../../../_shared'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ runId: string }> }

const Body = z.object({ note: z.string().max(2000).nullable().optional(), tags: z.array(z.string().max(60)).max(30).optional() })

// PUT { note?, tags? } → { annotation }: sets the run's note and tags (both empty clears them). An annotated run is kept past retention.
export async function PUT(req: NextRequest, { params }: Ctx) {
  const admin = await outreachGuard(req, 'write')
  if (admin instanceof NextResponse) return admin
  const { runId } = await params
  if (!UUID.test(runId)) return NextResponse.json({ error: await controllerApi('invalidRunId') }, { status: 400 })
  const parsed = Body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: firstIssue(parsed.error) }, { status: 400 })
  try {
    return NextResponse.json({ annotation: await setRunAnnotation(runId, parsed.data, admin) })
  } catch (e) {
    return failure(e)
  }
}
