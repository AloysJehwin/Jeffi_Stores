import { NextRequest, NextResponse } from 'next/server'
import { outreachGuard } from '@controller/lib/outreach/guard'
import { exportWorkflow } from '@controller/lib/outreach/workflows/portable'
import { failure, UUID, type IdCtx } from '../../_shared'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'

// GET ?pinned=1 → the workflow as a { format: 'jeffi-workflow', v: 1, workflow, requires } file download: names and slugs, no ids or secret values; pinned outputs only with pinned=1.
export async function GET(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: await controllerApi('invalidWorkflowId') }, { status: 400 })
  try {
    const file = await exportWorkflow(id, { includePinned: req.nextUrl.searchParams.get('pinned') === '1' })
    const slug = file.workflow.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'workflow'
    return new NextResponse(JSON.stringify(file, null, 2), {
      headers: { 'content-type': 'application/json', 'content-disposition': `attachment; filename="${slug}.jeffi-workflow.json"`, 'cache-control': 'no-store' },
    })
  } catch (e) {
    return failure(e)
  }
}
