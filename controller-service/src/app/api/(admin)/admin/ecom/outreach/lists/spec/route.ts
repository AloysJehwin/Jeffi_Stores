import { NextRequest, NextResponse } from 'next/server'
import { outreachGuard, serverError } from '@controller/lib/outreach/guard'
import { ImportError } from '@controller/lib/outreach/import'
import { agentListSpec, STATUS_COLUMNS } from '@controller/lib/outreach/list-schema'
import { controllerApi } from '@/lib/i18n/api-text'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const UUID = /^[0-9a-f-]{36}$/i

// GET ?agent=<id | default> → the fields a list for that agent has: { spec: { skillId, title, mode, fields, phoneField }, statusColumns }
export async function GET(req: NextRequest) {
  const admin = await outreachGuard(req, 'read')
  if (admin instanceof NextResponse) return admin
  const agent = (req.nextUrl.searchParams.get('agent') || 'default').trim()
  if (agent !== 'default' && !UUID.test(agent)) return NextResponse.json({ error: await controllerApi('invalidAgentId') }, { status: 400 })
  try {
    const { inputs: _inputs, ...spec } = await agentListSpec(agent === 'default' ? null : agent)
    return NextResponse.json({ spec, statusColumns: STATUS_COLUMNS })
  } catch (e) {
    if (e instanceof ImportError) return NextResponse.json({ error: e.message }, { status: e.status })
    return serverError(e)
  }
}
