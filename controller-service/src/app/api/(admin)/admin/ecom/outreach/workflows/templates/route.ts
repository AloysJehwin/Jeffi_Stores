import { NextRequest, NextResponse } from 'next/server'
import { outreachGuard } from '@controller/lib/outreach/guard'
import { listWorkflowTemplates } from '@controller/lib/outreach/workflows/templates'
import { failure } from '../_shared'

export const dynamic = 'force-dynamic'

// GET → { templates: { key, name, description, audience, trigger }[] }; POST /workflows { templateKey } builds the graph.
export async function GET(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  try {
    return NextResponse.json({ templates: listWorkflowTemplates() })
  } catch (e) {
    return failure(e)
  }
}
