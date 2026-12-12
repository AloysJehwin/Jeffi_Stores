import { NextRequest, NextResponse } from 'next/server'
import { outreachGuard } from '@controller/lib/outreach/guard'
import { exportN8n } from '@controller/lib/outreach/workflows/items/n8n'
import { upgradeGraph } from '@controller/lib/outreach/workflows/migrate'
import { getWorkflowRow } from '@controller/lib/outreach/workflows/store'
import { failure, UUID, type IdCtx } from '../../../_shared'

export const dynamic = 'force-dynamic'

// GET → ExportN8nResponse (items/api-types.ts): the draft graph as n8n workflow JSON, with warnings for what has no n8n equivalent.
export async function GET(req: NextRequest, { params }: IdCtx) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const { id } = await params
  if (!UUID.test(id)) return NextResponse.json({ error: 'Invalid workflow id' }, { status: 400 })
  try {
    const row = await getWorkflowRow(id)
    if (!row) return NextResponse.json({ error: 'Workflow not found' }, { status: 404 })
    return NextResponse.json(exportN8n(upgradeGraph(row.draft_graph).graph, { name: row.name }))
  } catch (e) {
    return failure(e)
  }
}
